// Writes test/fixtures/code-layer-baked.prt: a schemaVersion 15 document with two
// code layers whose `baked` sheets are REAL renders, made the way the editor bakes
// (FORMAT_SPEC "Baked frames", phase 19 spec "Baking"):
//   - fps = bakeFps ?? 30; frames = max(1, round(duration * fps));
//   - cols = min(frames, floor(2048 / width)); rows = ceil(frames / cols);
//   - frame k = renderCodeFrame(draw, k / frames) with the layer's derived seed
//     (deriveLayerSeed(doc.seed, layerIndex)), every scalar param at its default,
//     the resolved document palette, and seconds = (k / frames) * duration.
// Live renders at t = k / frames must equal these sheets byte for byte (the M2
// parity test), so regenerate only through this script:
//   npx tsx packages/runtime/scripts/bake-code-fixture.ts     (from the repo root)
// The output is deterministic apart from node:zlib's deflate bytes; the pixels are
// what the tests compare.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  serializeParticle,
  validateParticle,
  deriveLayerSeed,
  resolvePalette,
  codeFingerprint,
  codeParamReads,
  CODE_BAKE_LIMITS,
  type CodeLayer,
  type ParticleDoc,
} from "../src/index.js";
import { createFrame, renderCodeFrame, type DrawFn } from "../src/code/index.js";
import { encodeRgbaPng } from "../test/_png.js";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../test/fixtures/code-layer-baked.prt");

const RING = `function draw(p, t, ctx) {
  p.circle(0, 0, 1 + 4 * t, 6, { outline: true });
  const a = t * Math.PI * 2;
  p.set(Math.round(5 * Math.cos(a)), Math.round(5 * Math.sin(a)), ctx.palette.length - 1, 1);
}
`;

const BOLT = `function draw(p, t, ctx) {
  const r = 1 + 3 * ctx.params.charge * Math.abs(Math.sin(t * Math.PI));
  p.disc(0, 0, r, 5, 1);
  for (let i = 0; i < 6; i++) {
    const a = ctx.rand() * Math.PI * 2;
    p.line(0, 0, Math.cos(a) * 7, Math.sin(a) * 7, 7, 0.5 + 0.5 * ctx.rand());
  }
  p.set(-7 + (Math.floor(ctx.seconds * 14) % 15), 7, 3, 1);
}
`;

const layer = (id: string, source: string, size: number, bakeFps: number, over: Partial<CodeLayer>): CodeLayer => ({
  id,
  name: id,
  kind: "code",
  enabled: true,
  blend: "add",
  tintParam: null,
  opacityParam: null,
  offset: { x: 0, y: 0 },
  source,
  width: size,
  height: size,
  scale: 4,
  bakeFps,
  ...over,
});

const doc: ParticleDoc = {
  schemaVersion: 15,
  meta: {
    name: "Code layers baked",
    createdWith: "particlr@0.x",
    notes: "Two code layers with real baked sheets. Regenerate with: npx tsx packages/runtime/scripts/bake-code-fixture.ts",
  },
  duration: 1,
  looping: true,
  seed: 4242,
  params: [{ kind: "scalar", name: "charge", default: 1.5, min: 0, max: 3 }],
  palette: ["#0b0b1a", "#22224a", "#3a3a8c", "#5a4fcf", "#7f7fff", "#a0c4ff", "#d0e8ff", "#ffffff"],
  layers: [
    layer("ring", RING, 12, 4, { blend: "normal", offset: { x: 0, y: -8 }, scale: 2 }),
    layer("bolt", BOLT, 16, 8, {}),
  ],
};

function bake(d: ParticleDoc, index: number): CodeLayer {
  const l = d.layers[index] as CodeLayer;
  const draw = new Function(`${l.source}\nreturn draw;`)() as DrawFn;
  const fps = l.bakeFps ?? CODE_BAKE_LIMITS.defaultFps;
  const frames = Math.max(1, Math.round(d.duration * fps));
  const cols = Math.min(frames, Math.floor(CODE_BAKE_LIMITS.maxSheet / l.width));
  const rows = Math.ceil(frames / cols);
  const sw = cols * l.width;
  const sheet = new Uint8Array(sw * rows * l.height * 4);
  const params: Record<string, number> = {};
  for (const p of d.params) if (p.kind === "scalar") params[p.name] = p.default;
  const frame = createFrame(l.width, l.height);
  const px = new Uint8ClampedArray(l.width * l.height * 4);
  for (let k = 0; k < frames; k++) {
    const t = k / frames;
    renderCodeFrame(draw, frame, t, {
      seconds: t * d.duration,
      duration: d.duration,
      seed: deriveLayerSeed(d.seed, index),
      params,
      palette: resolvePalette(d),
      width: l.width,
      height: l.height,
      looping: d.looping,
    }, px);
    const x0 = (k % cols) * l.width, y0 = Math.floor(k / cols) * l.height;
    for (let y = 0; y < l.height; y++) {
      sheet.set(px.subarray(y * l.width * 4, (y + 1) * l.width * 4), ((y0 + y) * sw + x0) * 4);
    }
  }
  return {
    ...l,
    baked: {
      image: encodeRgbaPng(sw, rows * l.height, sheet),
      frames,
      cols,
      rows,
      fps,
      fingerprint: codeFingerprint(l.source),
      params: codeParamReads(l.source),
    },
  };
}

doc.layers = doc.layers.map((_, i) => bake(doc, i));
const v = validateParticle(doc);
if (!v.ok) throw new Error(`fixture invalid: ${JSON.stringify(v.errors)}`);
writeFileSync(out, serializeParticle(doc));
console.log(`wrote ${out}`);
