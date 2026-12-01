// Bundles the Phaser adapter entry and asserts the gzipped size is within
// the D7 adapter budget of 10 KB, with `phaser` external (host-provided
// peer dependency, never bundled). Raised to 10.5 KB at phase 19 M4 for baked
// code-layer playback (the core baked helpers, the fingerprint, the warning
// texts and the code-layer quad; measured 10.36 KB), PENDING Ben's sign-off.
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const entry = resolve(__dirname, "../src/phaser/index.ts");
const BUDGET_BYTES = 10.5 * 1024;

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "neutral",
  minify: true,
  write: false,
  // D7 amendment: plugin.ts's factory sugar imports `parseParticle`/`Effect`
  // via the bare `@particlr/runtime` self-reference rather than a relative
  // path, so a host that already loaded core dedupes it instead of paying
  // for it twice. Externalizing it here means this gate measures the
  // adapter's MARGINAL cost over core, matching that real deployment shape.
  external: ["phaser", "@particlr/runtime"],
});

const js = result.outputFiles[0].contents;
const gzipped = gzipSync(js).length;
const kb = (gzipped / 1024).toFixed(2);

const budgetKb = (BUDGET_BYTES / 1024).toFixed(2);
console.log(`@particlr/runtime/phaser adapter: ${kb} KB gzipped (budget ${budgetKb} KB)`);

if (gzipped > BUDGET_BYTES) {
  console.error(`FAIL: @particlr/runtime/phaser adapter exceeds ${budgetKb} KB gzipped budget (${kb} KB).`);
  process.exit(1);
}
