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

// The optional peers and package self-references stay imports so runtime conditions apply.
const adapterDeps: UserConfig["deps"] = {
  neverBundle: [/^(h3slim(?:\/|$)|h3(?:\/|$)|srvx(?:\/|$)|nitro(?:\/|$)|nuxt(?:\/|$)|@nuxt\/)/],
};

// h3slim/core builds alone (zero imports); index builds alone so adapters never pull node:zlib.
const config: UserConfig[] = defineConfig([
  { ...shared, entry: { core: "src/core.ts" }, clean: true },
  { ...shared, entry: { index: "src/index.ts" }, clean: false },
  {
    ...shared,
    entry: {
      h3: "src/h3.ts",
      srvx: "src/srvx.ts",
      nitro: "src/nitro.ts",
      nitropack: "src/nitropack.ts",
      nuxt: "src/nuxt.ts",
    },
    deps: adapterDeps,
    clean: false,
    publint: true,
  },
]);

export default config;
