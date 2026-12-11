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
