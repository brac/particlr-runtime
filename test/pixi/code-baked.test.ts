// Pixi v8 code-layer playback (schemaVersion 15, phase 19 M3): precedence live,
// host buffer, baked, none; frame selection over time; placement; the warnings.
//
// Node has no GL, so nothing here rasterises. The "pixels" asserted are the bytes
// the sprite's CURRENT texture samples: its frame rectangle cut out of the
// decoded sheet (or the uploaded live/host buffer), compared with the layer's own
// code drawn at t = k / frames (test/_codeBaked.ts). A wrong frame pick, a wrong
// slice, or a wrong source shows up as a byte mismatch.
import { describe, it, expect } from "vitest";
import { BufferImageSource, Sprite, Texture } from "pixi.js";
import {
  Effect,
  codeFingerprint,
  codeLayerFrozenParamWarning,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  type CodeLayerSlot,
  type ParticleDoc,
} from "../../src/index.js";
import { attachLiveCode } from "../../src/code/live.js";
import { PixiParticleRenderer } from "../../src/pixi/renderer.js";
import { decodeRgbaPng } from "../_png.js";
import { cropRgba, expectedCell, loadBakedDoc, pixelAt } from "../_codeBaked.js";

/** Deterministic Node stand-in for the browser decode: PNG bytes into a
 * BufferImageSource (straight alpha), counting calls. */
function pngLoader() {
  const calls: string[] = [];
  const loadTexture = async (url: string): Promise<Texture> => {
    calls.push(url);
    const { width, height, rgba } = decodeRgbaPng(url);
    return new Texture({ source: new BufferImageSource({ resource: new Uint8Array(rgba), width, height }) });
  };
  return { calls, loadTexture };
}

/** The bytes the sprite's current texture samples (its frame rectangle). */
function sampled(s: Sprite): Uint8ClampedArray {
  const tex = s.texture;
  const src = tex.source as BufferImageSource;
  const f = tex.frame;
  return cropRgba(src.resource as ArrayLike<number>, src.width, f.x, f.y, f.width, f.height);
}

function setup(mut?: (doc: ParticleDoc) => void) {
  const doc = loadBakedDoc();
  mut?.(doc);
  const fx = new Effect(doc, { seed: doc.seed });
  const loader = pngLoader();
  const r = new PixiParticleRenderer(fx, { loadTexture: loader.loadTexture });
  const [ring, bolt] = fx.codeSlots() as [CodeLayerSlot, CodeLayerSlot];
  return { doc, fx, r, ring, bolt, loader };
}

/** Step the effect until `t` seconds have elapsed in total (duration 1, steps
 * under maxDt). Tracked outside the effect, whose looping clock wraps. */
const elapsed = new WeakMap<Effect, number>();
function stepTo(fx: Effect, t: number): void {
  let e = elapsed.get(fx) ?? 0;
  while (e < t - 1e-9) {
    const dt = Math.min(1 / 25, t - e);
    fx.step(dt);
    e += dt;
  }
  elapsed.set(fx, e);
}

describe("PixiParticleRenderer: baked code layers (schema 15)", () => {
  it("hides while decoding, then shows the frame bakedFrameIndex picks, wrapping when looping", async () => {
    const { fx, r, ring, loader } = setup();
    const s = r.viewForLayer(0) as Sprite;
    r.sync();
    expect(s.renderable).toBe(false); // sheet still decoding
    await r.ready;
    expect(loader.calls.length).toBe(2); // one decode per baked layer

    for (const [t, k] of [[0, 0], [0.3, 1], [0.55, 2], [0.8, 3], [1.1, 0], [1.3, 1]] as const) {
      stepTo(fx, t);
      r.sync();
      expect(s.renderable).toBe(true);
      expect(Array.from(sampled(s))).toEqual(Array.from(expectedCell(fx, ring, k)));
    }
    r.destroy();
  });

  it("the quad centre carries the expected pixel colour for a known frame", async () => {
    const { fx, r, bolt } = setup();
    await r.ready;
    stepTo(fx, 0.4); // 8 frames: k = floor(0.4 * 8) = 3
    r.sync();
    const s = r.viewForLayer(1) as Sprite;
    const want = expectedCell(fx, bolt, 3);
    const centre = pixelAt(sampled(s), 16, 8, 8);
    expect(centre).toEqual(pixelAt(want, 16, 8, 8));
    expect(centre[3]).toBeGreaterThan(0); // the bolt's core disc is opaque there
    expect(Array.from(sampled(s))).toEqual(Array.from(want));
    r.destroy();
  });

  it("keeps placement: width*scale by height*scale, origin + offset, blend, tint and opacity, nearest", async () => {
    const { fx, r } = setup((doc) => {
      doc.params.push({ kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 });
      doc.params.push({ kind: "color", name: "hue", default: { r: 0, g: 1, b: 0, a: 0.5 } });
      const ring = doc.layers[0]!;
      if (ring.kind === "code") {
        ring.tintParam = "hue";
        ring.opacityParam = "fade";
      }
    });
    await r.ready;
    fx.setEmitterPosition(100, 50);
    fx.step(1 / 60); // the emitter position lands on step
    r.sync();
    const ring = r.viewForLayer(0) as Sprite;
    const bolt = r.viewForLayer(1) as Sprite;
    expect(ring.width).toBeCloseTo(24, 9);
    expect(ring.height).toBeCloseTo(24, 9);
    expect([ring.position.x, ring.position.y]).toEqual([100, 42]);
    expect(ring.blendMode).toBe("normal");
    expect(ring.tint).toBe(0x00ff00);
    expect(ring.alpha).toBeCloseTo(0.25, 9);
    expect(ring.texture.source.scaleMode).toBe("nearest");
    expect(bolt.width).toBeCloseTo(64, 9);
    expect(bolt.blendMode).toBe("add");
    expect(r.container.children).toEqual([ring, bolt]);
    r.destroy();
  });

  it("a one-shot holds its last frame until the end, then hides", async () => {
    const { fx, r, ring } = setup((doc) => {
      doc.looping = false;
    });
    await r.ready;
    const s = r.viewForLayer(0) as Sprite;
    stepTo(fx, 0.9);
    r.sync();
    expect(s.renderable).toBe(true);
    expect(Array.from(sampled(s))).toEqual(Array.from(expectedCell(fx, ring, 3)));
    stepTo(fx, 1.05);
    r.sync();
    expect(s.renderable).toBe(false);
    r.destroy();
  });

  it("no baked frames: hidden, warned once", async () => {
    const { r } = setup((doc) => {
      const ring = doc.layers[0]!;
      if (ring.kind === "code") delete ring.baked;
    });
    await r.ready;
    r.sync();
    r.sync();
    expect((r.viewForLayer(0) as Sprite).renderable).toBe(false);
    expect(r.warnings).toEqual([codeLayerNoBakedWarning("ring")]);
    r.destroy();
  });

  it("stale bake warns once and still plays; a moved param warns once per layer and param", async () => {
    const { fx, r, ring } = setup((doc) => {
      const l = doc.layers[0]!;
      if (l.kind === "code") l.source += "\n// edited after the bake\n";
    });
    await r.ready;
    r.sync();
    r.sync();
    expect(r.warnings).toEqual([codeLayerStaleBakeWarning("ring")]);
    expect(codeFingerprint(ring.layer.source)).not.toBe(ring.layer.baked!.fingerprint);
    expect((r.viewForLayer(0) as Sprite).renderable).toBe(true);

    fx.setParam("charge", 2.5); // bolt reads it; ring does not
    r.sync();
    r.sync();
    fx.setParam("charge", 0.5);
    r.sync();
    expect(r.warnings).toEqual([codeLayerStaleBakeWarning("ring"), codeLayerFrozenParamWarning("bolt", "charge")]);
    r.destroy();
  });

  it("live wins over host buffer and baked; render runs only when time moves", async () => {
    const { fx, r, ring } = setup();
    await r.ready;
    const s = r.viewForLayer(0) as Sprite;
    const liveBuf = new Uint8ClampedArray(12 * 12 * 4).fill(77);
    const calls: [number, number][] = [];
    ring.live = { render: (t, sec) => (calls.push([t, sec]), liveBuf) };
    ring.setBuffer(new Uint8ClampedArray(12 * 12 * 4).fill(9));
    stepTo(fx, 0.3);
    r.sync();
    r.sync(); // same time: no second render
    expect(calls).toEqual([[fx.normalizedTime(), fx.time]]);
    expect(s.renderable).toBe(true);
    expect((s.texture.source as BufferImageSource).resource).toBe(liveBuf);
    expect(Array.from(sampled(s))).toEqual(Array.from(liveBuf));
    stepTo(fx, 0.35);
    r.sync();
    expect(calls.length).toBe(2);

    // Host buffer beats baked once live is gone.
    ring.live = null;
    r.sync();
    expect(pixelAt(sampled(s), 12, 6, 6)).toEqual([9, 9, 9, 9]);

    // Baked once the host buffer is cleared.
    ring.clearBuffer();
    r.sync();
    expect(Array.from(sampled(s))).toEqual(Array.from(expectedCell(fx, ring, 1)));
    // Playing live never warns about frozen params.
    expect(r.warnings).toEqual([]);
    r.destroy();
  });

  it("live render returning null plays baked for that frame; a moved param under live does not warn", async () => {
    const { fx, r, bolt } = setup();
    await r.ready;
    const s = r.viewForLayer(1) as Sprite;
    bolt.live = { render: () => null };
    fx.setParam("charge", 2);
    stepTo(fx, 0.4);
    r.sync();
    expect(Array.from(sampled(s))).toEqual(Array.from(expectedCell(fx, bolt, 3)));
    r.destroy();
  });

  it("a live draw that throws falls back to baked through attachLiveCode", async () => {
    const { fx, r, ring } = setup();
    await r.ready;
    const h = attachLiveCode(fx, {
      particlrCode: 1,
      layers: {
        ring: {
          fingerprint: codeFingerprint(ring.layer.source),
          draw: () => {
            throw new Error("boom");
          },
        },
      },
    });
    stepTo(fx, 0.55);
    r.sync();
    expect(ring.live).toBeNull();
    const s = r.viewForLayer(0) as Sprite;
    expect(s.renderable).toBe(true);
    expect(Array.from(sampled(s))).toEqual(Array.from(expectedCell(fx, ring, 2)));
    expect(h.warnings.length).toBeGreaterThan(0);
    r.destroy();
  });

  it("a disabled layer never runs its live draw, and runs it once enabled", async () => {
    const { fx, r, ring } = setup();
    await r.ready;
    const s = r.viewForLayer(0) as Sprite;
    let calls = 0;
    ring.live = { render: () => (calls++, new Uint8ClampedArray(12 * 12 * 4).fill(50)) };
    ring.layer.enabled = false;
    stepTo(fx, 0.3);
    r.sync();
    stepTo(fx, 0.4);
    r.sync();
    expect(calls).toBe(0);
    expect(s.renderable).toBe(false);
    ring.layer.enabled = true;
    r.sync();
    expect(calls).toBe(1);
    expect(s.renderable).toBe(true);
    r.destroy();
  });

  it("with the clock stopped, setParam and reset(seed) re-render live on the next sync", async () => {
    const { fx, r, ring } = setup();
    await r.ready;
    const s = r.viewForLayer(0) as Sprite;
    attachLiveCode(fx, {
      particlrCode: 1,
      layers: {
        ring: {
          fingerprint: codeFingerprint(ring.layer.source),
          // Painter coords are centred: (0, 0) is sheet pixel (6, 6) of the 12 x 12 ring.
          // Pixel (6, 6) reads charge; pixel (7, 6) reads the seed's low bit.
          draw: (p, _t, ctx) => {
            p.set(0, 0, ctx.params.charge! > 2 ? 7 : 1);
            p.set(1, 0, (ctx.seed & 1) === 1 ? 6 : 2);
          },
        },
      },
    });
    stepTo(fx, 0.3);
    fx.timeScale = 0;
    r.sync();
    const before = pixelAt(sampled(s), 12, 6, 6);
    expect(before[3]).toBe(255);
    fx.setParam("charge", 3);
    fx.step(1 / 60); // clock frozen: t and seconds unchanged
    r.sync();
    expect(pixelAt(sampled(s), 12, 6, 6)).not.toEqual(before);

    // reset(seed) at the same t: find a seed whose layer seed flips the low bit.
    const seedBit = (): number => ring.seed & 1;
    fx.reset(0);
    r.sync();
    const bit0 = seedBit();
    const px0 = pixelAt(sampled(s), 12, 7, 6);
    let seed = 1;
    for (; seed < 64; seed++) {
      fx.reset(seed);
      if (seedBit() !== bit0) break;
    }
    fx.reset(0);
    r.sync();
    fx.reset(seed); // same t (0) as the cached frame
    r.sync();
    expect(pixelAt(sampled(s), 12, 7, 6)).not.toEqual(px0);
    r.destroy();
  });

  it("a sheet that fails to decode hides the layer and warns", async () => {
    const doc = loadBakedDoc();
    // Fresh cache keys: other tests already decoded the real sheets.
    for (const l of doc.layers) if (l.kind === "code" && l.baked) l.baked.image += "#undecodable";
    const fx = new Effect(doc, { seed: doc.seed });
    const r = new PixiParticleRenderer(fx, {
      loadTexture: async () => {
        throw new Error("nope");
      },
    });
    await r.ready;
    r.sync();
    expect((r.viewForLayer(0) as Sprite).renderable).toBe(false);
    expect(r.warnings).toContain('Code layer "ring": baked frames could not be decoded.');
    r.destroy();
  });
});
