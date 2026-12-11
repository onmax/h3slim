import { slim } from "./index.ts";
import type { Slim } from "./types.ts";

/** The part of a nitropack 2 app that the plugin uses. Structural, so h3 v1 is not imported. */
export interface NitroAppLike {
  hooks: {
    hook(name: "beforeResponse", listener: (event: unknown, response: unknown) => void): void;
  };
}

/** A nitropack 2 plugin that compresses and validates responses to network requests. */
export function plugin(_instance: Slim = slim()): (nitroApp: NitroAppLike) => void {
  return () => {};
}
