import { defineNuxtConfig } from "nuxt/config";

const config: ReturnType<typeof defineNuxtConfig> = defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: false },
  telemetry: false,
  modules: [],
});
export default config;
