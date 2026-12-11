import type { Coding } from "./types.ts";

/** The outcome of reading `Accept-Encoding` (RFC 9110 §12.5.3). */
export interface Negotiation {
  /** The coding to write, or undefined for identity. */
  coding: Coding | undefined;
  /** The client refused identity: `identity;q=0`, or `*;q=0` without `identity` listed. */
  identityRefused: boolean;
}

const QVALUE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;

/** Picks the coding with the highest q among `codings`, ties going to the earlier one. */
export function negotiate(header: string | null, codings: readonly Coding[]): Negotiation {
  if (header === null) return { coding: undefined, identityRefused: false };
  const weights = new Map<string, number>();
  for (const element of header.split(",")) {
    const [name = "", ...params] = element.split(";").map((part) => part.trim().toLowerCase());
    const q = params.find((param) => param.startsWith("q="))?.slice(2) ?? "1";
    if (!name || !QVALUE.test(q)) continue;
    const key = name === "x-gzip" ? "gzip" : name;
    const weight = Number(q);
    const seen = weights.get(key);
    // An explicit q=0 refuses the coding, whatever else the header says about it.
    weights.set(key, seen === undefined ? weight : seen && weight && Math.max(seen, weight));
  }
  const any = weights.get("*");
  let coding: Coding | undefined;
  let best = 0;
  for (const candidate of codings) {
    const weight = weights.get(candidate) ?? any ?? 0;
    if (weight > best) [coding, best] = [candidate, weight];
  }
  return { coding, identityRefused: (weights.get("identity") ?? any) === 0 };
}
