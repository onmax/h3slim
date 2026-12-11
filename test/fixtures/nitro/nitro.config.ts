import { defineConfig } from "nitro";

const config: ReturnType<typeof defineConfig> = defineConfig({
  compatibilityDate: "2025-07-15",
  serverDir: ".",
});
export default config;
