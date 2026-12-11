import { defineHandler } from "nitro/h3";

const handler: ReturnType<typeof defineHandler> = defineHandler(() => ({
  marker: "H3SLIM_PAYLOAD_OK",
  items: Array.from({ length: 80 }, (_, i) => ({ id: i, text: `compressible payload item ${i}` })),
}));
export default handler;
