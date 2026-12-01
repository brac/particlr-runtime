// Core helpers for baked code layers (schemaVersion 15, phase 19 M1):
// bakedFrameIndex (frame selection over normalized time) and frozenParams (which
// params a baked layer reads whose current value differs from the default).
import { describe, it, expect } from "vitest";
import {
  Effect,
  CodeLayerSlot,
  bakedFrameIndex,
  frozenParams,
  type CodeLayer,
  type ParamDef,
  type ParticleDoc,
} from "../../src/index.js";
import { makeDoc } from "../format/_helpers.js";

describe("bakedFrameIndex", () => {
  const table: [number, number, boolean, number][] = [
    // t, frames, looping, expected
    [0, 8, true, 0],
    [0.124, 8, true, 0],
    [0.125, 8, true, 1],
    [0.999, 8, true, 7],
    [1, 8, true, 0], // looping wraps
    [1.125, 8, true, 1],
    [2.5, 8, true, 4],
    [0, 8, false, 0],
    [0.5, 8, false, 4],
    [0.999, 8, false, 7],
    [1, 8, false, -1], // one-shot ended: nothing
    [1.5, 8, false, -1],
    [0, 1, true, 0],
    [0.7, 1, true, 0],
    [3.2, 1, true, 0],
    [0.7, 1, false, 0],
    [1, 1, false, -1],
    [0.5, 3, true, 1],
    [2 / 3, 3, true, 2],
    [0.9999999, 3, false, 2],
  ];
  for (const [t, frames, looping, want] of table) {
    it(`t=${t} frames=${frames} looping=${looping} -> ${want}`, () => {
      expect(bakedFrameIndex(t, frames, looping)).toBe(want);
    });
  }

  it("frame k covers [k/frames, (k+1)/frames) for every k", () => {
    for (const frames of [1, 2, 3, 7, 8, 30, 60]) {
      for (let k = 0; k < frames; k++) {
        expect(bakedFrameIndex(k / frames, frames, true)).toBe(k);
        expect(bakedFrameIndex(k / frames, frames, false)).toBe(k);
      }
    }
  });

  it("exact k/n lands on frame k despite float error (n = 22, 23, 26, 39, 43)", () => {
    // floor((15 / 22) * 22) is 14 in doubles; the epsilon must absorb that.
    for (const frames of [22, 23, 26, 39, 43]) {
      for (let k = 0; k < frames; k++) {
        expect(bakedFrameIndex(k / frames, frames, true)).toBe(k);
        expect(bakedFrameIndex(k / frames, frames, false)).toBe(k);
        expect(bakedFrameIndex(1 + k / frames, frames, true)).toBe(k);
      }
    }
  });

  it("never returns an index outside [0, frames) or below -1", () => {
    for (let i = 0; i <= 400; i++) {
      const t = i / 97;
      for (const looping of [true, false]) {
        const k = bakedFrameIndex(t, 7, looping);
        expect(k === -1 || (k >= 0 && k < 7)).toBe(true);
      }
    }
  });
});

describe("frozenParams", () => {
  const params: ParamDef[] = [
    { kind: "scalar", name: "charge", default: 1, min: 0, max: 2 },
    { kind: "scalar", name: "size", default: 1, min: 0, max: 4 },
    { kind: "color", name: "tint", default: { r: 1, g: 1, b: 1, a: 1 } },
  ];
  const layer = (reads: string[] | null): CodeLayer => ({
    id: "c",
    name: "glow",
    kind: "code",
    enabled: true,
    blend: "add",
    offset: { x: 0, y: 0 },
    source: "function draw(p, t, ctx) {}",
    width: 8,
    height: 8,
    scale: 1,
    ...(reads === null
      ? {}
      : { baked: { image: "data:image/png;base64,", frames: 1, cols: 1, rows: 1, fps: 30, fingerprint: "00000000", params: reads } }),
  });
  const setup = (reads: string[] | null) => {
    const doc: ParticleDoc = makeDoc({ params, layers: [layer(reads)] });
    const fx = new Effect(doc);
    const slot = fx.layers[0] as CodeLayerSlot;
    return { fx, slot };
  };

  it("is empty with every param at its default", () => {
    const { fx, slot } = setup(["charge", "size"]);
    expect(frozenParams(fx, slot)).toEqual([]);
  });

  it("names a read param whose value moved off its default", () => {
    const { fx, slot } = setup(["charge"]);
    fx.setParam("charge", 1.5);
    fx.setParam("size", 3); // not read: not reported
    expect(frozenParams(fx, slot)).toEqual(["charge"]);
  });

  it('expands "*" to every scalar param, never a colour param', () => {
    const { fx, slot } = setup(["*"]);
    fx.setParam("size", 2);
    fx.setParam("charge", 0);
    fx.setColorParam("tint", 1, 0, 0, 1);
    expect(frozenParams(fx, slot)).toEqual(["charge", "size"]);
  });

  it("ignores names that are not scalar params of the document", () => {
    const { fx, slot } = setup(["nope", "tint"]);
    fx.setColorParam("tint", 1, 0, 0, 1);
    expect(frozenParams(fx, slot)).toEqual([]);
  });

  it("is empty for a layer with no baked block", () => {
    const { fx, slot } = setup(null);
    fx.setParam("charge", 2);
    expect(frozenParams(fx, slot)).toEqual([]);
  });

  it("a param set back to its default is no longer frozen", () => {
    const { fx, slot } = setup(["charge"]);
    fx.setParam("charge", 2);
    fx.setParam("charge", 1);
    expect(frozenParams(fx, slot)).toEqual([]);
  });
});
