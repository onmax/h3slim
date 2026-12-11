import type { Middleware } from "h3";
import { slim } from "./index.ts";
import type { Slim } from "./types.ts";

/** An h3 middleware that compresses and validates the response. */
export function middleware(instance: Slim = slim()): Middleware {
  return async (event, next) => instance.respond(event.req, await toResponse(await next()));
}

async function toResponse(body: unknown): Promise<Response> {
  return body instanceof Response
    ? body
    : new Response(body as ConstructorParameters<typeof Response>[0]);
}
