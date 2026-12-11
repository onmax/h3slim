// Needs `pnpm build` first: it checks the package as a user gets it, from dist.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vite-plus/test";

const root = join(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  name: string;
  exports: Record<string, unknown>;
};
const specifiers = Object.keys(pkg.exports)
  .filter((key) => key !== "./package.json")
  .map((key) => pkg.name + key.slice(1));

function resolveFile(conditions: string[]): string {
  const code = `console.log(import.meta.resolve(${JSON.stringify(pkg.name)}));`;
  const flags = conditions.map((c) => `--conditions=${c}`);
  return execFileSync("node", [...flags, "--input-type=module", "-e", code], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

it("loads every export by self-reference", () => {
  // Node does the loading: Vite may not resolve a package's reference to itself.
  const code = `for (const s of ${JSON.stringify(specifiers)}) await import(s);`;
  execFileSync("node", ["--input-type=module", "-e", code], { cwd: root, stdio: "pipe" });
});

it("picks core.mjs for workerd and index.mjs for Node", () => {
  expect(resolveFile(["workerd"])).toBe(pathToFileURL(join(root, "dist/core.mjs")).href);
  expect(resolveFile([])).toBe(pathToFileURL(join(root, "dist/index.mjs")).href);
});

it("resolves the types of every export", () => {
  // The probe sits inside the package so `h3slim/<sub>` resolves through its own exports.
  const dir = mkdtempSync(join(root, ".dist-test-"));
  try {
    const probe = specifiers.map(
      (s, i) => `import type * as M${i} from "${s}";\nexport type T${i} = typeof M${i};`,
    );
    writeFileSync(join(dir, "probe.ts"), probe.join("\n") + "\n");
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          noEmit: true,
          strict: true,
          // The types of h3, nitro and nuxt import optional peers that are not installed.
          skipLibCheck: true,
          module: "nodenext",
          moduleResolution: "nodenext",
          target: "esnext",
          types: ["node"],
          typeRoots: [join(root, "node_modules/@types")],
        },
        files: ["probe.ts"],
      }),
    );
    execFileSync(join(root, "node_modules/.bin/tsrs"), ["--noEmit", "-p", dir], { stdio: "pipe" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);

it("keeps dist/core.mjs free of imports and under 12 kB", () => {
  const core = readFileSync(join(root, "dist/core.mjs"), "utf8");
  // `export ... from` counts too: a shared chunk would make core load a second file.
  expect(core).not.toMatch(/^\s*import[\s{*"']|\bimport\s*\(|\bfrom\s*["']/m);
  expect(Buffer.byteLength(core)).toBeLessThan(12 * 1024);
});
