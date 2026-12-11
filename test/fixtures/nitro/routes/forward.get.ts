import { defineHandler } from "nitro/h3";
import { fetch } from "nitro/app";

const handler: ReturnType<typeof defineHandler> = defineHandler(async (event) => {
  const res = await fetch("/api/data", { headers: event.req.headers });
  const data = (await res.json()) as { marker: string };
  return { ok: true, marker: data.marker };
});
export default handler;
