import { defineEventHandler } from "h3";

const handler: ReturnType<typeof defineEventHandler> = defineEventHandler(() => ({
  marker: "H3SLIM_PAYLOAD_OK",
  items: Array.from({ length: 80 }, (_, i) => ({ id: i, text: `compressible payload item ${i}` })),
}));
export default handler;
