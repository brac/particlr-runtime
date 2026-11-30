// Source of truth for the committed .prt fixtures. Run with:
//   npx tsx test/fixtures/_generate.ts
// The documents are authored as schemaVersion-2 objects and written through
// migrateToCurrent -> serializeParticle, so the committed files are canonical v3
// (plan §2.10) AND byte-identical to what the v2->v3 migration produces. The
// round-trip test then re-derives and diffs the bytes, catching any drift.
import { migrateToCurrent, serializeParticle, type ParticleDoc } from "../../src/index.js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));

const toV3 = (v2: unknown): ParticleDoc => {
  const m = migrateToCurrent(v2);
  if (!m.ok) throw new Error(`migration failed: ${m.issue.message}`);
  return m.doc as ParticleDoc;
};

const explosion = {
  schemaVersion: 2,
  meta: { name: "Explosion", createdWith: "particlr@0.x", notes: "Flash + fireball + smoke. Slice One reference effect." },
  duration: 1.2,
  looping: true,
  seed: 1337,
  layers: [
    {
      id: "flash",
      name: "flash",
      enabled: true,
      blend: "add",
      texture: { ref: "circle-soft", frames: null },
      emission: {
        rateOverTime: { mode: "constant", value: 0 },
        bursts: [{ time: 0, count: 1, spread: 0 }],
        delay: 0,
        rateOverDistance: null,
        prewarm: false,
        maxParticles: 4,
      },
      shape: { kind: "point", emitFrom: "volume" },
      initial: {
        life: { mode: "constant", value: 0.15 },
        speed: { mode: "constant", value: 0 },
        size: { mode: "constant", value: 140 },
        rotation: { mode: "constant", value: 0 },
        angularVelocity: { mode: "constant", value: 0 },
      },
      overLifetime: {
        size: { mode: "curve", keys: [{ t: 0, v: 1, ease: "easeOut" }, { t: 1, v: 0.2 }] },
        color: {
          keys: [
            { t: 0, r: 1, g: 1, b: 0.9, a: 1 },
            { t: 1, r: 1, g: 0.8, b: 0.4, a: 0 },
          ],
        },
        rotation: null,
        velocity: { gravity: { x: 0, y: 0 }, drag: null, speedMultiplier: null },
      },
      space: "local",
      inheritVelocity: 0,
      subEmitters: null,
      trail: null,
    },
    {
      id: "fireball",
      name: "fireball",
      enabled: true,
      blend: "add",
      texture: { ref: "circle-soft", frames: null },
      emission: {
        rateOverTime: { mode: "constant", value: 0 },
        bursts: [{ time: 0, count: 24, spread: 0 }],
        delay: 0,
        rateOverDistance: null,
        prewarm: false,
        maxParticles: 64,
      },
      shape: { kind: "circle", radius: 8, emitFrom: "volume" },
      initial: {
        life: { mode: "range", min: 0.4, max: 0.7 },
        speed: { mode: "range", min: 60, max: 160 },
        size: { mode: "range", min: 18, max: 34 },
        rotation: { mode: "range", min: 0, max: 360 },
        angularVelocity: { mode: "constant", value: 0 },
      },
      overLifetime: {
        size: { mode: "curve", keys: [{ t: 0, v: 1, ease: "easeOut" }, { t: 1, v: 0 }] },
        color: {
          keys: [
            { t: 0, r: 1, g: 0.9, b: 0.5, a: 1 },
            { t: 0.4, r: 1, g: 0.35, b: 0.08, a: 1 },
            { t: 1, r: 0.4, g: 0.05, b: 0, a: 0 },
          ],
        },
        rotation: null,
        velocity: {
          gravity: { x: 0, y: 40 },
          drag: { mode: "constant", value: 2.5 },
          speedMultiplier: null,
        },
      },
      space: "local",
      inheritVelocity: 0,
      subEmitters: null,
      trail: null,
    },
    {
      id: "smoke",
      name: "smoke",
      enabled: true,
      blend: "normal",
      texture: { ref: "smoke", frames: null },
      emission: {
        rateOverTime: { mode: "constant", value: 20 },
        bursts: [],
        delay: 0.05,
        rateOverDistance: null,
        prewarm: false,
        maxParticles: 128,
      },
      shape: { kind: "circle", radius: 12, emitFrom: "volume" },
      initial: {
        life: { mode: "range", min: 0.8, max: 1.4 },
        speed: { mode: "range", min: 10, max: 40 },
        size: { mode: "range", min: 30, max: 60 },
        rotation: { mode: "range", min: 0, max: 360 },
        angularVelocity: { mode: "range", min: -30, max: 30 },
      },
      overLifetime: {
        size: { mode: "curve", keys: [{ t: 0, v: 0.6, ease: "easeOut" }, { t: 1, v: 1.6 }] },
        color: {
          keys: [
            { t: 0, r: 0.3, g: 0.3, b: 0.32, a: 0 },
            { t: 0.2, r: 0.28, g: 0.28, b: 0.3, a: 0.5 },
            { t: 1, r: 0.15, g: 0.15, b: 0.17, a: 0 },
          ],
        },
        rotation: null,
        velocity: {
          gravity: { x: 0, y: -20 },
          drag: { mode: "constant", value: 1.5 },
          speedMultiplier: null,
        },
      },
      space: "local",
      inheritVelocity: 0,
      subEmitters: null,
      trail: null,
    },
  ],
};

// A minimal valid doc annotated with unknown fields at every nesting level, to
// prove unknown-field preservation + byte-stable round-trip (plan §2.10).
const unknowns = {
  schemaVersion: 2,
  meta: { name: "Unknowns", createdWith: "particlr@0.x", notes: "", metaExtra: "kept" },
  duration: 1,
  looping: false,
  seed: 1,
  layers: [
    {
      id: "l1",
      name: "layer",
      enabled: true,
      blend: "normal",
      texture: { ref: "square", frames: null, textureExtra: 7 },
      emission: {
        rateOverTime: { mode: "constant", value: 5, trackExtra: true },
        bursts: [],
        delay: 0,
        rateOverDistance: null,
        prewarm: false,
        maxParticles: 16,
        emissionExtra: [1, 2, 3],
      },
      shape: { kind: "point", emitFrom: "volume" },
      initial: {
        life: { mode: "constant", value: 1 },
        speed: { mode: "constant", value: 0 },
        size: { mode: "constant", value: 10 },
        rotation: { mode: "constant", value: 0 },
        angularVelocity: { mode: "constant", value: 0 },
      },
      overLifetime: {
        size: null,
        color: { keys: [{ t: 0, r: 1, g: 1, b: 1, a: 1, keyExtra: "x" }] },
        rotation: null,
        velocity: { gravity: { x: 0, y: 0 }, drag: null, speedMultiplier: null },
      },
      space: "local",
      inheritVelocity: 0,
      subEmitters: null,
      trail: null,
      layerExtra: { nested: { deep: [true, null, "value"] } },
    },
  ],
  futureField: { z: 1, a: [1, 2], nested: { keep: "me" } },
} as unknown as ParticleDoc;

writeFileSync(resolve(dir, "explosion.prt"), serializeParticle(toV3(explosion)));
writeFileSync(resolve(dir, "unknowns.prt"), serializeParticle(toV3(unknowns)));
// schemaVersion 14: two code layers, an emitter layer and a document palette.
const explosionV14 = toV3(explosion);
const codeLayerDoc = {
  ...explosionV14,
  meta: { name: "Code layers", createdWith: "particlr@0.x", notes: "Two code layers, an emitter, and a palette." },
  palette: ["#140c1c", "#442434", "#854c30", "#d04648", "#d27d2c", "#dad45e", "#deeed6", "#ffffff"],
  layers: [
    {
      kind: "code",
      id: "glyph",
      name: "glyph",
      enabled: true,
      blend: "add",
      offset: { x: 0, y: -12 },
      source: "function draw(p, t, ctx) {\n  p.clear();\n  p.disc(0, 0, 6 + 4 * Math.sin(t * Math.PI * 2), 5, 1);\n}\n",
      width: 32,
      height: 32,
      scale: 4,
    },
    {
      kind: "code",
      id: "ring",
      name: "ring",
      enabled: false,
      blend: "normal",
      tintParam: null,
      opacityParam: null,
      offset: { x: 0, y: 0 },
      source: "function draw(p, t, ctx) {\n  p.circle(0, 0, 10, 3, false);\n}\n",
      width: 64,
      height: 64,
      scale: 2,
    },
    { ...explosionV14.layers[0]!, id: "emit" },
  ],
} as unknown as ParticleDoc;
writeFileSync(resolve(dir, "code-layer.prt"), serializeParticle(codeLayerDoc));
console.log("wrote explosion.prt, unknowns.prt, code-layer.prt");
