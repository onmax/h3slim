// The 13 rules of h3slim's behaviour, each checked on h3slim (node:zlib) and h3slim/core (CompressionStream).
import * as zlib from "node:zlib";
import { describe, expect, it } from "vite-plus/test";
import { slim as coreSlim } from "../src/core.ts";
import { slim as nodeSlim } from "../src/index.ts";
import type { SlimOptions } from "../src/types.ts";

const text = "h3slim compresses this sentence. ".repeat(100);
const html = { "content-type": "text/html; charset=utf-8" };
const all = { "accept-encoding": "zstd, br, gzip" };
const gzip = { "accept-encoding": "gzip" };
const etagFormat = /^W\/"[0-9a-f]+-[\w-]+"$/;

function request(headers: Record<string, string> = {}, method = "GET"): Request {
  return new Request("http://localhost/", { method, headers });
}

async function decode(response: Response): Promise<string> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const coding = response.headers.get("content-encoding");
  const plain =
    coding === "zstd"
      ? zlib.zstdDecompressSync(bytes)
      : coding === "br"
        ? zlib.brotliDecompressSync(bytes)
        : coding === "gzip"
          ? zlib.gunzipSync(bytes)
          : bytes;
  return new TextDecoder().decode(plain);
}

// A body whose every chunk waits on a timer, so it is live.
function live(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async pull(controller) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      const chunk = chunks.shift();
      if (chunk === undefined) controller.close();
      else controller.enqueue(new TextEncoder().encode(chunk));
    },
  });
}

// A body written whole before anyone reads it, in several chunks.
function chunked(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
}

describe.each([
  { entry: "h3slim", slim: nodeSlim, best: "zstd" },
  { entry: "h3slim/core", slim: coreSlim, best: "br" },
])("$entry", ({ slim, best }) => {
  const respond = (req: Request, res: Response, options?: SlimOptions) =>
    slim(options).respond(req, res);

  describe("rule 1: untouched responses", () => {
    it("returns the same response for bodiless statuses, ranges, encoded and used bodies", async () => {
      const used = new Response(text, { headers: html });
      await used.text();
      const responses = [
        new Response(null, { status: 204, headers: html }),
        new Response(null, { status: 205, headers: html }),
        new Response(text, { status: 206, headers: { ...html, "content-range": "bytes 0-9/99" } }),
        new Response(null, { status: 304, headers: html }),
        new Response(text, { headers: { ...html, "content-range": "bytes */99" } }),
        new Response(text, { headers: { ...html, "content-encoding": "gzip" } }),
        used,
      ];
      for (const response of responses)
        expect(await respond(request(all), response)).toBe(response);
    });
  });

  describe("rule 2: compressible media types only", () => {
    it("compresses text, JSON, XML, JavaScript, SVG and wasm", async () => {
      for (const type of [
        "text/html",
        "text/css",
        "application/json",
        "application/vnd.api+json",
        "application/atom+xml",
        "application/javascript",
        "application/x-ndjson",
        "image/svg+xml",
        "application/wasm",
      ]) {
        const out = await respond(
          request(gzip),
          new Response(text, { headers: { "content-type": type } }),
        );
        expect(out.headers.get("content-encoding"), type).toBe("gzip");
      }
    });

    it("returns event streams, images and untyped bodies untouched", async () => {
      for (const headers of [
        { "content-type": "text/event-stream" },
        { "content-type": "image/png" },
        { "content-type": "application/octet-stream" },
        {},
      ]) {
        // Bytes, since a string body would be typed text/plain.
        const response = new Response(new TextEncoder().encode(text), { headers });
        expect(await respond(request(all), response)).toBe(response);
      }
    });
  });

  describe("rule 3: Vary", () => {
    const vary = async (value: string | undefined, accept: Record<string, string> = all) => {
      const headers = value === undefined ? html : { ...html, vary: value };
      return (await respond(request(accept), new Response(text, { headers }))).headers.get("vary");
    };

    it("adds Accept-Encoding to an eligible response, coded or not", async () => {
      expect(await vary(undefined)).toBe("Accept-Encoding");
      expect(await vary(undefined, {})).toBe("Accept-Encoding");
    });

    it("merges into an existing Vary without duplicates", async () => {
      expect(await vary("Origin")).toBe("Origin, Accept-Encoding");
      expect(await vary("Origin, accept-encoding")).toBe("Origin, accept-encoding");
    });

    it("leaves Vary: * alone", async () => {
      expect(await vary("*")).toBe("*");
    });
  });

  describe("rule 4: negotiation", () => {
    it("picks the highest q, then the preferred coding", async () => {
      const coding = async (accept: string, options?: SlimOptions) =>
        (
          await respond(
            request({ "accept-encoding": accept }),
            new Response(text, { headers: html }),
            options,
          )
        ).headers.get("content-encoding");
      expect(await coding("gzip;q=0.5, br;q=0.8")).toBe("br");
      expect(await coding("gzip, br")).toBe("br");
      expect(await coding("zstd, br, gzip")).toBe(best);
      expect(await coding("br, gzip", { codings: ["gzip", "br"] })).toBe("gzip");
      expect(await coding("compress, deflate")).toBeNull();
    });

    it("never offers a coding the runtime cannot write", async () => {
      const out = await respond(
        request({ "accept-encoding": "zstd" }),
        new Response(text, { headers: html }),
      );
      expect(out.headers.get("content-encoding")).toBe(best === "zstd" ? "zstd" : null);
      expect(await decode(out)).toBe(text);
    });
  });

  describe("rule 5: refused identity and 406", () => {
    it("answers 406 with an empty body when no coding fits", async () => {
      for (const accept of ["identity;q=0", "*;q=0", "compress, identity;q=0"]) {
        const out = await respond(
          request({ "accept-encoding": accept }),
          new Response(text, { headers: html }),
        );
        expect(out.status, accept).toBe(406);
        expect(out.headers.get("vary")).toBe("Accept-Encoding");
        expect(await out.text()).toBe("");
      }
    });

    it("encodes below the threshold and without a saving when identity is refused", async () => {
      const accept = { "accept-encoding": "gzip, identity;q=0" };
      const out = await respond(request(accept), new Response("tiny", { headers: html }));
      expect(out.headers.get("content-encoding")).toBe("gzip");
      expect(await decode(out)).toBe("tiny");
    });
  });

  describe("rule 6: Cache-Control: no-transform", () => {
    it("skips the coding but keeps the ETag and the 304", async () => {
      const headers = { ...html, "cache-control": "public, no-transform" };
      const out = await respond(request(all), new Response(text, { headers }));
      expect(out.headers.get("content-encoding")).toBeNull();
      expect(out.headers.get("vary")).toBe("Accept-Encoding");
      const tag = out.headers.get("etag") ?? "";
      expect(tag).toMatch(etagFormat);
      expect(await out.text()).toBe(text);
      const again = await respond(
        request({ ...all, "if-none-match": tag }),
        new Response(text, { headers }),
      );
      expect(again.status).toBe(304);
    });
  });

  describe("rule 7: settled body", () => {
    it("buffers a body that reads before setTimeout(0): Content-Length and ETag", async () => {
      for (const body of [text, chunked(text.slice(0, 100), text.slice(100))]) {
        const out = await respond(request(gzip), new Response(body, { headers: html }));
        expect(out.headers.get("content-encoding")).toBe("gzip");
        expect(out.headers.get("etag")).toMatch(etagFormat);
        const bytes = await out.clone().arrayBuffer();
        expect(out.headers.get("content-length")).toBe(String(bytes.byteLength));
        expect(await decode(out)).toBe(text);
      }
    });

    it("buffers a body with a Content-Length, however slow", async () => {
      const length = String(new TextEncoder().encode(text).byteLength);
      const out = await respond(
        request(gzip),
        new Response(live(text), { headers: { ...html, "content-length": length } }),
      );
      expect(out.headers.get("etag")).toMatch(etagFormat);
      expect(out.headers.get("content-encoding")).toBe("gzip");
      expect(await decode(out)).toBe(text);
    });

    it("serves identity below the threshold", async () => {
      const out = await respond(request(all), new Response("short", { headers: html }));
      expect(out.headers.get("content-encoding")).toBeNull();
      expect(out.headers.get("content-length")).toBe("5");
      expect(await out.text()).toBe("short");
    });

    it("serves identity when the coding saves nothing", async () => {
      const noise = crypto.getRandomValues(new Uint8Array(4096));
      const out = await respond(
        request(all),
        new Response(noise, { headers: { "content-type": "text/plain" } }),
      );
      expect(out.headers.get("content-encoding")).toBeNull();
      expect(new Uint8Array(await out.arrayBuffer())).toEqual(noise);
    });
  });

  describe("rule 8: live or oversized body", () => {
    it("streams a live body without Content-Length or a generated ETag", async () => {
      const out = await respond(
        request(gzip),
        new Response(live("one ", "two ", "three"), { headers: html }),
      );
      expect(out.headers.get("content-encoding")).toBe("gzip");
      expect(out.headers.has("content-length")).toBe(false);
      expect(out.headers.has("etag")).toBe(false);
      expect(await decode(out)).toBe("one two three");
    });

    it("streams a body past maxBuffer, replaying the chunks it read", async () => {
      const parts = [text.slice(0, 1200), text.slice(1200, 2400), text.slice(2400)];
      const out = await respond(request(gzip), new Response(chunked(...parts), { headers: html }), {
        maxBuffer: 2000,
      });
      expect(out.headers.has("content-length")).toBe(false);
      expect(out.headers.has("etag")).toBe(false);
      expect(await decode(out)).toBe(text);
    });

    it("streams a body whose Content-Length is past maxBuffer", async () => {
      const length = String(new TextEncoder().encode(text).byteLength);
      const out = await respond(
        request(gzip),
        new Response(text, { headers: { ...html, "content-length": length } }),
        { maxBuffer: 100 },
      );
      expect(out.headers.get("content-encoding")).toBe("gzip");
      expect(out.headers.has("content-length")).toBe(false);
      expect(await decode(out)).toBe(text);
    });

    it("passes a live body through when no coding fits", async () => {
      const out = await respond(request(), new Response(live("one ", "two"), { headers: html }));
      expect(out.headers.get("content-encoding")).toBeNull();
      expect(out.headers.get("vary")).toBe("Accept-Encoding");
      expect(await out.text()).toBe("one two");
    });
  });

  describe("rule 9: ETag", () => {
    it("generates a weak ETag of the identity bytes, the same for every coding", async () => {
      const tags = new Set<string | null>();
      for (const accept of [{}, gzip, all]) {
        const out = await respond(request(accept), new Response(text, { headers: html }));
        tags.add(out.headers.get("etag"));
      }
      expect(tags.size).toBe(1);
      const [tag] = tags;
      const length = new TextEncoder().encode(text).byteLength.toString(16);
      expect(tag).toMatch(etagFormat);
      expect(tag?.startsWith(`W/"${length}-`)).toBe(true);
    });

    it("weakens a strong ETag when a coding is applied and leaves it on identity", async () => {
      const headers = { ...html, etag: '"abc"' };
      const coded = await respond(request(gzip), new Response(text, { headers }));
      expect(coded.headers.get("etag")).toBe('W/"abc"');
      const identity = await respond(request(), new Response(text, { headers }));
      expect(identity.headers.get("etag")).toBe('"abc"');
      const streamed = await respond(request(gzip), new Response(live(text), { headers }));
      expect(streamed.headers.get("etag")).toBe('W/"abc"');
    });

    it("keeps a weak ETag as it is", async () => {
      const out = await respond(
        request(gzip),
        new Response(text, { headers: { ...html, etag: 'W/"abc"' } }),
      );
      expect(out.headers.get("etag")).toBe('W/"abc"');
    });

    it("adds no ETag with etag: false or on a status other than 200", async () => {
      const off = await respond(request(gzip), new Response(text, { headers: html }), {
        etag: false,
      });
      expect(off.headers.has("etag")).toBe(false);
      const missing = await respond(
        request(gzip),
        new Response(text, { status: 404, headers: html }),
      );
      expect(missing.headers.has("etag")).toBe(false);
      expect(missing.headers.get("content-encoding")).toBe("gzip");
    });
  });

  describe("rule 10: 304 Not Modified", () => {
    const headers = {
      ...html,
      "cache-control": "max-age=60",
      expires: "Thu, 01 Jan 2099 00:00:00 GMT",
      date: "Thu, 01 Jan 2026 00:00:00 GMT",
      "content-location": "/page",
      "set-cookie": "a=1",
      "x-custom": "1",
    };
    const tagOf = async () =>
      (await respond(request(), new Response(text, { headers: html }))).headers.get("etag") ?? "";

    it("answers a matching If-None-Match with a bodiless 304 that keeps only the allowed headers", async () => {
      const tag = await tagOf();
      const out = await respond(
        request({ ...gzip, "if-none-match": tag }),
        new Response(text, { headers }),
      );
      expect(out.status).toBe(304);
      expect(out.body).toBeNull();
      expect([...out.headers.keys()].sort()).toEqual([
        "cache-control",
        "content-location",
        "date",
        "etag",
        "expires",
        "vary",
      ]);
      expect(out.headers.get("etag")).toBe(tag);
      expect(out.headers.get("vary")).toBe("Accept-Encoding");
    });

    it("matches *, tag lists and weak against strong", async () => {
      const tag = await tagOf();
      for (const condition of ["*", `"x", ${tag}`, `"a,b", ${tag.slice(2)}`]) {
        const out = await respond(
          request({ "if-none-match": condition }),
          new Response(text, { headers: html }),
        );
        expect(out.status, condition).toBe(304);
      }
      const strong = { ...html, etag: '"abc"' };
      const coded = await respond(
        request({ ...gzip, "if-none-match": '"abc"' }),
        new Response(text, { headers: strong }),
      );
      expect(coded.status).toBe(304);
      expect(coded.headers.get("etag")).toBe('W/"abc"');
      const plain = await respond(
        request({ "if-none-match": 'W/"abc"' }),
        new Response(text, { headers: strong }),
      );
      expect(plain.status).toBe(304);
      expect(plain.headers.get("etag")).toBe('"abc"');
    });

    it("answers 200 to a mismatch, a POST and a status other than 200", async () => {
      const tag = await tagOf();
      const mismatch = await respond(
        request({ "if-none-match": '"other"' }),
        new Response(text, { headers: html }),
      );
      expect(mismatch.status).toBe(200);
      const post = await respond(
        request({ "if-none-match": "*" }, "POST"),
        new Response(text, { headers: html }),
      );
      expect(post.status).toBe(200);
      const created = await respond(
        request({ "if-none-match": "*" }),
        new Response(text, { status: 201, headers: { ...html, etag: tag } }),
      );
      expect(created.status).toBe(201);
    });
  });

  describe("rule 11: headers of an encoded response", () => {
    it("sets Content-Encoding and Content-Length and drops range and digest headers", async () => {
      const headers = {
        ...html,
        "accept-ranges": "bytes",
        "content-digest": "sha-256=:x:",
        "repr-digest": "sha-256=:x:",
        digest: "SHA-256=x",
        "content-md5": "x",
        "content-encoding": "identity",
      };
      for (const body of [text, live(text)]) {
        const out = await respond(request(gzip), new Response(body, { headers }));
        expect(out.headers.get("content-encoding")).toBe("gzip");
        for (const name of [
          "accept-ranges",
          "content-digest",
          "repr-digest",
          "digest",
          "content-md5",
        ]) {
          expect(out.headers.has(name), name).toBe(false);
        }
        expect(await decode(out)).toBe(text);
      }
    });

    it("keeps range and digest headers on identity", async () => {
      const headers = { ...html, "accept-ranges": "bytes", "content-digest": "sha-256=:x:" };
      const out = await respond(request(), new Response(text, { headers }));
      expect(out.headers.get("accept-ranges")).toBe("bytes");
      expect(out.headers.get("content-digest")).toBe("sha-256=:x:");
    });
  });

  describe("rule 12: HEAD", () => {
    it("gets Vary only: no coding and no generated ETag", async () => {
      const out = await respond(request(all, "HEAD"), new Response(text, { headers: html }));
      expect(out.headers.get("vary")).toBe("Accept-Encoding");
      expect(out.headers.has("content-encoding")).toBe(false);
      expect(out.headers.has("etag")).toBe(false);
    });

    it("answers 304 when an existing ETag matches", async () => {
      const out = await respond(
        request({ ...all, "if-none-match": '"abc"' }, "HEAD"),
        new Response(text, { headers: { ...html, etag: '"abc"' } }),
      );
      expect(out.status).toBe(304);
    });

    it("never answers 406", async () => {
      const out = await respond(
        request({ "accept-encoding": "identity;q=0" }, "HEAD"),
        new Response(text, { headers: html }),
      );
      expect(out.status).toBe(200);
    });
  });

  describe("rule 13: Set-Cookie", () => {
    it("keeps every Set-Cookie on encoded, identity and live responses", async () => {
      const make = (body: ConstructorParameters<typeof Response>[0]) => {
        const headers = new Headers(html);
        headers.append("set-cookie", "a=1; Path=/");
        headers.append("set-cookie", "b=2; Path=/");
        return new Response(body, { headers });
      };
      for (const [accept, body] of [
        [gzip, text],
        [{}, text],
        [gzip, live(text)],
      ] as const) {
        const out = await respond(request(accept), make(body));
        expect(out.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
      }
    });
  });
});
