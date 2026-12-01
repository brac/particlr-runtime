import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  parseParticle,
  validateParticle,
  migrateToCurrent,
  Effect,
  CURRENT_SCHEMA_VERSION,
  CODE_LAYER_LIMITS,
  DEFAULT_PALETTE,
  resolvePalette,
  isCodeLayer,
  isEmitterLayer,
  type ParticleDoc,
  type CodeLayer,
} from "../../src/index.js";
import { stateHash } from "../core/_statehash.js";
import { makeDoc, makeLayer, clone } from "./_helpers.js";

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const readFixture = (name: string) => JSON.parse(readFileSync(resolve(fixtures, name), "utf8"));

const codeLayer = (over: Partial<CodeLayer> = {}): CodeLayer => ({
  id: "c1",
  name: "code",
  kind: "code",
  enabled: true,
  blend: "normal",
  offset: { x: 0, y: 0 },
  source: "function draw(p, t, ctx) {}",
  width: CODE_LAYER_LIMITS.defaultSize,
  height: CODE_LAYER_LIMITS.defaultSize,
  scale: CODE_LAYER_LIMITS.defaultScale,
  ...over,
});

const codeDoc = (over: Partial<CodeLayer> = {}, docOver: Partial<ParticleDoc> = {}): ParticleDoc =>
  makeDoc({ layers: [codeLayer(over)], ...docOver });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toV13(v14: any): any {
  const d = clone(v14);
  d.schemaVersion = 13;
  for (const l of d.layers) delete l.kind;
  return d;
}

describe("v13 -> v14 migration (layer kind)", () => {
  it("CURRENT_SCHEMA_VERSION is 15", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(15);
  });

  it("migrates v13 to v14 filling kind emitter on every layer, nothing else changed", () => {
    // The fixture is current (v15); the chain runs on through the inert 14 to 15 step.
    const v14 = readFixture("explosion.prt");
    const v13 = toV13(v14);
    const m = migrateToCurrent(clone(v13));
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const expected = clone(v13);
    expected.schemaVersion = CURRENT_SCHEMA_VERSION;
    for (const l of expected.layers) l.kind = "emitter";
    expect(m.doc).toEqual(expected);
    expect(m.doc).toEqual(v14);
  });

  it("migration is inert: 120 steps of 1/60 with seed 1 give identical particle columns", () => {
    const v14 = readFixture("explosion.prt") as ParticleDoc;
    const m = migrateToCurrent(toV13(v14));
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const run = (doc: ParticleDoc) => {
      const fx = new Effect(doc, { seed: 1 });
      for (let i = 0; i < 120; i++) fx.step(1 / 60);
      return fx.layers.map((ls) => {
        const cols: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(ls.pool as unknown as Record<string, unknown>)) {
          if (ArrayBuffer.isView(v)) cols[k] = Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
        }
        return cols;
      });
    };
    const a = run(m.doc as ParticleDoc);
    const b = run(v14);
    expect(Object.keys(a[0]!).length).toBeGreaterThan(0);
    expect(a).toEqual(b);
    expect(stateHash(new Effect(m.doc as ParticleDoc, { seed: 1 }))).toBe(stateHash(new Effect(v14, { seed: 1 })));
  });

  it("refuses a v16 document (E11)", () => {
    const d = clone(codeDoc()) as any;
    d.schemaVersion = 16;
    expect(migrateToCurrent(d).ok).toBe(false);
  });
});

describe("code layer validation (schemaVersion 14)", () => {
  it("exports the limits and the default palette", () => {
    expect(CODE_LAYER_LIMITS).toEqual({
      maxSourceLength: 65536,
      minSize: 1,
      maxSize: 256,
      defaultSize: 64,
      minScale: 1,
      maxScale: 16,
      defaultScale: 4,
      minPalette: 2,
      maxPalette: 32,
    });
    expect([...DEFAULT_PALETTE]).toEqual([
      "#140c1c", "#442434", "#854c30", "#d04648", "#d27d2c", "#dad45e", "#deeed6", "#ffffff",
    ]);
  });

  it("type guards discriminate on kind", () => {
    expect(isCodeLayer(codeLayer())).toBe(true);
    expect(isEmitterLayer(codeLayer())).toBe(false);
    expect(isEmitterLayer(makeLayer())).toBe(true);
    expect(isCodeLayer(makeLayer())).toBe(false);
  });

  it("accepts a minimal code layer (all defaults)", () => {
    expect(validateParticle(codeDoc()).ok).toBe(true);
    expect(parseParticle(JSON.stringify(codeDoc())).ok).toBe(true);
  });

  it("accepts a code layer with offset, width, height, scale absent and fills defaults 0,0 / 64 / 64 / 4", () => {
    const d = clone(codeDoc()) as any;
    for (const k of ["offset", "width", "height", "scale"]) delete d.layers[0][k];
    const p = parseParticle(JSON.stringify(d));
    expect(p.ok).toBe(true);
    const l = p.doc!.layers[0] as CodeLayer;
    expect(l.offset).toEqual({ x: 0, y: 0 });
    expect([l.width, l.height, l.scale]).toEqual([64, 64, 4]);
    // A present bad value is still an error.
    d.layers[0].width = 0;
    expect(parseParticle(JSON.stringify(d)).ok).toBe(false);
  });

  it("a layer with an absent kind parses as an emitter", () => {
    const d = clone(makeDoc()) as any;
    delete d.layers[0].kind;
    const p = parseParticle(JSON.stringify(d));
    expect(p.ok).toBe(true);
    expect(isEmitterLayer(p.doc!.layers[0]!)).toBe(true);
    expect(isCodeLayer(p.doc!.layers[0]!)).toBe(false);
  });

  it("the JSON schema requires kind on a code layer only, and not the defaulted geometry fields", async () => {
    const schema = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../src/format/particle.schema.json"), "utf8"));
    expect(schema.definitions.EmitterLayer.required).not.toContain("kind");
    expect(schema.definitions.CodeLayer.required).toContain("kind");
    for (const k of ["offset", "width", "height", "scale"]) expect(schema.definitions.CodeLayer.required).not.toContain(k);
  });

  it("rejects emitter fields on a code layer, naming the field", () => {
    const d = clone(codeDoc()) as any;
    d.layers[0].emission = clone(makeLayer().emission);
    const r = validateParticle(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === "layers[0].emission")).toBe(true);
  });

  it("does not fill emitter nulls into a code layer on parse", () => {
    const p = parseParticle(JSON.stringify(codeDoc()));
    expect(p.ok).toBe(true);
    expect(Object.keys(p.doc!.layers[0]!)).not.toContain("trail");
  });

  for (const w of [0, 257, 1.5]) {
    it(`rejects width ${w}`, () => {
      const r = validateParticle(codeDoc({ width: w }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => e.path === "layers[0].width")).toBe(true);
    });
  }

  for (const s of [0, 17]) {
    it(`rejects scale ${s}`, () => {
      const r = validateParticle(codeDoc({ scale: s }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => e.path === "layers[0].scale")).toBe(true);
    });
  }

  it("accepts the size and scale bounds, and source at exactly the limit", () => {
    expect(validateParticle(codeDoc({ width: 1, height: 256, scale: 16 })).ok).toBe(true);
    expect(validateParticle(codeDoc({ source: "x".repeat(65536) })).ok).toBe(true);
  });

  it("rejects source longer than 65536", () => {
    const r = validateParticle(codeDoc({ source: "x".repeat(65537) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === "layers[0].source")).toBe(true);
  });

  it('rejects palette of 1, of 33, and "red"', () => {
    const bad = (palette: unknown) => validateParticle(codeDoc({}, { palette } as Partial<ParticleDoc>));
    expect(bad(["#000000"]).ok).toBe(false);
    expect(bad(Array.from({ length: 33 }, () => "#000000")).ok).toBe(false);
    expect(bad("red").ok).toBe(false);
    expect(bad(["#000000", "red"]).ok).toBe(false);
    expect(bad(["#000000", "#ffffff"]).ok).toBe(true);
    expect(bad(Array.from({ length: 32 }, () => "#abcdef")).ok).toBe(true);
  });

  it("counts code layers in the 8 layer cap", () => {
    const eight = Array.from({ length: 8 }, (_, i) => codeLayer({ id: `c${i}` }));
    expect(validateParticle(makeDoc({ layers: eight })).ok).toBe(true);
    const nine = [...eight, makeLayer({ id: "e1" })];
    const r = validateParticle(makeDoc({ layers: nine }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === "layers")).toBe(true);
  });

  it('rejects unknown kind "sprite"', () => {
    const d = clone(codeDoc()) as any;
    d.layers[0].kind = "sprite";
    const r = validateParticle(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === "layers[0].kind")).toBe(true);
  });

  it("rejects a sub-emitter that targets a code layer", () => {
    const e = makeLayer({
      id: "e1",
      subEmitters: [
        { trigger: "death", layerId: "c1", count: 1, probability: 1, inheritVelocity: 0, inheritColor: false, inheritSize: false, inheritRotation: false },
      ],
    });
    const r = validateParticle(makeDoc({ layers: [e, codeLayer()] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((x) => x.path === "layers[0].subEmitters[0].layerId")).toBe(true);
  });

  it("resolvePalette returns the doc palette, else the default", () => {
    expect(resolvePalette(makeDoc())).toBe(DEFAULT_PALETTE);
    expect([...resolvePalette(makeDoc({ palette: ["#000000", "#ffffff"] }))]).toEqual(["#000000", "#ffffff"]);
  });
});
