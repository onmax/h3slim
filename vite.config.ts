import { defineConfig, type UserConfig } from "vite-plus";

// The core runs on Workers, Deno, Bun and Node, so src/** takes only web-standard APIs.
const runtimeMessage = "src/** runs on Workers too; use web-standard APIs, not Node's.";

const config: UserConfig = defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
  // The examples import "h3slim" as a user does; the paths in tsconfig.json point it at src.
  resolve: { tsconfigPaths: true },
  staged: {
    "*": "vp check --fix",
  },
  // Fixtures are whole apps; their sources and build output are not ours to format.
  fmt: { ignorePatterns: ["**/dist/**", "test/fixtures/**"] },
  lint: {
    ignorePatterns: ["**/dist/**", "test/fixtures/**"],
    options: { typeAware: true, typeCheck: false },
    overrides: [
      {
        files: ["src/**"],
        // src/zlib.ts is the Node codec and loads node:zlib; the entry for Workers never imports it.
        excludeFiles: ["src/zlib.ts"],
        rules: {
          "typescript/no-explicit-any": "error",
          "typescript/no-unnecessary-condition": "error",
          "typescript/no-unnecessary-type-assertion": "error",
          "no-restricted-globals": [
            "error",
            ...["process", "Buffer"].map((name) => ({ name, message: runtimeMessage })),
          ],
          "no-restricted-imports": [
            "error",
            { patterns: [{ group: ["node:*"], message: runtimeMessage }] },
          ],
        },
      },
    ],
  },
});

export default config;
