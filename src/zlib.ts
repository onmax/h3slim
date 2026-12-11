import * as zlib from "node:zlib";
import type { Coding, Codec, CodecRegistry } from "./types.ts";

const { constants } = zlib;
const LEVEL: Record<Coding, number> = { zstd: 3, br: 4, gzip: 6 };

type Compressor = zlib.Gzip | zlib.BrotliCompress | zlib.ZstdCompress;
type Callback = (error: Error | null, result: Uint8Array) => void;

/** Codecs on `node:zlib`, for Node, Bun and Deno. zstd only where `node:zlib` has it (Node 22.15+, 23.8+). */
export function createZlibCodecs(): CodecRegistry {
  const codecs: CodecRegistry = {
    br: codec(
      (bytes, level, done) =>
        zlib.brotliCompress(
          bytes,
          {
            params: {
              [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
              [constants.BROTLI_PARAM_QUALITY]: level,
              [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
            },
          },
          done,
        ),
      (level) => zlib.createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: level } }),
      LEVEL.br,
      constants.BROTLI_OPERATION_FLUSH,
    ),
    gzip: codec(
      (bytes, level, done) => zlib.gzip(bytes, { level }, done),
      (level) => zlib.createGzip({ level }),
      LEVEL.gzip,
      constants.Z_SYNC_FLUSH,
    ),
  };
  if (typeof zlib.zstdCompress === "function" && typeof zlib.createZstdCompress === "function") {
    codecs.zstd = codec(
      (bytes, level, done) =>
        zlib.zstdCompress(bytes, { params: { [constants.ZSTD_c_compressionLevel]: level } }, done),
      (level) =>
        zlib.createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: level } }),
      LEVEL.zstd,
      constants.ZSTD_e_flush,
    );
  }
  return codecs;
}

function codec(
  compress: (bytes: Uint8Array, level: number, done: Callback) => void,
  create: (level: number) => Compressor,
  fallback: number,
  flush: number,
): Codec {
  return {
    encode: (bytes, level = fallback) =>
      new Promise((resolve, reject) => {
        // Copied out of Node's Buffer pool, so the result holds no shared slab.
        compress(bytes, level, (error, result) =>
          error ? reject(error) : resolve(new Uint8Array(result)),
        );
      }),
    stream: (level = fallback) => {
      const compressor = create(level);
      return new TransformStream({
        start(controller) {
          compressor.on("data", (chunk: Uint8Array) => controller.enqueue(new Uint8Array(chunk)));
          compressor.on("error", (error) => controller.error(error));
        },
        // Flushing after each chunk lets a live body reach the client as it is written.
        transform: (chunk) =>
          new Promise<void>((resolve) => {
            compressor.write(chunk);
            compressor.flush(flush, resolve);
          }),
        flush: () =>
          new Promise<void>((resolve) => {
            compressor.once("end", resolve);
            compressor.end();
          }),
        cancel: () => {
          compressor.destroy();
        },
      });
    },
  };
}
