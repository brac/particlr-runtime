import { describe, it, expect } from "vitest";
import {
  parseParticle,
  serializeParticle,
  validateParticle,
  migrateToCurrent,
  Effect,
  CURRENT_SCHEMA_VERSION,
  TRAIL_COLOR_MODES,
  TRAIL_STYLES,
  makeRenderBuffers,
  computeRenderState,
  makeTrailGeometry,
  computeTrailGeometry,
  type ParticleDoc,
  type TrailConfig,
} from "../../src/index.js";
import { stateHash } from "../core/_statehash.js";
import { makeDoc, makeLayer, clone } from "./_helpers.js";

// PIXEL_TRAILS (schemaVersion 13, plan D1/D2/D4): `trail.colorMode` and
// `trail.style`. The v12 -> v13 migration fills `colorMode: "replace"` and
// `style: "ribbon"` into every non-null trail; both defaults are the pre-v13
// behaviour, so a migrated doc simulates and renders bit-identically.

const trail = (over: Partial<TrailConfig> = {}): TrailConfig => ({
  mode: "perParticle",
  style: "ribbon",
  maxPoints: 6,
  minVertexDistance: 1,
  width: { mode: "constant", value: 3 },
  color: { keys: [{ t: 0, r: 1, g: 0.5, b: 0.25, a: 1 }, { t: 1, r: 0.5, g: 0.25, b: 0.75, a: 0.5 }] },
  colorMode: "replace",
  ...over,
});

const trailDoc = (over: Partial<TrailConfig> = {}): ParticleDoc =>
  makeDoc({ layers: [makeLayer({ trail: trail(over) }), makeLayer({ id: "plain", trail: null })] });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toV12(v13: ParticleDoc): any {
  const d = clone(v13) as any;
  d.schemaVersion = 12;
  for (const l of d.layers)
    if (l.trail && typeof l.trail === "object") {
      delete l.trail.colorMode;
      delete l.trail.style;
    }
  return d;
}

function run(doc: ParticleDoc): { hash: string; colors: number[]; positions: number[] } {
  const fx = new Effect(doc, { seed: 1337 });
  for (let i = 0; i < 40; i++) fx.step(1 / 60);
  const ls = fx.layers[0]!;
  const buf = makeRenderBuffers(ls.pool.capacity);
  computeRenderState(ls, buf);
  const out = makeTrailGeometry(ls.pool.capacity, 6);
  computeTrailGeometry(ls, buf, out);
  return {
    hash: stateHash(fx),
    colors: Array.from(out.colors.subarray(0, out.vertexCount * 4)),
    positions: Array.from(out.positions.subarray(0, out.vertexCount * 2)),
  };
}

describe("v12 -> v13 migration (trail colorMode + style)", () => {
  it("CURRENT_SCHEMA_VERSION is 13", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(13);
  });

  it("fills colorMode:replace and style:ribbon into a non-null trail; leaves null trails alone", () => {
    const m = migrateToCurrent(toV12(trailDoc()));
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const doc = m.doc as ParticleDoc;
    expect(doc.schemaVersion).toBe(13);
    expect(doc.layers[0]!.trail!.colorMode).toBe("replace");
    expect(doc.layers[0]!.trail!.style).toBe("ribbon");
    expect(doc.layers[1]!.trail).toBeNull();
    expect(parseParticle(doc).ok).toBe(true);
  });

  it("spread-first never clobbers a forward-written value", () => {
    const v12 = toV12(trailDoc());
    v12.layers[0].trail.colorMode = "multiply";
    v12.layers[0].trail.style = "stamps";
    const m = migrateToCurrent(v12);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect((m.doc as ParticleDoc).layers[0]!.trail!.colorMode).toBe("multiply");
    expect((m.doc as ParticleDoc).layers[0]!.trail!.style).toBe("stamps");
  });

  it("migration is bit-inert: stateHash AND trail geometry of a migrated v12 doc == the hand-built v13 doc", () => {
    const v13 = trailDoc();
    const m = migrateToCurrent(toV12(v13));
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const a = run(m.doc as ParticleDoc);
    const b = run(v13);
    expect(a.colors.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });

  it("refuses a v14 document (E11)", () => {
    const d = clone(trailDoc()) as any;
    d.schemaVersion = 14;
    expect(migrateToCurrent(d).ok).toBe(false);
    expect(parseParticle(JSON.stringify(d)).ok).toBe(false);
  });
});

describe("validator — trail colorMode / style (schemaVersion 13)", () => {
  it("exports exactly the allowed values", () => {
    expect([...TRAIL_COLOR_MODES]).toEqual(["replace", "multiply"]);
    expect([...TRAIL_STYLES]).toEqual(["ribbon", "stamps"]);
  });

  it("accepts every combination (perParticle)", () => {
    for (const colorMode of TRAIL_COLOR_MODES)
      for (const style of TRAIL_STYLES) expect(validateParticle(trailDoc({ colorMode, style })).ok).toBe(true);
  });

  it("a trail missing both fields still validates", () => {
    const d = clone(trailDoc()) as any;
    delete d.layers[0].trail.colorMode;
    delete d.layers[0].trail.style;
    const r = validateParticle(d);
    expect(r.ok).toBe(true);
  });

  it("rejects an unknown colorMode (E46)", () => {
    const d = clone(trailDoc()) as any;
    d.layers[0].trail.colorMode = "screen";
    const r = validateParticle(d);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const e = r.errors.find((x) => x.path === "layers[0].trail.colorMode");
      expect(e?.code).toBe("bad-trail-color-mode");
      expect(e?.message).toContain("E46");
    }
  });

  it("rejects an unknown style (E47)", () => {
    const d = clone(trailDoc()) as any;
    d.layers[0].trail.style = "dots";
    const r = validateParticle(d);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const e = r.errors.find((x) => x.path === "layers[0].trail.style");
      expect(e?.code).toBe("bad-trail-style");
      expect(e?.message).toContain("E47");
    }
  });

  it("stamps + connect is a non-blocking warning (D3, E47)", () => {
    const r = validateParticle(trailDoc({ mode: "connect", style: "stamps" }));
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.code === "stamps-connect-ignored" && w.path === "layers[0].trail.style")).toBe(true);
    const ribbon = validateParticle(trailDoc({ mode: "connect", style: "ribbon" }));
    expect(ribbon.warnings.some((w) => w.code === "stamps-connect-ignored")).toBe(false);
  });
});

describe("round-trip — v13 trail keys", () => {
  it("serialize -> parse is deep-equal and byte-stable; style follows mode, colorMode follows color", () => {
    const doc = trailDoc({ colorMode: "multiply", style: "stamps" });
    const text = serializeParticle(doc);
    const back = parseParticle(text);
    expect(back.ok).toBe(true);
    expect(back.doc).toEqual(doc);
    expect(serializeParticle(back.doc!)).toBe(text);
    const i = (k: string) => text.indexOf(`"${k}"`, text.indexOf('"trail"'));
    expect(i("mode")).toBeLessThan(i("style"));
    expect(i("style")).toBeLessThan(i("maxPoints"));
    expect(i("color")).toBeLessThan(i("colorMode"));
  });
});
