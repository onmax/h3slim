import * as zlib from "node:zlib";
import { describe, expect, it } from "vite-plus/test";
import { slim } from "../src/index.ts";
import type { Coding } from "../src/types.ts";
import { createZlibCodecs } from "../src/zlib.ts";

const codecs = createZlibCodecs();
const encoder = new TextEncoder();
const text = "h3slim round-trips this line through node:zlib. ".repeat(400);
const bytes = encoder.encode(text);

// Decodes a whole body, or the prefix a sync flush made decodable.
const decode: Record<Coding, (input: Uint8Array) => Uint8Array> = {
  zstd: (input) => zlib.zstdDecompressSync(input, { finishFlush: zlib.constants.ZSTD_e_continue }),
  br: (input) =>
    zlib.brotliDecompressSync(input, { finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH }),
  gzip: (input) => zlib.gunzipSync(input, { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
};

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Reads until the bytes so far decode to `expected`. Hangs, and so times out, if they never do.
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  coding: Coding,
  expected: string,
): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  for (;;) {
    const next = await reader.read();
    if (next.done) throw new Error("ended early");
    chunks.push(next.value);
    const prefix = decode[coding](Buffer.concat(chunks));
    if (new TextDecoder().decode(prefix) === expected) return chunks;
  }
}

async function readAll(reader: ReadableStreamDefaultReader<Uint8Array>, chunks: Uint8Array[]) {
  for (let next = await reader.read(); !next.done; next = await reader.read())
    chunks.push(next.value);
  return Buffer.concat(chunks);
}

function source(chunks: Uint8Array<ArrayBuffer>[]): ReadableStream<Uint8Array<ArrayBuffer>> {
  return new ReadableStream({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
  });
}

it("offers zstd, br and gzip on this Node", () => {
  expect(Object.keys(codecs).sort()).toEqual(["br", "gzip", "zstd"]);
});

describe.each(["zstd", "br", "gzip"] as const)("%s", (coding) => {
  const codec = codecs[coding];
  if (!codec) throw new Error(`no ${coding} codec`);

  it("round-trips buffered bytes", async () => {
    const encoded = await codec.encode(bytes);
    expect(encoded.byteLength).toBeLessThan(bytes.byteLength);
    expect(encoded.buffer.byteLength).toBe(encoded.byteLength);
    expect(new TextDecoder().decode(decode[coding](encoded))).toBe(text);
  });

  it("round-trips buffered bytes at every level it is given", async () => {
    for (const level of [1, 9]) {
      expect(new TextDecoder().decode(decode[coding](await codec.encode(bytes, level)))).toBe(text);
    }
  });

  it("round-trips a stream", async () => {
    const chunks = [bytes.slice(0, 5000), bytes.slice(5000, 9000), bytes.slice(9000)];
    const encoded = await collect(source(chunks).pipeThrough(codec.stream()));
    expect(new TextDecoder().decode(decode[coding](encoded))).toBe(text);
  });

  it("round-trips an empty stream", async () => {
    const encoded = await collect(source([]).pipeThrough(codec.stream()));
    expect(decode[coding](encoded).byteLength).toBe(0);
  });

  it("emits the first chunk before the source writes the second", async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>;
    const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: (c) => void (controller = c),
    });
    const reader = input.pipeThrough(codec.stream()).getReader();
    controller.enqueue(encoder.encode("first chunk, "));
    const chunks = await readUntil(reader, coding, "first chunk, ");
    controller.enqueue(encoder.encode("second chunk"));
    controller.close();
    const whole = await readAll(reader, chunks);
    expect(new TextDecoder().decode(decode[coding](whole))).toBe("first chunk, second chunk");
  });
});

it("streams a live body to the client before its source writes the second chunk", async () => {
  let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>;
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({ start: (c) => void (controller = c) });
  const request = new Request("http://localhost/", { headers: { "accept-encoding": "gzip" } });
  const pending = slim().respond(
    request,
    new Response(body, { headers: { "content-type": "text/plain" } }),
  );
  // The first read stays pending past setTimeout(0), so h3slim treats the body as live.
  const response = await pending;
  expect(response.headers.get("content-encoding")).toBe("gzip");
  expect(response.headers.has("content-length")).toBe(false);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  controller.enqueue(encoder.encode("hello "));
  const chunks = await readUntil(reader, "gzip", "hello ");
  controller.enqueue(encoder.encode("world"));
  controller.close();
  expect(new TextDecoder().decode(decode.gzip(await readAll(reader, chunks)))).toBe("hello world");
});
