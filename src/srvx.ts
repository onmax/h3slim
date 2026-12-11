import type { ServerMiddleware } from "srvx";
import { slim } from "./index.ts";
import type { Slim } from "./types.ts";

/** A srvx middleware that compresses and validates the response. */
export function middleware(instance: Slim = slim()): ServerMiddleware {
  return async (request, next) => instance.respond(request, await next());
}
