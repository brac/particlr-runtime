// Three.js code-layer playback (schemaVersion 15, phase 19 M4): baked frames
// only. A code layer is one instance of the adapter's own sprite pipeline (the
// instanced quad + sprite material): aFrame selects the sheet cell, uCols/uRows
// window the UVs, aSize/uAspect size the quad. A live hook warns once and plays
// baked; no baked frames adds no mesh and warns.
//
// Node has no GL, so nothing rasterises. The "pixels" asserted are the bytes the
// shader's UV window cuts out of the decoded sheet (the window computed the way
// spriteVertexGl does: col = k mod cols, row = floor(k / cols), v = 0 at the TOP
// because textures upload with flipY = false), compared with the layer's own
// code drawn at t = k / frames.
import { describe, it, expect } from "vitest";
import {
  DataTexture,
  LinearFilter,
  Mesh,
  NearestFilter,
  RGBAFormat,
  UnsignedByteType,
  type InstancedBufferGeometry,
  type RawShaderMaterial,
  type Texture,
} from "three";
import {
  Effect,
  codeLayerFrozenParamWarning,
  codeLayerLiveUnsupportedWarning,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  type CodeLayerSlot,
  type ParticleDoc,
} from "../../src/index.js";
import { ThreeParticleRenderer } from "../../src/three/renderer.js";
import { makeSpriteMaterial } from "../../src/three/materials.js";
import { decodeRgbaPng } from "../_png.js";
import { cropRgba, expectedCell, loadBakedDoc, pixelAt, regridBaked } from "../_codeBaked.js";
import { makeLayer } from "../format/_helpers.js";

function pngLoader() {
  const calls: string[] = [];
  const loadTexture = async (url: string): Promise<Texture> => {
    calls.push(url);
    const { width, height, rgba } = decodeRgbaPng(url);
    const t = new DataTexture(rgba, width, height, RGBAFormat, UnsignedByteType);
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    return t;
  };
  return { calls, loadTexture };
}

type CodeMesh = Mesh<InstancedBufferGeometry, RawShaderMaterial>;

/** The frame index the mesh draws (its single instance's aFrame). */
const frameOf = (m: CodeMesh) => m.geometry.getAttribute("aFrame").array[0]!;

/** The bytes the sprite shader samples for the mesh's current frame. */
function sampled(m: CodeMesh): Uint8ClampedArray {
  const u = m.material.uniforms;
  const tex = u.uTexture!.value as DataTexture;
  const { width: W, height: H, data } = tex.image as { width: number; height: number; data: Uint8Array };
  const cols = u.uCols!.value as number;
  const rows = u.uRows!.value as number;
  const k = frameOf(m);
  const fw = W / cols;
  const fh = H / rows;
  return cropRgba(data, W, (k % cols) * fw, Math.floor(k / cols) * fh, fw, fh);
}

function setup(mut?: (doc: ParticleDoc) => void) {
  const doc = loadBakedDoc();
  mut?.(doc);
  const fx = new Effect(doc, { seed: doc.seed });
  const loader = pngLoader();
  const r = new ThreeParticleRenderer(fx, { loadTexture: loader.loadTexture });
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

/** Code meshes carry no `particlrLayer` index (that tags emitter layers). */
const codeMeshes = (r: ThreeParticleRenderer) =>
  r.root.children.filter((c): c is CodeMesh => c instanceof Mesh && c.userData.particlrLayer === undefined);

describe("ThreeParticleRenderer: baked code layers (schema 15)", () => {
  it("hides while decoding, then plays the selected frame, wrapping when looping", async () => {
    const { fx, r, ring, loader } = setup();
    const [m] = codeMeshes(r);
    r.sync();
    expect(m!.visible).toBe(false);
    await r.ready;
    expect(loader.calls.length).toBe(2);
    for (const [t, k] of [[0, 0], [0.3, 1], [0.55, 2], [0.8, 3], [1.1, 0], [1.3, 1]] as const) {
      stepTo(fx, t);
      r.sync();
      expect(m!.visible).toBe(true);
      expect(frameOf(m!)).toBe(k);
      expect(Array.from(sampled(m!))).toEqual(Array.from(expectedCell(fx, ring, k)));
    }
    r.destroy();
  });

  it("selects cells row-major from the top-left of a multi-row sheet", async () => {
    const { fx, r, bolt } = setup((doc) => regridBaked(doc, 1, 3, 3));
    await r.ready;
    const m = codeMeshes(r)[1]!;
    expect(m.material.uniforms.uRows!.value).toBe(3);
    for (let k = 0; k < 8; k++) {
      stepTo(fx, k / 8 + 0.01);
      r.sync();
      expect(frameOf(m)).toBe(k);
      expect(Array.from(sampled(m))).toEqual(Array.from(expectedCell(fx, bolt, k)));
    }
    r.destroy();
  });

  it("the quad centre carries the expected pixel colour; placement, size, blend, tint, nearest", async () => {
    const { fx, r, bolt } = setup((doc) => {
      doc.params.push({ kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 });
      const l = doc.layers[1]!;
      if (l.kind === "code") l.opacityParam = "fade";
    });
    await r.ready;
    fx.setEmitterPosition(100, 50);
    stepTo(fx, 0.4); // 8 frames: k = 3
    r.sync();
    const [ring, m] = codeMeshes(r);
    const want = expectedCell(fx, bolt, 3);
    const centre = pixelAt(sampled(m!), 16, 8, 8);
    expect(centre).toEqual(pixelAt(want, 16, 8, 8));
    expect(centre[3]).toBeGreaterThan(0);
    expect(Array.from(sampled(m!))).toEqual(Array.from(want));
    // Size: aSize px wide, aSize * uAspect tall (16 x 16 cells at scale 4).
    const size = m!.geometry.getAttribute("aSize").array[0]!;
    expect(size).toBeCloseTo(64, 9);
    expect(size * (m!.material.uniforms.uAspect!.value as number)).toBeCloseTo(64, 9);
    expect(m!.geometry.instanceCount).toBe(1);
    // y-up: the quad sits at (ex + offset.x, -(ey + offset.y)), centred.
    expect([m!.position.x, m!.position.y]).toEqual([100, -50]);
    expect([ring!.position.x, ring!.position.y]).toEqual([100, -42]);
    expect(Array.from(m!.geometry.getAttribute("aInstPos").array.slice(0, 2))).toEqual([0, 0]);
    const ref = makeSpriteMaterial(m!.material.uniforms.uTexture!.value as Texture, "add");
    expect([m!.material.blendSrc, m!.material.blendDst]).toEqual([ref.blendSrc, ref.blendDst]);
    expect(ring!.material.blendDst).toBe(makeSpriteMaterial(ref.uniforms.uTexture!.value, "normal").blendDst);
    const color = Array.from(m!.geometry.getAttribute("aColor").array.slice(0, 4));
    expect(color[0]).toBe(1);
    expect(color[3]).toBeCloseTo(0.5, 6);
    const tex = m!.material.uniforms.uTexture!.value as Texture;
    expect([tex.minFilter, tex.magFilter, tex.generateMipmaps]).toEqual([NearestFilter, NearestFilter, false]);
    r.destroy();
  });

  it("keeps document order among emitter layers", async () => {
    const { r } = setup((doc) => {
      doc.layers.splice(1, 0, makeLayer({ id: "mid" }));
    });
    const kids = r.root.children as Mesh[];
    expect(kids.length).toBe(3);
    expect(kids.map((k) => k.userData.particlrLayer)).toEqual([undefined, 0, undefined]);
    // Transparent meshes paint by renderOrder, then depth, then Object3D.id.
    expect(kids[0]!.id).toBeLessThan(kids[1]!.id);
    expect(kids[1]!.id).toBeLessThan(kids[2]!.id);
    r.destroy();
  });

  it("a one-shot hides after its end", async () => {
    const { fx, r, ring } = setup((doc) => {
      doc.looping = false;
    });
    await r.ready;
    const [m] = codeMeshes(r);
    stepTo(fx, 0.9);
    r.sync();
    expect(m!.visible).toBe(true);
    expect(Array.from(sampled(m!))).toEqual(Array.from(expectedCell(fx, ring, 3)));
    stepTo(fx, 1.05);
    r.sync();
    expect(m!.visible).toBe(false);
    r.destroy();
  });

  it("a disabled layer hides", async () => {
    const { fx, r } = setup((doc) => {
      doc.layers[0]!.enabled = false;
    });
    await r.ready;
    stepTo(fx, 0.2);
    r.sync();
    expect(codeMeshes(r)[0]!.visible).toBe(false);
    expect(codeMeshes(r)[1]!.visible).toBe(true);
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
    // The live layer still plays baked; the bare layer has no mesh.
    expect(codeMeshes(r)[0]!.visible).toBe(true);
    expect(codeMeshes(r).length).toBe(2);
    r.destroy();
  });

  it("a sheet that fails to decode warns and stays hidden", async () => {
    const doc = loadBakedDoc();
    // Fresh data URLs: the fixture's sheets are already in the decode cache.
    for (const l of doc.layers) if (l.kind === "code") l.baked!.image = `data:image/png;base64,${l.id}AAA`;
    const fx = new Effect(doc, { seed: doc.seed });
    const r = new ThreeParticleRenderer(fx, {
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
    expect(codeMeshes(r).map((m) => m.visible)).toEqual([false, false]);
    r.destroy();
  });

  it("destroy disposes the code meshes but never the cached sheet", async () => {
    const { r } = setup();
    await r.ready;
    const [m] = codeMeshes(r);
    const tex = m!.material.uniforms.uTexture!.value as Texture;
    let disposed = 0;
    m!.geometry.addEventListener("dispose", () => disposed++);
    r.destroy();
    expect(disposed).toBe(1);
    expect(r.root.children.length).toBe(0);
    expect(tex.userData.particlrDisposed).not.toBe(true);
  });
});
