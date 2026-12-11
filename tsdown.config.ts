// ESM with types, one entry per subpath export, and publint on the result.
import { defineConfig, type UserConfig } from "tsdown";

const shared: UserConfig = {
  format: ["esm"],
  fixedExtension: true,
  // isolatedDeclarations in tsconfig.json selects oxc's declaration emit: fast, and no deprecated tsgo backend.
  dts: true,
  // The types carry the docs; dist/core.mjs has a size budget.
  outputOptions: { comments: false },
};

// h3slim/core builds alone, so it gets no shared chunk to import and stays a single file.
const config: UserConfig[] = defineConfig([
  { ...shared, entry: { core: "src/core.ts" }, clean: true },
  {
    ...shared,
    entry: {
      index: "src/index.ts",
      h3: "src/h3.ts",
      srvx: "src/srvx.ts",
      nitro: "src/nitro.ts",
      nitropack: "src/nitropack.ts",
      nuxt: "src/nuxt.ts",
    },
    // The optional peers (h3, srvx, nitro, nuxt, @nuxt/kit) stay imports, never bundled.
    deps: { neverBundle: [/^(h3|srvx|nitro|nuxt|@nuxt\/)/] },
    clean: false,
    publint: true,
  },
]);

export default config;
