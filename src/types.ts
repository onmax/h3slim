/** A content coding h3slim can write. */
export type Coding = "zstd" | "br" | "gzip";

/** Options of {@link Slim}. */
export interface SlimOptions {
  /** Codings to offer, in order of preference. */
  codings?: Coding[];
  /** Compression level per coding. */
  level?: Partial<Record<Coding, number>>;
  /** Smallest body, in bytes, worth compressing. */
  threshold?: number;
  /** Largest body, in bytes, to buffer for an ETag or a size check. */
  maxBuffer?: number;
  /** Add a body ETag and answer a matching conditional request with 304. */
  etag?: boolean;
}

/** Compresses and validates responses. */
export interface Slim {
  /** Returns the response to send for the request: compressed, validated, or unchanged. */
  respond(request: Request, response: Response): Promise<Response>;
}

/** Writes one coding, in one shot or as a stream that flushes after every chunk. */
export interface Codec {
  encode(bytes: Uint8Array<ArrayBuffer>, level?: number): Promise<Uint8Array<ArrayBuffer>>;
  stream(level?: number): {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array<ArrayBuffer>>;
  };
}

/** The codecs a runtime can construct. A coding it lacks has no entry. */
export type CodecRegistry = Partial<Record<Coding, Codec>>;
