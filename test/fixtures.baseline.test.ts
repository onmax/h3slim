import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { serve, type FixtureServer } from "./fixtures/serve.ts";

const AE = "zstd, br, gzip";
const dir = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/${name}/`, import.meta.url));

function build(name: string, bin: string): void {
  execFileSync("pnpm", ["exec", bin, "build"], {
    cwd: dir(name),
    stdio: "pipe",
    env: { ...process.env, NODE_ENV: "production" },
  });
}

async function get(server: FixtureServer, path: string): Promise<Response> {
  return fetch(server.url + path, { headers: { "accept-encoding": AE } });
}

const servers: FixtureServer[] = [];

describe("nitro baseline", () => {
  let server: FixtureServer;
  beforeAll(async () => {
    build("nitro", "nitro");
    server = await serve(`${dir("nitro")}.output/server/index.mjs`);
    servers.push(server);
  }, 120_000);

  it("serves uncompressed /api/data", async () => {
    const res = await get(server, "/api/data");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(((await res.json()) as { marker: string }).marker).toBe("H3SLIM_PAYLOAD_OK");
  });

  it("serves /forward from an uncompressed internal fetch", async () => {
    const res = await get(server, "/forward");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(await res.json()).toEqual({ ok: true, marker: "H3SLIM_PAYLOAD_OK" });
  });
});

describe("nuxt baseline", () => {
  let server: FixtureServer;
  beforeAll(async () => {
    build("nuxt", "nuxt");
    server = await serve(`${dir("nuxt")}.output/server/index.mjs`);
    servers.push(server);
  }, 180_000);

  it("serves uncompressed /api/data", async () => {
    const res = await get(server, "/api/data");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(((await res.json()) as { marker: string }).marker).toBe("H3SLIM_PAYLOAD_OK");
  });

  it.each(["/", "/forward"])("renders %s uncompressed", async (path: string) => {
    const res = await get(server, path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(await res.text()).toContain("H3SLIM_PAYLOAD_OK");
  });
});

afterAll(async () => {
  await Promise.all(servers.map((s) => s.close()));
});
