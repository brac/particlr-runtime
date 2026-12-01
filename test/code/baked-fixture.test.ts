// The code-layer-baked.prt fixture (schemaVersion 15) holds REAL baked sheets:
// every cell equals renderCodeFrame at t = k / frames under the spec's bake rules
// (FORMAT_SPEC "Baked frames"). Milestone M2's live parity test leans on this.
// Regenerate the fixture only with:
//   npx tsx packages/runtime/scripts/bake-code-fixture.ts
// This test derives its inputs independently of that script: the slot seed comes
// from an Effect (not deriveLayerSeed), params from Effect.getParam.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  parseParticle,
  Effect,
  CodeLayerSlot,
  resolvePalette,
  codeFingerprint,
  codeParamReads,
  CODE_BAKE_LIMITS,
  type CodeLayer,
  type ParticleDoc,
} from "../../src/index.js";
import { createFrame, renderCodeFrame, type DrawFn } from "../../src/code/index.js";
import { decodeRgbaPng } from "../_png.js";

const path = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures/code-layer-baked.prt");

function load(): ParticleDoc {
  const r = parseParticle(readFileSync(path, "utf8"));
  if (!r.ok || r.doc === null) throw new Error(JSON.stringify(r.errors));
  return r.doc;
}

function render(doc: ParticleDoc, slot: CodeLayerSlot, fx: Effect, t: number): Uint8ClampedArray {
  const l = slot.layer;
  const draw = new Function(`${l.source}\nreturn draw;`)() as DrawFn;
  const params: Record<string, number> = {};
  for (const p of doc.params) if (p.kind === "scalar") params[p.name] = fx.getParam(p.name);
  return renderCodeFrame(draw, createFrame(l.width, l.height), t, {
    seconds: t * doc.duration,
    duration: doc.duration,
    seed: slot.seed,
    params,
    palette: resolvePalette(doc),
    width: l.width,
    height: l.height,
    looping: doc.looping,
  }, new Uint8ClampedArray(l.width * l.height * 4));
}

function cell(sheet: { width: number; rgba: Uint8Array }, l: CodeLayer, k: number, cols: number): Uint8Array {
  const out = new Uint8Array(l.width * l.height * 4);
  const x0 = (k % cols) * l.width, y0 = Math.floor(k / cols) * l.height;
  for (let y = 0; y < l.height; y++) {
    out.set(sheet.rgba.subarray(((y0 + y) * sheet.width + x0) * 4, ((y0 + y) * sheet.width + x0 + l.width) * 4), y * l.width * 4);
  }
  return out;
}

describe("code-layer-baked.prt fixture", () => {
  const doc = load();
  const fx = new Effect(doc);
  const slots = fx.layers.filter((l): l is CodeLayerSlot => l.kind === "code");

  it("has two baked code layers, at least one reading a param, with a non-default param default", () => {
    expect(doc.schemaVersion).toBe(15);
    expect(slots.length).toBe(2);
    expect(slots.some((s) => s.layer.baked!.params.includes("charge"))).toBe(true);
    expect(doc.params.some((p) => p.kind === "scalar" && p.default !== 1)).toBe(true);
  });

  for (const which of [0, 1]) {
    it(`layer ${which}: grid and metadata follow the bake rules`, () => {
      const l = slots[which]!.layer;
      const b = l.baked!;
      const fps = l.bakeFps ?? CODE_BAKE_LIMITS.defaultFps;
      expect(b.fps).toBe(fps);
      expect(b.frames).toBe(Math.max(1, Math.round(doc.duration * fps)));
      expect(b.cols).toBe(Math.min(b.frames, Math.floor(CODE_BAKE_LIMITS.maxSheet / l.width)));
      expect(b.rows).toBe(Math.ceil(b.frames / b.cols));
      expect(b.fingerprint).toBe(codeFingerprint(l.source));
      expect(b.params).toEqual(codeParamReads(l.source));
      const sheet = decodeRgbaPng(b.image);
      expect(sheet.width).toBe(b.cols * l.width);
      expect(sheet.height).toBe(b.rows * l.height);
    });

    it(`layer ${which}: every baked frame equals renderCodeFrame at k / frames byte for byte`, () => {
      const slot = slots[which]!;
      const l = slot.layer;
      const b = l.baked!;
      const sheet = decodeRgbaPng(b.image);
      const seen = new Set<string>();
      for (let k = 0; k < b.frames; k++) {
        const want = render(doc, slot, fx, k / b.frames);
        const got = cell(sheet, l, k, b.cols);
        expect(Buffer.from(got).equals(Buffer.from(want.buffer, want.byteOffset, want.byteLength))).toBe(true);
        expect(got.some((v, i) => i % 4 === 3 && v > 0)).toBe(true); // not blank
        seen.add(Buffer.from(got).toString("base64"));
      }
      expect(seen.size).toBeGreaterThan(1); // frames move
    });
  }

  it("a shifted t or a moved param gives different bytes (the comparison can fail)", () => {
    const slot = slots.find((s) => s.layer.baked!.params.includes("charge"))!;
    const b = slot.layer.baked!;
    const sheet = decodeRgbaPng(b.image);
    const k = 2;
    const got = Buffer.from(cell(sheet, slot.layer, k, b.cols));
    const shifted = render(doc, slot, fx, (k + 0.5) / b.frames);
    expect(got.equals(Buffer.from(shifted.buffer))).toBe(false);
    const fx2 = new Effect(doc);
    fx2.setParam("charge", 3);
    const moved = render(doc, fx2.layers[slot.index] as CodeLayerSlot, fx2, k / b.frames);
    expect(got.equals(Buffer.from(moved.buffer))).toBe(false);
  });
});
