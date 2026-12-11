import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";

export interface FixtureServer {
  url: string;
  close: () => Promise<void>;
}

async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  server.close();
  await once(server, "close");
  return port;
}

export async function serve(
  entry: string,
  env: Record<string, string> = {},
  timeout = 30_000,
): Promise<FixtureServer> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn("node", [entry], {
    env: { ...process.env, ...env, PORT: String(port), NITRO_PORT: String(port), HOST: "127.0.0.1", NITRO_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  let exited = false;
  child.stdout.on("data", (chunk: Buffer) => (logs += chunk));
  child.stderr.on("data", (chunk: Buffer) => (logs += chunk));
  child.on("exit", () => (exited = true));

  const close = async (): Promise<void> => {
    if (exited) return;
    child.kill("SIGTERM");
    await once(child, "exit");
  };

  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`fixture server exited early:\n${logs}`);
    try {
      const res = await fetch(`${url}/api/data`);
      await res.arrayBuffer();
      if (res.status === 200) return { url, close };
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await close();
  throw new Error(`fixture server did not respond within ${timeout}ms:\n${logs}`);
}
