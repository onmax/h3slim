import { createSlim } from "./slim.ts";
import type { Slim, SlimOptions } from "./types.ts";
import { createWebCodecs } from "./web.ts";

export type { Coding, Slim, SlimOptions } from "./types.ts";

/** Creates the compressor and validator that the adapters share, on `CompressionStream`. */
export function slim(options: SlimOptions = {}): Slim {
  return createSlim(createWebCodecs(), options);
}
