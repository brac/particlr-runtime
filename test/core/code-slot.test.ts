import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Effect,
  CodeLayerSlot,
  LayerSim,
  deriveLayerSeed,
  parseParticle,
  CODE_LAYER_LIMITS,
  type CodeLayer,
  type EmitterLayer,
  type ParticleDoc,
} from "../../src/index.js";
import { makeDoc, makeLayer } from "../format/_helpers.js";
import { stateHash } from "./_statehash.js";

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
function fixture(name: string): ParticleDoc {
  const p = parseParticle(readFileSync(resolve(fixtures, name), "utf8"));
  if (!p.ok) throw new Error(`${name}: ${JSON.stringify(p.errors)}`);
  return p.doc!;
}

function codeLayer(over: Partial<CodeLayer> = {}): CodeLayer {
  return {
    id: "c1",
    name: "code",
    kind: "code",
    enabled: true,
    blend: "add",
    offset: { x: 3, y: -4 },
    source: "function draw(p, t, ctx) {}",
    width: 8,
    height: 4,
    scale: CODE_LAYER_LIMITS.defaultScale,
    ...over,
  };
}

describe("CodeLayerSlot in Effect (phase 18)", () => {
  it("effect with a code layer builds a slot at its index", () => {
    const doc = makeDoc({ layers: [makeLayer({ id: "a" }), codeLayer(), makeLayer({ id: "b" })] });
    const fx = new Effect(doc, { seed: 7 });
    expect(fx.layers.length).toBe(3);
    expect(fx.layers[0]).toBeInstanceOf(LayerSim);
    const slot = fx.layers[1]!;
    expect(slot).toBeInstanceOf(CodeLayerSlot);
    expect(slot.kind).toBe("code");
    expect((slot as CodeLayerSlot).index).toBe(1);
    expect(slot.layer).toBe(doc.layers[1]);
    expect(fx.layers[2]).toBeInstanceOf(LayerSim);
    expect(fx.layers[2]!.layer.id).toBe("b");
    expect(fx.codeSlots()).toEqual([slot]);
    // Code slots hold no particles; stepping a mixed doc works.
    for (let i = 0; i < 30; i++) fx.step(1 / 60);
    expect(fx.particleCount).toBeGreaterThan(0);
  });

  it("slot seed equals deriveLayerSeed, and reset(seed) re-derives it and clears the buffer", () => {
    const doc = makeDoc({ layers: [makeLayer(), codeLayer()] });
    const fx = new Effect(doc, { seed: 99 });
    const slot = fx.codeSlots()[0]!;
    expect(slot.seed).toBe(deriveLayerSeed(99, 1));
    slot.setBuffer(new Uint8ClampedArray(8 * 4 * 4));
    const v = slot.bufferVersion;
    fx.reset(1234);
    expect(slot.seed).toBe(deriveLayerSeed(1234, 1));
    expect(slot.buffer).toBeNull();
    expect(slot.bufferVersion).toBeGreaterThan(v);
  });

  it("emitter seeds follow document index across a code layer", () => {
    // The emitter after a code layer seeds from its DOCUMENT index (2), not its
    // emitter-only position (1): its stream must match the same emitter placed at
    // index 2 behind another emitter.
    const b = makeLayer({ id: "b" });
    const mixed = new Effect(makeDoc({ layers: [makeLayer({ id: "a" }), codeLayer(), b] }), { seed: 5 });
    const pure = new Effect(makeDoc({ layers: [makeLayer({ id: "a" }), makeLayer({ id: "x", enabled: false }), b] }), { seed: 5 });
    for (let i = 0; i < 20; i++) {
      mixed.step(1 / 60);
      pure.step(1 / 60);
    }
    const mb = mixed.layers[2] as LayerSim;
    const pb = pure.layers[2] as LayerSim;
    expect(mb.count).toBe(pb.count);
    expect(Array.from(mb.pool.x.slice(0, mb.count))).toEqual(Array.from(pb.pool.x.slice(0, pb.count)));
  });

  it("sub-emitter parent seeds follow document index across a code layer", () => {
    // Parent at document index 1 behind a code layer: its event streams must seed
    // from deriveLayerSeed(seed, 1), exactly as behind a disabled emitter.
    const parent = makeLayer({
      id: "p",
      subEmitters: [{ trigger: "death", layerId: "c", count: 3, probability: 1, inheritVelocity: 0.5, inheritColor: false }],
    });
    const child = makeLayer({
      id: "c",
      emission: { ...makeLayer().emission, rateOverTime: { mode: "constant", value: 0 }, bursts: [] },
    });
    const run = (first: CodeLayer | EmitterLayer) => {
      const fx = new Effect(makeDoc({ duration: 2, looping: false, layers: [first, parent, child] }), { seed: 11 });
      for (let i = 0; i < 90; i++) fx.step(1 / 60);
      const c = fx.layers[2] as LayerSim;
      return { count: c.count, x: Array.from(c.pool.x.slice(0, c.count)), vx: Array.from(c.pool.velX.slice(0, c.count)) };
    };
    const mixed = run(codeLayer());
    const pure = run(makeLayer({ id: "x", enabled: false }));
    expect(mixed.count).toBeGreaterThan(0);
    expect(mixed).toEqual(pure);
  });

  it("setBuffer bumps version and rejects wrong length", () => {
    const fx = new Effect(makeDoc({ layers: [codeLayer()] }));
    const slot = fx.codeSlots()[0]!;
    expect(slot.buffer).toBeNull();
    const v0 = slot.bufferVersion;
    const rgba = new Uint8ClampedArray(8 * 4 * 4);
    slot.setBuffer(rgba);
    expect(slot.buffer).toBe(rgba);
    expect(slot.bufferVersion).toBe(v0 + 1);
    expect(() => slot.setBuffer(new Uint8ClampedArray(8 * 4 * 4 - 4))).toThrow();
    expect(slot.bufferVersion).toBe(v0 + 1);
    expect(slot.buffer).toBe(rgba);
    slot.clearBuffer();
    expect(slot.buffer).toBeNull();
    expect(slot.bufferVersion).toBe(v0 + 2);
  });

  it("tint and opacity params resolve onto the slot", () => {
    const doc = makeDoc({
      params: [
        { kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 },
        { kind: "color", name: "hue", default: { r: 1, g: 0.5, b: 0, a: 1 } },
      ],
      layers: [codeLayer({ tintParam: "hue", opacityParam: "fade" }), codeLayer({ id: "c2" })],
    });
    const fx = new Effect(doc);
    const [s, plain] = fx.codeSlots();
    expect(s!.opacityMul).toBe(0.5);
    expect(s!.tintMul).toEqual({ r: 1, g: 0.5, b: 0, a: 1 });
    expect(plain!.opacityMul).toBeNull();
    expect(plain!.tintMul).toBeNull();
    fx.setParam("fade", 0.25);
    fx.setColorParam("hue", 0, 1, 0, 1);
    expect(s!.opacityMul).toBe(0.25);
    expect(s!.tintMul).toEqual({ r: 0, g: 1, b: 0, a: 1 });
  });

  it("normalizedTime wraps for looping and passes 1 for one-shots", () => {
    const loop = new Effect(makeDoc({ duration: 1, looping: true, layers: [codeLayer()] }));
    for (let i = 0; i < 30; i++) loop.step(1 / 20); // 1.5 s
    expect(loop.normalizedTime()).toBeGreaterThanOrEqual(0);
    expect(loop.normalizedTime()).toBeLessThan(1);
    expect(loop.normalizedTime()).toBeCloseTo(0.5, 6);
    const once = new Effect(makeDoc({ duration: 1, looping: false, layers: [codeLayer()] }));
    for (let i = 0; i < 10; i++) once.step(1 / 20);
    expect(once.normalizedTime()).toBeCloseTo(0.5, 6);
    for (let i = 0; i < 30; i++) once.step(1 / 20);
    expect(once.normalizedTime()).toBeGreaterThanOrEqual(1);
    once.step(1 / 20);
    expect(once.normalizedTime()).toBeGreaterThanOrEqual(1);
  });

  it("emitter-only document simulates byte-identically to before", () => {
    // The inertness fixture (explosion.prt, seed 1, 1/60 steps). Hashes pinned
    // from HEAD 07956a5, before CodeLayerSlot existed.
    const fx = new Effect(fixture("explosion.prt"), { seed: 1 });
    const hs: string[] = [];
    for (let i = 0; i < 120; i++) {
      fx.step(1 / 60);
      if ((i + 1) % 40 === 0) hs.push(stateHash(fx));
    }
    expect(hs).toEqual(["b4891586", "6e29b0ee", "b0480584"]);
    expect(fx.codeSlots()).toEqual([]);
  });

  it("the code-layer fixture builds (two slots, one emitter)", () => {
    const fx = new Effect(fixture("code-layer.prt"));
    expect(fx.layers.map((l) => l instanceof CodeLayerSlot)).toEqual([true, true, false]);
  });
});
