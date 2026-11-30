// Bundles the code-layer subpath entry and asserts the gzipped size is within
// the 8 KB budget (phase 18).
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const entry = resolve(__dirname, "../src/code/index.ts");
const BUDGET_BYTES = 8 * 1024;

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "neutral",
  minify: true,
  write: false,
});

const gzipped = gzipSync(result.outputFiles[0].contents).length;
const kb = (gzipped / 1024).toFixed(2);
const budgetKb = (BUDGET_BYTES / 1024).toFixed(2);
console.log(`@particlr/runtime code: ${kb} KB gzipped (budget ${budgetKb} KB)`);

if (gzipped > BUDGET_BYTES) {
  console.error(`FAIL: code exceeds ${budgetKb} KB gzipped budget (${kb} KB).`);
  process.exit(1);
}
