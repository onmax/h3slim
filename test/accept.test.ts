import { describe, expect, it } from "vite-plus/test";
import { negotiate } from "../src/accept.ts";
import type { Coding } from "../src/types.ts";

const all: Coding[] = ["zstd", "br", "gzip"];
const coding = (header: string | null, codings = all) => negotiate(header, codings).coding;
const refused = (header: string | null) => negotiate(header, all).identityRefused;

describe("negotiate", () => {
  it("answers identity without an Accept-Encoding header", () => {
    expect(negotiate(null, all)).toEqual({ coding: undefined, identityRefused: false });
  });

  it("answers identity for an empty header", () => {
    expect(negotiate("", all)).toEqual({ coding: undefined, identityRefused: false });
  });

  it("picks the highest q", () => {
    expect(coding("gzip;q=0.5, br;q=0.8")).toBe("br");
    expect(coding("zstd;q=0.1, gzip;q=0.2")).toBe("gzip");
    expect(coding("gzip;q=1, br;q=0.999")).toBe("gzip");
  });

  it("breaks ties in the order of the offered codings", () => {
    expect(coding("gzip, br, zstd")).toBe("zstd");
    expect(coding("gzip, br")).toBe("br");
    expect(coding("gzip, br", ["gzip", "br"])).toBe("gzip");
  });

  it("never picks a coding it does not offer", () => {
    expect(coding("zstd", ["br", "gzip"])).toBeUndefined();
    expect(coding("compress, deflate")).toBeUndefined();
  });

  it("reads x-gzip as gzip", () => {
    expect(coding("x-gzip")).toBe("gzip");
    expect(coding("x-gzip;q=0, gzip")).toBeUndefined();
  });

  it("matches case-insensitively and ignores whitespace", () => {
    expect(coding("  GZIP ; Q=0.5 ,BR;q=0.4")).toBe("gzip");
  });

  it("gives * to the codings the header does not list", () => {
    expect(coding("*")).toBe("zstd");
    expect(coding("zstd;q=0.2, *;q=0.5")).toBe("br");
    expect(coding("*;q=0.5, gzip")).toBe("gzip");
  });

  it("lets an explicit q=0 refuse a coding over * and duplicates", () => {
    expect(coding("zstd;q=0, *")).toBe("br");
    expect(coding("gzip, gzip;q=0", ["gzip"])).toBeUndefined();
    expect(coding("gzip;q=0, gzip", ["gzip"])).toBeUndefined();
    expect(coding("*;q=0")).toBeUndefined();
  });

  it("keeps the highest q of a coding listed twice", () => {
    expect(coding("gzip;q=0.2, br;q=0.5, gzip;q=0.9")).toBe("gzip");
  });

  it("accepts q with up to three decimals", () => {
    expect(coding("gzip;q=0.001")).toBe("gzip");
    expect(coding("gzip;q=0.000")).toBeUndefined();
    expect(coding("gzip;q=1.000")).toBe("gzip");
    expect(coding("gzip;q=0., br;q=0.5")).toBe("br");
  });

  it("ignores an element with an invalid q", () => {
    for (const q of ["2", "1.5", "0.0001", "-1", "abc", "", "1.001", ".5"]) {
      expect(coding(`gzip;q=${q}`), q).toBeUndefined();
    }
    expect(coding("gzip;q=2, br")).toBe("br");
  });

  it("reads parameters other than q as no weight", () => {
    expect(coding("gzip;level=1")).toBe("gzip");
  });

  it("detects a refused identity", () => {
    expect(refused("identity;q=0")).toBe(true);
    expect(refused("gzip, identity;q=0")).toBe(true);
    expect(refused("*;q=0")).toBe(true);
    expect(refused("*;q=0, identity")).toBe(false);
    expect(refused("*;q=0, identity;q=0.5")).toBe(false);
    expect(refused("identity;q=0.001")).toBe(false);
    expect(refused("gzip;q=0")).toBe(false);
    expect(refused(null)).toBe(false);
  });
});
