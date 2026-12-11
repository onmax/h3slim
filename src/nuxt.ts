import { defineNuxtModule } from "@nuxt/kit";
import type { NuxtModule } from "@nuxt/schema";

import type { SlimOptions } from "./types.ts";

const slimModule: NuxtModule<SlimOptions, SlimOptions, false> = defineNuxtModule<SlimOptions>({
  meta: { name: "h3slim", configKey: "slim" },
  setup() {},
});

/** A Nuxt 4 module, configured under `slim` in nuxt.config. */
export default slimModule;
