import type { NitroModule } from "nitro/types";
import type { Middleware } from "h3";
import { middleware as h3Middleware } from "h3slim/h3";
import type { Slim, SlimOptions } from "./types.ts";

/** The h3 middleware for Nitro 3. */
export function middleware(instance?: Slim): Middleware {
  return h3Middleware(instance);
}

/** A Nitro 3 module. */
export default function slimModule(_options?: SlimOptions): NitroModule {
  return { name: "h3slim", setup() {} };
}
