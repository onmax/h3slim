import type { Coding, CodecRegistry } from "./types.ts";

type Format = ConstructorParameters<typeof CompressionStream>[0];

const FORMATS: Record<Coding, string> = { zstd: "zstd", br: "brotli", gzip: "gzip" };

/**
 * Codecs on `CompressionStream`, for every coding the runtime can construct.
 * The Web API takes no level and no flush, so levels are ignored and a live body
 * leaves the stream as the runtime chooses to emit it.
 */
export function createWebCodecs(): CodecRegistry {
  const codecs: CodecRegistry = {};
  for (const [coding, name] of Object.entries(FORMATS) as [Coding, string][]) {
    const format = name as Format;
    try {
      new CompressionStream(format);
    } catch {
      continue;
    }
    codecs[coding] = {
      stream: () => new CompressionStream(format),
      encode: async (bytes) => {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream(format));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      },
    };
  }
  return codecs;
}
