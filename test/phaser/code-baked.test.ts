// @vitest-environment jsdom
// Phaser 4 code-layer playback (schemaVersion 15, phase 19 M4): baked frames
// only. A code layer is a `ParticlrLayer` GO submitting ONE quad through the
// quad batcher: the sheet cell's window comes from `frameUV` (v bottom-up, as
// every Phaser texture samples), the quad is width*scale by height*scale centred
// on the emitter plus offset. A live hook warns once and plays baked; no baked
// frames adds no GO and warns.
//
// Node has no GL. The "pixels" asserted are the bytes the submitted texture
// window cuts out of the decoded sheet (window read back in Phaser's bottom-up
// texture space), compared with the layer's own code drawn at t = k / frames.
// Phaser is imported dynamically after the canvas stub (see _phaserEnv.ts).
import { describe, it, expect, beforeAll } from "vitest";
import { installPhaserCanvasStub } from "./_phaserEnv.js";
import { makeFakeScene, type FakeScene } from "./_fakes.js";
import {
  Effect,
  codeLayerFrozenParamWarning,
  codeLayerLiveUnsupportedWarning,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  type CodeLayerSlot,
  type ParticleDoc,
} from "../../src/index.js";
import { decodeRgbaPng } from "../_png.js";
import { cropRgba, expectedCell, loadBakedDoc, pixelAt, regridBaked } from "../_codeBaked.js";
import { makeLayer } from "../format/_helpers.js";

beforeAll(() => installPhaserCanvasStub());

interface SheetTex {
  key: string;
  rgba: Uint8Array;
  filter: number;
  source: { width: number; height: number; glTexture: object };
  get(): { source: SheetTex["source"]; width: number; height: number };
  setFilter(m: number): void;
}

function pngLoader() {
  const calls: string[] = [];
  // setup() is async (dynamic imports), so its caller only resumes after the
  // decode would have settled: hold decodes until the test releases them.
  let release!: () => void;
  const held = new Promise<void>((res) => (release = res));
  const loadTexture = async (url: string): Promise<SheetTex> => {
    calls.push(url);
    await held;
    const { width, height, rgba } = decodeRgbaPng(url);
    const source = { width, height, glTexture: { url } };
    const t: SheetTex = {
      key: `sheet${calls.length}`,
      rgba,
      filter: 0,
      source,
      get: () => ({ source, width, height }),
      setFilter(m) {
        t.filter = m;
      },
    };
    return t;
  };
  return { calls, loadTexture, release };
}

type Go = {
  visible: boolean;
  x: number;
  y: number;
  blendMode: number;
  view: { sim: { layer: { kind?: string } }; texture: SheetTex };
  renderWebGLStep: (...a: never[]) => void;
};

async function setup(mut?: (doc: ParticleDoc) => void) {
  const { PhaserParticleRenderer } = await import("../../src/phaser/renderer.js");
  const scene = await makeFakeScene();
  const doc = loadBakedDoc();
  mut?.(doc);
  const fx = new Effect(doc, { seed: doc.seed });
  const loader = pngLoader();
  const r = new PhaserParticleRenderer(fx, { scene: scene as never, autoStep: false, loadTexture: loader.loadTexture as never });
  const [ring, bolt] = fx.codeSlots() as [CodeLayerSlot, CodeLayerSlot];
  const ready = () => (loader.release(), r.ready);
  return { fx, r, ring, bolt, loader, scene, ready };
}

const kids = (r: { gameObject: { list: unknown[] } }) => r.gameObject.list as Go[];
const codeGos = (r: { gameObject: { list: unknown[] } }) => kids(r).filter((g) => g.view.sim.layer.kind === "code");

/** Run the GO's real render step and return the quad it submitted (or null). */
async function draw(scene: FakeScene, go: Go): Promise<unknown[] | null> {
  const Phaser = (await import("phaser")).default;
  const M = Phaser.GameObjects.Components.TransformMatrix;
  const before = scene.quadHandler.calls.length;
  const ctx = { camera: { addToRenderList() {}, matrixExternal: new M(), matrix: new M(), matrixCombined: new M(), scrollX: 0, scrollY: 0, id: 1 } };
  go.renderWebGLStep(null as never, go as never, ctx as never, null as never);
  const calls = scene.quadHandler.calls.slice(before);
  expect(calls.length).toBeLessThanOrEqual(1);
  return calls[0] ?? null;
}

/** The sheet bytes a submitted quad samples: (texX, texY, texW, texH) with
 * texY at the quad's top and v = 0 at the BOTTOM of the sheet. */
function sampled(go: Go, call: unknown[]): Uint8ClampedArray {
  const tex = go.view.texture;
  expect(call[1]).toBe(tex.source.glTexture);
  const { width: W, height: H } = tex.source;
  const [u, v, uw, vh] = call.slice(10, 14) as number[];
  const x = Math.round(u! * W);
  const y = Math.round((1 - v!) * H);
  return cropRgba(tex.rgba, W, x, y, Math.round(uw! * W), Math.round(-vh! * H));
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

describe("PhaserParticleRenderer: baked code layers (schema 15)", () => {
  it("hides while decoding, then plays the selected frame, wrapping when looping", async () => {
    const { fx, r, ring, loader, scene, ready } = await setup();
    const [g] = codeGos(r);
    r.sync();
    expect(g!.visible).toBe(false);
    expect(await draw(scene, g!)).toBeNull();
    await ready();
    expect(loader.calls.length).toBe(2);
    for (const [t, k] of [[0, 0], [0.3, 1], [0.55, 2], [0.8, 3], [1.1, 0], [1.3, 1]] as const) {
      stepTo(fx, t);
      r.sync();
      expect(g!.visible).toBe(true);
      const call = (await draw(scene, g!))!;
      expect(Array.from(sampled(g!, call))).toEqual(Array.from(expectedCell(fx, ring, k)));
    }
    r.destroy();
  });

  it("selects cells row-major from the top-left of a multi-row sheet", async () => {
    const { fx, r, bolt, scene, ready } = await setup((doc) => regridBaked(doc, 1, 3, 3));
    await ready();
    const g = codeGos(r)[1]!;
    for (let k = 0; k < 8; k++) {
      stepTo(fx, k / 8 + 0.01);
      r.sync();
      const call = (await draw(scene, g))!;
      expect(Array.from(sampled(g, call))).toEqual(Array.from(expectedCell(fx, bolt, k)));
    }
    r.destroy();
  });

  it("the quad centre carries the expected pixel colour; placement, size, blend, tint, nearest", async () => {
    const Phaser = (await import("phaser")).default;
    const { fx, r, bolt, scene, ready } = await setup((doc) => {
      doc.params.push({ kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 });
      const l = doc.layers[1]!;
      if (l.kind === "code") l.opacityParam = "fade";
    });
    await ready();
    fx.setEmitterPosition(100, 50);
    stepTo(fx, 0.4); // 8 frames: k = 3
    r.sync();
    const [ring, g] = codeGos(r);
    const call = (await draw(scene, g!))!;
    const want = expectedCell(fx, bolt, 3);
    const centre = pixelAt(sampled(g!, call), 16, 8, 8);
    expect(centre).toEqual(pixelAt(want, 16, 8, 8));
    expect(centre[3]).toBeGreaterThan(0);
    expect(Array.from(sampled(g!, call))).toEqual(Array.from(want));
    // Corners TL, BL, TR, BR: a 64 x 64 quad centred on (100, 50), y-down.
    expect(call.slice(2, 10)).toEqual([68, 18, 68, 82, 132, 18, 132, 82]);
    expect([g!.x, g!.y]).toEqual([100, 50]);
    expect([ring!.x, ring!.y]).toEqual([100, 42]);
    const reg = scene.sys.renderer;
    expect(g!.blendMode).toBe(reg.blendModes.length - 1); // the custom ONE,ONE add slot
    expect(ring!.blendMode).toBe(0); // NORMAL
    const tint = Phaser.Renderer.WebGL.Utils.getTintAppendFloatAlpha(0xffffff, 0.5);
    expect(call.slice(15, 19)).toEqual([tint, tint, tint, tint]);
    expect(g!.view.texture.filter).toBe(Phaser.Textures.FilterMode.NEAREST);
    r.destroy();
  });

  it("keeps document order among emitter layers", async () => {
    const { r, fx } = await setup((doc) => {
      doc.layers.splice(1, 0, makeLayer({ id: "mid" }));
    });
    const list = kids(r);
    expect(list.length).toBe(3);
    expect(list[1]!.view.sim).toBe(fx.layers[1]);
    expect(list[0]!.view.sim.layer.kind).toBe("code");
    expect(list[2]!.view.sim.layer.kind).toBe("code");
    r.destroy();
  });

  it("a one-shot hides after its end", async () => {
    const { fx, r, ring, scene, ready } = await setup((doc) => {
      doc.looping = false;
    });
    await ready();
    const [g] = codeGos(r);
    stepTo(fx, 0.9);
    r.sync();
    expect(Array.from(sampled(g!, (await draw(scene, g!))!))).toEqual(Array.from(expectedCell(fx, ring, 3)));
    stepTo(fx, 1.05);
    r.sync();
    expect(g!.visible).toBe(false);
    expect(await draw(scene, g!)).toBeNull();
    r.destroy();
  });

  it("a disabled layer hides", async () => {
    const { fx, r, scene, ready } = await setup((doc) => {
      doc.layers[0]!.enabled = false;
    });
    await ready();
    stepTo(fx, 0.2);
    r.sync();
    const [a, b] = codeGos(r);
    expect([a!.visible, b!.visible]).toEqual([false, true]);
    expect(await draw(scene, a!)).toBeNull();
    r.destroy();
  });

  it("the four warnings, each once", async () => {
    const { fx, r, ring, ready } = await setup((doc) => {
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
    await ready();
    // Attached after construction, like a later attachLiveCode: sync() catches it.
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
    // The live layer still plays baked; the bare layer has no GO.
    expect(codeGos(r)[0]!.visible).toBe(true);
    expect(codeGos(r).length).toBe(2);
    r.destroy();
  });

  it("a sheet that fails to decode warns and stays hidden", async () => {
    const { PhaserParticleRenderer } = await import("../../src/phaser/renderer.js");
    const scene = await makeFakeScene();
    const doc = loadBakedDoc();
    const fx = new Effect(doc, { seed: doc.seed });
    const r = new PhaserParticleRenderer(fx, {
      scene: scene as never,
      autoStep: false,
      loadTexture: async () => {
        throw new Error("bad");
      },
    });
    await r.ready;
    r.sync();
    expect(r.warnings).toEqual([
      'Code layer "ring": baked frames could not be decoded.',
      'Code layer "bolt": baked frames could not be decoded.',
    ]);
    expect(codeGos(r).map((g) => g.visible)).toEqual([false, false]);
    r.destroy();
  });
});
