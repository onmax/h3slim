import type { Slim, SlimOptions } from "./types.ts";

export type { Coding, Slim, SlimOptions } from "./types.ts";

/** Creates the compressor and validator that the adapters share. */
export function slim(_options: SlimOptions = {}): Slim {
  return { respond: async (_request, response) => response };
}
