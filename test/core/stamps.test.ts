import { describe, it, expect } from "vitest";
import {
  LayerSim,
  deriveLayerSeed,
  makeRenderBuffers,
  computeRenderState,
  makeTrailGeometry,
  makeTrailGeometryFor,
  computeTrailGeometry,
  computeConnectGeometry,
  type TrailConfig,
} from "../../src/index.js";
import { makeLayer } from "../format/_helpers.js";

// Stamped trails (trail.style "stamps", PIXEL_TRAILS D2): one full-texture quad
// per stored trail point, at the particle's current size and head rotation,
// emitted oldest to newest, coloured by the trail gradient at that point.

const seed = deriveLayerSeed(1337, 0);
const constWidth = (v: number): TrailConfig["width"] => ({ mode: "constant", value: v });
const WHITE_FADE: TrailConfig["color"] = { keys: [{ t: 0, r: 1, g: 1, b: 1, a: 1 }, { t: 1, r: 1, g: 1, b: 1, a: 0 }] };
const ORANGE: TrailConfig["color"] = { keys: [{ t: 0, r: 1, g: 0.5, b: 0.25, a: 1 }, { t: 1, r: 0.5, g: 0.25, b: 0.75, a: 0.5 }] };

const stampTrail = (over: Partial<TrailConfig> = {}): TrailConfig =>
  ({
    mode: "perParticle",
    style: "stamps",
    maxPoints: 4,
    minVertexDistance: 1,
    width: constWidth(99), // ignored for stamps
    color: null,
    ...over,
  }) as TrailConfig;

/** One live particle whose ring holds `xs` (oldest first) at y = 0, with a known
 * render size and colour. Returns the geometry built by computeTrailGeometry. */
function stampScene(
  xs: number[],
  trail: TrailConfig,
  opts: { size?: number; rot?: number; velAngle?: number; render?: boolean } = {},
) {
  const ls = new LayerSim(makeLayer({ trail }), seed);
  ls.spawn();
  if (opts.render) (ls.layer as { render: unknown }).render = { align: "velocity", stretch: null };
  const store = ls.pool.trail!;
  for (let k = 0; k < xs.length; k++) {
    store.pts[k * 2] = xs[k]!;
    store.pts[k * 2 + 1] = 0;
  }
  store.head[0] = xs.length - 1;
  store.len[0] = xs.length;
  ls.pool.rotation[0] = opts.rot ?? 0;
  const buf = makeRenderBuffers(ls.pool.capacity);
  computeRenderState(ls, buf);
  buf.size[0] = opts.size ?? 10;
  buf.r[0] = 0.5;
  buf.g[0] = 1;
  buf.b[0] = 0.25;
  buf.a[0] = 0.8;
  buf.velAngle[0] = opts.velAngle ?? 0;
  const out = makeTrailGeometryFor(trail, ls.pool.capacity);
  computeTrailGeometry(ls, buf, out);
  return { ls, buf, out };
}

const corner = (out: { positions: Float32Array }, v: number): [number, number] => [
  out.positions[v * 2]!,
  out.positions[v * 2 + 1]!,
];

describe("stamped trails (v13 trail.style stamps, D2)", () => {
  it("n points give 4n vertices and 6n indices; the 1-point head stamp is kept", () => {
    for (const n of [1, 2, 3, 4]) {
      const xs = Array.from({ length: n }, (_, k) => k * 10);
      const { out } = stampScene(xs, stampTrail());
      expect(out.vertexCount).toBe(4 * n);
      expect(out.indexCount).toBe(6 * n);
      for (let s = 0; s < n; s++) {
        const a = s * 4;
        expect(Array.from(out.indices.subarray(s * 6, s * 6 + 6))).toEqual([a, a + 1, a + 2, a + 2, a + 1, a + 3]);
      }
    }
  });

  it("makeTrailGeometryFor sizes stamps at 4 verts and 6 indices per point; ribbon and connect as before", () => {
    const st = makeTrailGeometryFor(stampTrail(), 10);
    expect(st.positions.length).toBe(10 * 4 * 4 * 2);
    expect(st.colors.length).toBe(10 * 4 * 4 * 4);
    expect(st.indices.length).toBe(10 * 4 * 6);
    const rib = makeTrailGeometryFor(stampTrail({ style: "ribbon" } as Partial<TrailConfig>), 10);
    const ref = makeTrailGeometry(10, 4);
    expect(rib.positions.length).toBe(ref.positions.length);
    expect(rib.indices.length).toBe(ref.indices.length);
    const con = makeTrailGeometryFor(stampTrail({ mode: "connect" }), 10);
    expect(con.positions.length).toBe(makeTrailGeometry(1, 10).positions.length);
    expect(con.indices.length).toBe(makeTrailGeometry(1, 10).indices.length);
  });

  it("unrotated stamp: corners are the point plus or minus size/2, uvs map the full texture; width ignored", () => {
    const { out } = stampScene([40], stampTrail(), { size: 10 });
    expect(corner(out, 0)).toEqual([35, -5]);
    expect(corner(out, 1)).toEqual([35, 5]);
    expect(corner(out, 2)).toEqual([45, -5]);
    expect(corner(out, 3)).toEqual([45, 5]);
    expect(Array.from(out.uvs.subarray(0, 8))).toEqual([0, 0, 0, 1, 1, 0, 1, 1]);
  });

  it("rotated stamp takes the head sprite's rotation (pool rotation when render is null)", () => {
    const { out } = stampScene([0], stampTrail(), { size: 10, rot: 90 });
    // local (-5,-5) rotated +90 deg (y-down, clockwise on screen) lands at (5,-5).
    const close = (v: number, e: [number, number]) => {
      const [x, y] = corner(out, v);
      expect(x).toBeCloseTo(e[0], 5);
      expect(y).toBeCloseTo(e[1], 5);
    };
    close(0, [5, -5]);
    close(1, [-5, -5]);
    close(2, [5, 5]);
    close(3, [-5, 5]);
  });

  it("with a render module the stamp follows velAngle, not pool rotation", () => {
    const { out } = stampScene([0], stampTrail(), { size: 10, rot: 0, velAngle: 90, render: true });
    const [x, y] = corner(out, 0);
    expect(x).toBeCloseTo(5, 5);
    expect(y).toBeCloseTo(-5, 5);
  });

  it("stamps are emitted oldest to newest (newest paints last)", () => {
    const { out } = stampScene([10, 20, 30], stampTrail(), { size: 2 });
    const centreX = (s: number) => (out.positions[s * 8]! + out.positions[s * 8 + 6]!) / 2;
    expect([centreX(0), centreX(1), centreX(2)]).toEqual([10, 20, 30]);
  });

  it("replace colour samples the gradient at the point's trail fraction, alpha times particle alpha", () => {
    const { out, buf } = stampScene([10, 20, 30], stampTrail({ color: ORANGE }));
    const c = out.colors;
    // stamp 0 = oldest (t = 1), stamp 2 = newest (t = 0); all 4 corners share it.
    for (let v = 0; v < 4; v++) {
      expect(c[v * 4]).toBe(0.5);
      expect(c[v * 4 + 1]).toBe(0.25);
      expect(c[v * 4 + 2]).toBe(0.75);
      expect(c[v * 4 + 3]).toBe(Math.fround(0.5 * buf.a[0]!));
    }
    const n = 8 * 4;
    expect([c[n], c[n + 1], c[n + 2], c[n + 3]]).toEqual([1, 0.5, 0.25, buf.a[0]]);
    expect(c[4 * 4]).toBeCloseTo(0.75, 6); // the middle stamp sits at t = 0.5
  });

  it("multiply colour scales the gradient rgb by the particle's tinted rgb", () => {
    const { out, buf } = stampScene(
      [10, 20, 30],
      stampTrail({ color: WHITE_FADE, colorMode: "multiply" } as Partial<TrailConfig>),
    );
    const c = out.colors;
    for (let v = 0; v < 12; v++) {
      expect(c[v * 4]).toBe(buf.r[0]);
      expect(c[v * 4 + 1]).toBe(buf.g[0]);
      expect(c[v * 4 + 2]).toBe(buf.b[0]);
    }
    expect(c[3]).toBe(0); // oldest stamp is transparent
    expect(c[8 * 4 + 3]).toBe(buf.a[0]); // newest at full particle alpha
  });

  it("null colour: every stamp takes the particle's current RGBA", () => {
    const { out, buf } = stampScene([10, 20], stampTrail());
    for (let v = 0; v < 8; v++) {
      expect(Array.from(out.colors.subarray(v * 4, v * 4 + 4))).toEqual([buf.r[0], buf.g[0], buf.b[0], buf.a[0]]);
    }
  });

  it("connect mode with style stamps still draws the ribbon", () => {
    const trail = stampTrail({ mode: "connect" });
    const ls = new LayerSim(makeLayer({ trail }), seed);
    for (let i = 0; i < 3; i++) {
      ls.spawn();
      ls.pool.x[i] = i * 10;
      ls.pool.y[i] = 0;
    }
    const buf = makeRenderBuffers(ls.pool.capacity);
    computeRenderState(ls, buf);
    const out = makeTrailGeometryFor(trail, ls.pool.capacity);
    computeConnectGeometry(ls, buf, out);
    expect(out.vertexCount).toBe(6); // 2 per point: a ribbon, not 12 stamp corners
    expect(out.indexCount).toBe(12);
  });
});
