// Pixi v7 code-layer playback (schemaVersion 15, phase 19 M3): baked frames only.
// A live hook warns once and plays baked; no baked frames hides the layer (no
// sprite) with a warning. Runs in the vitest `pixi7` project (pixi.js@7.4.3).
//
// Node has no GL, so nothing rasterises. The "pixels" asserted are the bytes the
// sprite's current texture samples (its frame rectangle cut out of the decoded
// sheet), compared with the layer's own code drawn at t = k / frames.
import { describe, it, expect } from "vitest";
import { ALPHA_MODES, BLEND_MODES, SCALE_MODES, Sprite, Texture } from "pixi.js";
import {
  Effect,
  codeLayerFrozenParamWarning,
  codeLayerLiveUnsupportedWarning,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  type CodeLayerSlot,
  type ParticleDoc,
} from "../../src/index.js";
import { PixiParticleRenderer } from "../../src/pixi7/renderer.js";
import { decodeRgbaPng } from "../_png.js";
import { cropRgba, expectedCell, loadBakedDoc, pixelAt } from "../_codeBaked.js";
import { makeLayer } from "../format/_helpers.js";

function pngLoader() {
  const calls: string[] = [];
  const loadTexture = async (url: string): Promise<Texture> => {
    calls.push(url);
    const { width, height, rgba } = decodeRgbaPng(url);
    return Texture.fromBuffer(new Uint8Array(rgba), width, height, {
      alphaMode: ALPHA_MODES.UNPACK,
      scaleMode: SCALE_MODES.LINEAR,
    });
  };
  return { calls, loadTexture };
}

function sampled(s: Sprite): Uint8ClampedArray {
  const tex = s.texture;
  const base = tex.baseTexture;
  const data = (base.resource as unknown as { data: Uint8Array }).data;
  const f = tex.frame;
  return cropRgba(data, base.width, f.x, f.y, f.width, f.height);
}

function setup(mut?: (doc: ParticleDoc) => void) {
  const doc = loadBakedDoc();
  mut?.(doc);
  const fx = new Effect(doc, { seed: doc.seed });
  const loader = pngLoader();
  const r = new PixiParticleRenderer(fx, { loadTexture: loader.loadTexture });
  const [ring, bolt] = fx.codeSlots() as [CodeLayerSlot, CodeLayerSlot];
  return { fx, r, ring, bolt, loader };
}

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

/** The code sprites, in container order (they are the only plain Sprites). */
const codeSprites = (r: PixiParticleRenderer) =>
  r.container.children.filter((c): c is Sprite => c instanceof Sprite);

describe("PixiParticleRenderer (v7): baked code layers (schema 15)", () => {
  it("hides while decoding, then plays the selected frame, wrapping when looping", async () => {
    const { fx, r, ring, loader } = setup();
    const [s] = codeSprites(r);
    r.sync();
    expect(s!.renderable).toBe(false);
    await r.ready;
    expect(loader.calls.length).toBe(2);
    for (const [t, k] of [[0, 0], [0.3, 1], [0.55, 2], [0.8, 3], [1.1, 0], [1.3, 1]] as const) {
      stepTo(fx, t);
      r.sync();
      expect(s!.renderable).toBe(true);
      expect(Array.from(sampled(s!))).toEqual(Array.from(expectedCell(fx, ring, k)));
    }
    r.destroy();
  });

  it("the quad centre carries the expected pixel colour; placement, blend, tint, nearest", async () => {
    const { fx, r, bolt } = setup((doc) => {
      doc.params.push({ kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 });
      const l = doc.layers[1]!;
      if (l.kind === "code") l.opacityParam = "fade";
    });
    await r.ready;
    fx.setEmitterPosition(100, 50);
    stepTo(fx, 0.4); // 8 frames: k = 3
    r.sync();
    const [ring, s] = codeSprites(r);
    const want = expectedCell(fx, bolt, 3);
    const centre = pixelAt(sampled(s!), 16, 8, 8);
    expect(centre).toEqual(pixelAt(want, 16, 8, 8));
    expect(centre[3]).toBeGreaterThan(0);
    expect(Array.from(sampled(s!))).toEqual(Array.from(want));
    expect(s!.width).toBeCloseTo(64, 9);
    expect(s!.height).toBeCloseTo(64, 9);
    expect([s!.position.x, s!.position.y]).toEqual([100, 50]);
    expect([ring!.position.x, ring!.position.y]).toEqual([100, 42]);
    expect(s!.blendMode).toBe(BLEND_MODES.ADD);
    expect(s!.alpha).toBeCloseTo(0.5, 9);
    expect(s!.tint).toBe(0xffffff);
    expect(s!.texture.baseTexture.scaleMode).toBe(SCALE_MODES.NEAREST);
    r.destroy();
  });

  it("keeps document order among emitter layers", async () => {
    const { r } = setup((doc) => {
      doc.layers.splice(1, 0, makeLayer({ id: "mid" }));
    });
    const kids = r.container.children;
    expect(kids.length).toBe(3);
    expect(kids[0]).toBeInstanceOf(Sprite);
    expect(kids[1]).not.toBeInstanceOf(Sprite);
    expect(kids[2]).toBeInstanceOf(Sprite);
    r.destroy();
  });

  it("a one-shot hides after its end", async () => {
    const { fx, r, ring } = setup((doc) => {
      doc.looping = false;
    });
    await r.ready;
    const [s] = codeSprites(r);
    stepTo(fx, 0.9);
    r.sync();
    expect(Array.from(sampled(s!))).toEqual(Array.from(expectedCell(fx, ring, 3)));
    stepTo(fx, 1.05);
    r.sync();
    expect(s!.renderable).toBe(false);
    r.destroy();
  });

  it("the four warnings, each once", async () => {
    const { fx, r, ring } = setup((doc) => {
      const l = doc.layers[0]!;
      if (l.kind === "code") l.source += "\n// edited\n";
      const bare = structuredClone(doc.layers[0]!);
      if (bare.kind === "code") {
        bare.id = "bare";
        bare.name = "bare";
        delete bare.baked;
      }
      doc.layers.push(bare);
    });
    await r.ready;
    ring.live = { render: () => new Uint8ClampedArray(12 * 12 * 4) };
    fx.setParam("charge", 2.5);
    r.sync();
    r.sync();
    expect(r.warnings).toEqual([
      codeLayerStaleBakeWarning("ring"),
      codeLayerNoBakedWarning("bare"),
      codeLayerLiveUnsupportedWarning("ring"),
      codeLayerFrozenParamWarning("bolt", "charge"),
    ]);
    // The live layer still plays baked.
    expect(codeSprites(r)[0]!.renderable).toBe(true);
    expect(codeSprites(r).length).toBe(2); // the bare layer has no sprite
    r.destroy();
  });
});
