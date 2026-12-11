import { negotiate } from "./accept.ts";
import { bodyTag, matches, weaken } from "./etag.ts";
import type { Coding, CodecRegistry, Slim, SlimOptions } from "./types.ts";

const MEDIA = new Set([
  "application/json",
  "application/javascript",
  "application/ecmascript",
  "application/x-javascript",
  "application/xml",
  "application/ndjson",
  "application/x-ndjson",
  "application/wasm",
  "image/svg+xml",
]);
type Chunk = Uint8Array<ArrayBuffer>;

// A coding changes the bytes these describe, so an encoded response drops them.
const BYTE_HEADERS = ["accept-ranges", "content-digest", "repr-digest", "digest", "content-md5"];
// RFC 9110 §15.4.5: the headers a 304 keeps.
const NOT_MODIFIED_HEADERS = [
  "cache-control",
  "content-location",
  "date",
  "etag",
  "expires",
  "vary",
];

/** Builds a {@link Slim} on the codecs a runtime has. */
export function createSlim(codecs: CodecRegistry, options: SlimOptions = {}): Slim {
  const {
    codings = ["zstd", "br", "gzip"],
    level = {},
    threshold = 1024,
    maxBuffer = 1_048_576,
    etag = true,
  } = options;
  const offered = codings.filter((coding) => codecs[coding]);

  return {
    async respond(request, response) {
      if (untouched(response)) return response;
      const { status } = response;
      const headers = new Headers(response.headers);
      vary(headers);
      const noTransform = /(?:^|,)\s*no-transform\s*(?:,|$)/i.test(
        headers.get("cache-control") ?? "",
      );
      const accept = request.headers.get("accept-encoding");
      const { coding: negotiated, identityRefused } = negotiate(accept, noTransform ? [] : offered);
      const head = request.method === "HEAD";
      if (!head && identityRefused && !negotiated) {
        return new Response(null, { status: 406, headers: { vary: headers.get("vary") ?? "" } });
      }
      // HEAD has no body to compress, so it only gets Vary and a check of an existing ETag.
      const coding = head ? undefined : negotiated;
      // workerd compresses a response that names a Content-Encoding unless told the body is already encoded.
      const init = { status, statusText: response.statusText, headers, encodeBody: "manual" };
      const reply = (body: ConstructorParameters<typeof Response>[0]): Response =>
        new Response(body, init);

      const existing = notModified(request, status, headers, coding);
      if (existing) return existing;
      const tagged = etag && !head && status === 200 && !headers.has("etag");
      if (!coding && !tagged) return reply(response.body);

      const body = await settle(response, maxBuffer);
      if (!(body instanceof Uint8Array)) {
        if (!coding) return reply(body);
        encoded(headers, coding);
        headers.delete("content-length");
        return reply(body.pipeThrough(codecFor(coding).stream(level[coding])));
      }

      if (tagged) {
        headers.set("etag", await bodyTag(body));
        const generated = notModified(request, status, headers, undefined);
        if (generated) return generated;
      }
      headers.set("content-length", String(body.byteLength));
      // A client that refuses identity gets the coding, however small the body or the saving.
      if (!coding || (!identityRefused && body.byteLength < threshold)) return reply(body);
      const bytes = await codecFor(coding).encode(body, level[coding]);
      if (!identityRefused && bytes.byteLength >= body.byteLength) return reply(body);
      encoded(headers, coding);
      headers.set("content-length", String(bytes.byteLength));
      return reply(bytes);
    },
  };

  function codecFor(coding: Coding) {
    return codecs[coding] as NonNullable<CodecRegistry[Coding]>;
  }
}

function untouched(response: Response): boolean {
  const { status, headers } = response;
  const encoding = headers.get("content-encoding")?.trim().toLowerCase();
  return (
    status < 200 ||
    status === 204 ||
    status === 205 ||
    status === 206 ||
    status === 304 ||
    headers.has("content-range") ||
    (!!encoding && encoding !== "identity") ||
    response.bodyUsed ||
    !compressible(headers.get("content-type"))
  );
}

function compressible(contentType: string | null): boolean {
  const type = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type.startsWith("text/")) return type !== "text/event-stream";
  return MEDIA.has(type) || /\+(?:json|xml)$/.test(type);
}

function vary(headers: Headers): void {
  const value = headers.get("vary");
  if (!value) {
    headers.set("vary", "Accept-Encoding");
    return;
  }
  const names = value.split(",").map((name) => name.trim().toLowerCase());
  if (!names.includes("*") && !names.includes("accept-encoding")) {
    headers.set("vary", `${value}, Accept-Encoding`);
  }
}

function encoded(headers: Headers, coding: Coding): void {
  headers.set("content-encoding", coding);
  const tag = headers.get("etag");
  if (tag) headers.set("etag", weaken(tag));
  for (const name of BYTE_HEADERS) headers.delete(name);
}

// The 304 carries the ETag the 200 would: weak when a coding was negotiated for the request.
function notModified(
  request: Request,
  status: number,
  headers: Headers,
  coding: Coding | undefined,
): Response | undefined {
  const tag = headers.get("etag");
  const condition = request.headers.get("if-none-match");
  const safe = request.method === "GET" || request.method === "HEAD";
  if (!safe || status !== 200 || !tag || !condition || !matches(condition, tag)) return;
  const kept = new Headers();
  for (const name of NOT_MODIFIED_HEADERS) {
    const value = headers.get(name);
    if (value !== null) kept.set(name, value);
  }
  if (coding) kept.set("etag", weaken(tag));
  return new Response(null, { status: 304, headers: kept });
}

/**
 * Reads a settled body whole. A body is settled when it declares a Content-Length within
 * `maxBuffer`, or when every read resolves before a `setTimeout(0)`. Otherwise, or past
 * `maxBuffer`, it returns a stream that replays the chunks read so far, then the rest.
 */
async function settle(
  response: Response,
  maxBuffer: number,
): Promise<Chunk | ReadableStream<Chunk>> {
  const body: ReadableStream<Chunk> | null = response.body;
  if (!body) return new Uint8Array(0);
  const header = response.headers.get("content-length") ?? "";
  const declared = /^\d+$/.test(header);
  if (declared && Number(header) > maxBuffer) return body;
  const reader = body.getReader();
  const chunks: Chunk[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = declared
    ? undefined
    : new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 0);
      });
  try {
    for (;;) {
      const read = reader.read();
      const result = await (late ? Promise.race([read, late]) : read);
      if (!result) return replay(chunks, reader, read);
      if (result.done) return concat(chunks, size);
      chunks.push(result.value);
      size += result.value.byteLength;
      if (size > maxBuffer) return replay(chunks, reader);
    }
  } finally {
    clearTimeout(timer);
  }
}

function replay(
  chunks: Chunk[],
  reader: ReadableStreamDefaultReader<Chunk>,
  pending?: ReturnType<typeof reader.read>,
): ReadableStream<Chunk> {
  return new ReadableStream({
    async pull(controller) {
      const chunk = chunks.shift();
      if (chunk) {
        controller.enqueue(chunk);
        return;
      }
      const next = pending ?? reader.read();
      pending = undefined;
      const result = await next;
      if (result.done) controller.close();
      else controller.enqueue(result.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

function concat(chunks: Chunk[], size: number): Chunk {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
