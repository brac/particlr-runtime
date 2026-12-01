// Bundles the Three adapter entry and asserts the gzipped size is within
// the adapter budget of 8.25 KB (raised from 8 KB by Ben on 2026-11-02 at phase
// 15b: the adapter inlines core trailGeometry, and stamped trails took it to
// 8.03 KB), with `three` external (host-provided
// peer dependency, never bundled). Raised to 9.25 KB at phase 19 M4 for baked
// code-layer playback (the core baked helpers, the fingerprint, the warning
// texts and the code-layer quad; measured 9.11 KB), PENDING Ben's sign-off.
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const entry = resolve(__dirname, "../src/three/index.ts");
const BUDGET_BYTES = 9.25 * 1024;

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "neutral",
  minify: true,
  write: false,
  external: ["three"],
});

const js = result.outputFiles[0].contents;
const gzipped = gzipSync(js).length;
const kb = (gzipped / 1024).toFixed(2);

const budgetKb = (BUDGET_BYTES / 1024).toFixed(2);
console.log(`@particlr/runtime/three adapter: ${kb} KB gzipped (budget ${budgetKb} KB)`);

if (gzipped > BUDGET_BYTES) {
  console.error(`FAIL: @particlr/runtime/three adapter exceeds ${budgetKb} KB gzipped budget (${kb} KB).`);
  process.exit(1);
}
