import { createSlim } from "./slim.ts";
import type { Slim, SlimOptions } from "./types.ts";
import { createZlibCodecs } from "./zlib.ts";

export type { Coding, Slim, SlimOptions } from "./types.ts";

/** Creates the compressor and validator that the adapters share, on `node:zlib`. */
export function slim(options: SlimOptions = {}): Slim {
  return createSlim(createZlibCodecs(), options);
}
