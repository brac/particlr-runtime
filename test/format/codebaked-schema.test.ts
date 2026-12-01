// Schema 15: baked frames on code layers (phase 19, M1). Migration inertness,
// every `bakeFps` / `baked` validator rule, the fingerprint vectors, the param
// scan, the warning texts, and byte-stable round-trip of a baked fixture.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  parseParticle,
  validateParticle,
  migrateToCurrent,
  serializeParticle,
  CURRENT_SCHEMA_VERSION,
  CODE_LAYER_LIMITS,
  CODE_BAKE_LIMITS,
  codeFingerprint,
  codeParamReads,
  codeLayerSkippedWarning,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  codeLayerFrozenParamWarning,
  codeLayerLiveUnsupportedWarning,
  type ParticleDoc,
  type CodeLayer,
  type CodeLayerBaked,
} from "../../src/index.js";
import { makeDoc, clone } from "./_helpers.js";

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const readText = (name: string) => readFileSync(resolve(fixtures, name), "utf8");

// 1x1 transparent PNG. The validator reads only the signature and IHDR size, so
// docWith swaps this default for a header sized to the grid (pngHeader).
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** A PNG data URL holding just the signature and an IHDR of `w x h` (RGBA, 8-bit). */
const pngHeader = (w: number, h: number): string => {
  const b = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]).copy(b);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b[24] = 8;
  b[25] = 6;
  return "data:image/png;base64," + b.toString("base64");
};

const baked = (over: Partial<CodeLayerBaked> = {}): CodeLayerBaked => ({
  image: PNG,
  frames: 8,
  cols: 8,
  rows: 1,
  fps: 8,
  fingerprint: "0123abcd",
  params: [],
  ...over,
});

const codeLayer = (over: Partial<CodeLayer> = {}): CodeLayer => ({
  id: "c1",
  name: "code",
  kind: "code",
  enabled: true,
  blend: "normal",
  offset: { x: 0, y: 0 },
  source: "function draw(p, t, ctx) {}",
  width: 16,
  height: 16,
  scale: CODE_LAYER_LIMITS.defaultScale,
  ...over,
});

const docWith = (over: Partial<CodeLayer> = {}): ParticleDoc => {
  const l = codeLayer(over);
  const b = l.baked as unknown as Record<string, unknown> | undefined;
  if (b !== null && typeof b === "object" && b.image === PNG && typeof b.cols === "number" && typeof b.rows === "number")
    b.image = pngHeader(b.cols * l.width, b.rows * l.height);
  return makeDoc({ schemaVersion: 15, layers: [l] } as Partial<ParticleDoc>);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const issues = (doc: any) => {
  const r = validateParticle(doc);
  return r.ok ? [] : r.errors;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const codesAt = (doc: any, path: string) => issues(doc).filter((e) => e.path === path).map((e) => e.code);

describe("v14 -> v15 migration (baked frames)", () => {
  it("CURRENT_SCHEMA_VERSION is 15", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(15);
  });

  it("is inert: a v14 document changes only its schemaVersion literal", () => {
    for (const name of ["code-layer.prt", "explosion.prt", "unknowns.prt"]) {
      const v14 = JSON.parse(readText(name));
      v14.schemaVersion = 14;
      const m = migrateToCurrent(clone(v14));
      expect(m.ok).toBe(true);
      if (!m.ok) return;
      const expected = clone(v14);
      expected.schemaVersion = 15;
      expect(m.doc).toEqual(expected);
    }
  });

  it("does not add bakeFps or baked to a code layer", () => {
    const v14 = JSON.parse(readText("code-layer.prt"));
    v14.schemaVersion = 14;
    const m = migrateToCurrent(v14);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    for (const l of (m.doc as ParticleDoc).layers) {
      expect("bakeFps" in l).toBe(false);
      expect("baked" in l).toBe(false);
    }
  });

  it("refuses a v16 document (E11)", () => {
    const r = parseParticle(JSON.stringify({ ...makeDoc(), schemaVersion: 16 }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]?.code).toBe("newer-version");
  });
});

describe("CODE_BAKE_LIMITS", () => {
  it("holds the spec values", () => {
    expect(CODE_BAKE_LIMITS).toEqual({ maxSheet: 2048, defaultFps: 30, minFps: 1, maxFps: 60, maxImageChars: 8_388_608, maxFrames: 3600 });
  });
});

describe("bakeFps validation", () => {
  it("accepts absent, 1, 30, 60 and a fractional value in range", () => {
    for (const f of [undefined, 1, 30, 60, 12.5]) expect(issues(docWith({ bakeFps: f }))).toEqual([]);
  });
  for (const f of [0, 0.5, 61, -1, Number.NaN, "30", null]) {
    it(`rejects bakeFps ${String(f)}`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(codesAt(docWith({ bakeFps: f as any }), "layers[0].bakeFps")).toEqual(["code-bake-fps"]);
    });
  }
});

describe("baked validation", () => {
  it("accepts a valid baked block", () => {
    expect(issues(docWith({ baked: baked() }))).toEqual([]);
  });

  it("accepts a fingerprint that does not match the source (stale is valid)", () => {
    const doc = docWith({ baked: baked({ fingerprint: "ffffffff" }) });
    expect(codeFingerprint(codeLayer().source)).not.toBe("ffffffff");
    expect(issues(doc)).toEqual([]);
  });

  it("accepts a fractional fps, fps 60, and params holding * and names", () => {
    expect(issues(docWith({ baked: baked({ fps: 7.5 }) }))).toEqual([]);
    expect(issues(docWith({ baked: baked({ fps: 60 }) }))).toEqual([]);
    expect(issues(docWith({ baked: baked({ params: ["*", "charge", "size"] }) }))).toEqual([]);
  });

  it("accepts a multi-row grid with a partly filled last row", () => {
    expect(issues(docWith({ baked: baked({ frames: 10, cols: 4, rows: 3 }) }))).toEqual([]);
  });

  it("rejects a non-object baked", () => {
    for (const b of [null, "x", 3, []]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(codesAt(docWith({ baked: b as any }), "layers[0].baked")).toEqual(["code-baked"]);
    }
  });

  const bad: [string, Partial<CodeLayerBaked> | Record<string, unknown>, string][] = [
    ["image not a string", { image: 5 }, "image"],
    ["image not a data URL", { image: "https://x/y.png" }, "image"],
    ["image a jpeg data URL", { image: "data:image/jpeg;base64,AAAA" }, "image"],
    ["frames 0", { frames: 0, cols: 1, rows: 1 }, "frames"],
    ["frames 1.5", { frames: 1.5 }, "frames"],
    ["cols 0", { cols: 0 }, "cols"],
    ["rows 2.5", { rows: 2.5 }, "rows"],
    ["fps 0", { fps: 0 }, "fps"],
    ["fps 61", { fps: 61 }, "fps"],
    ["fps Infinity", { fps: Infinity }, "fps"],
    ["fingerprint uppercase", { fingerprint: "0123ABCD" }, "fingerprint"],
    ["fingerprint 7 chars", { fingerprint: "0123abc" }, "fingerprint"],
    ["fingerprint not hex", { fingerprint: "0123abcg" }, "fingerprint"],
    ["params not an array", { params: "charge" }, "params"],
    ["params unsorted", { params: ["size", "charge"] }, "params"],
    ["params duplicated", { params: ["charge", "charge"] }, "params"],
    ["params with an empty name", { params: [""] }, "params"],
    ["params with a number", { params: [3] }, "params"],
  ];
  for (const [label, over, field] of bad) {
    it(`rejects ${label}`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(codesAt(docWith({ baked: baked(over as any) }), `layers[0].baked.${field}`)).toEqual(["code-baked"]);
    });
  }

  it("rejects a missing required field", () => {
    for (const k of ["image", "frames", "cols", "rows", "fps", "fingerprint", "params"] as const) {
      const b = baked() as unknown as Record<string, unknown>;
      delete b[k];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(codesAt(docWith({ baked: b as any }), `layers[0].baked.${k}`)).toEqual(["code-baked"]);
    }
  });

  it("rejects an image over maxImageChars and accepts one at the limit", () => {
    const img = pngHeader(8 * 16, 16);
    const at = img + "A".repeat(CODE_BAKE_LIMITS.maxImageChars - img.length);
    expect(issues(docWith({ baked: baked({ image: at }) }))).toEqual([]);
    expect(codesAt(docWith({ baked: baked({ image: at + "A" }) }), "layers[0].baked.image")).toEqual(["code-baked"]);
  });

  it("rejects a grid too small for the frames (cols * rows < frames)", () => {
    expect(codesAt(docWith({ baked: baked({ frames: 9, cols: 4, rows: 2 }) }), "layers[0].baked")).toEqual(["code-baked"]);
  });

  it("rejects an empty last row ((rows - 1) * cols >= frames)", () => {
    expect(codesAt(docWith({ baked: baked({ frames: 8, cols: 4, rows: 3 }) }), "layers[0].baked")).toEqual(["code-baked"]);
  });

  it("rejects a sheet wider or taller than maxSheet, using the layer size", () => {
    // 16-cell layer: 128 columns = 2048 px is the limit, 129 is over.
    expect(issues(docWith({ baked: baked({ frames: 128, cols: 128, rows: 1 }) }))).toEqual([]);
    expect(codesAt(docWith({ baked: baked({ frames: 129, cols: 129, rows: 1 }) }), "layers[0].baked")).toEqual(["code-baked"]);
    expect(codesAt(docWith({ baked: baked({ frames: 129, cols: 1, rows: 129 }) }), "layers[0].baked")).toEqual(["code-baked"]);
  });

  it("rejects frames over maxFrames and accepts maxFrames (1x1 cells fit the sheet)", () => {
    const M = CODE_BAKE_LIMITS.maxFrames;
    // 1x1 cells: 60 x 60 = 3600 frames and 61 x 60 = 3660 both fit a 2048 sheet,
    // so only maxFrames can reject the second.
    expect(issues(docWith({ width: 1, height: 1, baked: baked({ frames: M, cols: 60, rows: M / 60 }) }))).toEqual([]);
    expect(codesAt(docWith({ width: 1, height: 1, baked: baked({ frames: M + 60, cols: 61, rows: 60 }) }), "layers[0].baked.frames")).toEqual(["code-baked"]);
  });

  it("rejects a sheet whose PNG size is not cols * width by rows * height", () => {
    // Default grid: 8 x 1 cells of a 16 x 16 layer, so the sheet must be 128 x 16.
    expect(issues(docWith({ baked: baked({ image: pngHeader(128, 16) }) }))).toEqual([]);
    for (const [w, h] of [[127, 16], [128, 15], [129, 16], [128, 32], [1, 1], [16, 16]]) {
      expect(codesAt(docWith({ baked: baked({ image: pngHeader(w!, h!) }) }), "layers[0].baked.image")).toEqual(["code-baked"]);
    }
  });

  it("rejects an image whose bytes are not a PNG signature and IHDR", () => {
    const notPng = "data:image/png;base64," + Buffer.from("GIF89a" + " ".repeat(30), "binary").toString("base64");
    expect(codesAt(docWith({ baked: baked({ image: notPng }) }), "layers[0].baked.image")).toEqual(["code-baked"]);
    expect(codesAt(docWith({ baked: baked({ image: "data:image/png;base64,AAAA" }) }), "layers[0].baked.image")).toEqual(["code-baked"]);
    expect(codesAt(docWith({ baked: baked({ image: "data:image/png;base64,!!!!" + "A".repeat(40) }) }), "layers[0].baked.image")).toEqual(["code-baked"]);
  });

  it("uses the default size when width and height are absent", () => {
    const doc = docWith({ baked: baked({ frames: 33, cols: 33, rows: 1 }) });
    const l = doc.layers[0] as unknown as Record<string, unknown>;
    delete l.width;
    delete l.height;
    // 33 * 64 = 2112 > 2048
    expect(codesAt(doc, "layers[0].baked")).toEqual(["code-baked"]);
  });
});

describe("codeFingerprint (FNV-1a 32 over UTF-16 code units)", () => {
  it("matches the FNV-1a vectors for ASCII", () => {
    expect(codeFingerprint("")).toBe("811c9dc5");
    expect(codeFingerprint("a")).toBe("e40c292c");
    expect(codeFingerprint("foobar")).toBe("bf9cf968");
  });

  it("hashes code units, not bytes, for non-BMP text", () => {
    // Reference: the same algorithm written out over charCodeAt.
    const ref = (s: string) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
      return h.toString(16).padStart(8, "0");
    };
    const s = "draw \u{1F600} é";
    expect(codeFingerprint(s)).toBe(ref(s));
    expect(codeFingerprint("\u{1F600}")).toBe("cb31c4b8");
  });

  it("is always 8 lowercase hex characters", () => {
    for (const s of ["", "x", "function draw(p, t, ctx) {}", "\u{1F600}".repeat(50)]) {
      expect(codeFingerprint(s)).toMatch(/^[0-9a-f]{8}$/);
    }
  });
});

describe("codeParamReads", () => {
  const cases: [string, string[]][] = [
    ["function draw(p, t, ctx) {}", []],
    ["const c = ctx.params.charge;", ["charge"]],
    ["ctx.params.size + ctx.params.charge + ctx.params.size", ["charge", "size"]],
    ['ctx.params["charge"] + ctx.params[\'heat\']', ["charge", "heat"]],
    ["ctx.params?.charge", ["charge"]],
    ["ctx.params . charge", ["charge"]],
    ["const { params } = ctx;", ["*"]],
    ["const k = 'charge'; ctx.params[k]", ["*"]],
    ["use(ctx.params); ctx.params.charge", ["*", "charge"]],
    ["// tweak params later", ["*"]],
    ["const myparams = 1; const paramsX = 2;", []],
  ];
  for (const [src, want] of cases) {
    it(`${JSON.stringify(src)} -> ${JSON.stringify(want)}`, () => {
      expect(codeParamReads(src)).toEqual(want);
    });
  }
});

describe("warning texts", () => {
  it("builds the spec texts, and the skipped name aliases the no-baked text", () => {
    expect(codeLayerNoBakedWarning("glow")).toBe(
      'Code layer "glow" has no baked frames: export it from the particlr editor to play it here.',
    );
    expect(codeLayerSkippedWarning("glow")).toBe(codeLayerNoBakedWarning("glow"));
    expect(codeLayerStaleBakeWarning("glow")).toBe(
      'Code layer "glow": baked frames are out of date with its code; re-export from the editor.',
    );
    expect(codeLayerFrozenParamWarning("glow", "charge")).toBe(
      'Code layer "glow" reads param "charge", but plays baked frames, which use the param\'s default. Import its .js file (live mode) to make it react.',
    );
    expect(codeLayerLiveUnsupportedWarning("glow")).toBe(
      'Code layer "glow": live code plays on Pixi v8 only for now; playing baked frames.',
    );
  });
});

describe("round trip with baked", () => {
  it("code-layer-baked.prt parses, validates and re-serializes byte for byte", () => {
    const text = readText("code-layer-baked.prt");
    const r = parseParticle(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.warnings).toEqual([]);
    const doc = r.doc as ParticleDoc;
    expect(serializeParticle(doc)).toBe(text);
    const codes = doc.layers.filter((l): l is CodeLayer => l.kind === "code");
    expect(codes.length).toBe(2);
    for (const l of codes) {
      expect(l.baked).toBeDefined();
      expect(l.baked?.fingerprint).toBe(codeFingerprint(l.source));
      expect(l.baked?.params).toEqual(codeParamReads(l.source));
    }
    expect(codes.some((l) => (l.baked?.params.length ?? 0) > 0)).toBe(true);
  });

  it("orders bakeFps and baked after scale, and baked keys as the spec table", () => {
    // Scrambled key order on the way in: baked first, its keys reversed.
    const scrambled = {
      baked: { params: [], fingerprint: "0123abcd", fps: 8, rows: 1, cols: 8, frames: 8, image: PNG },
      bakeFps: 8,
      ...codeLayer(),
    };
    const doc = makeDoc({ schemaVersion: 15, layers: [scrambled as CodeLayer] } as Partial<ParticleDoc>);
    const out = JSON.parse(serializeParticle(doc));
    expect(Object.keys(out.layers[0])).toEqual([
      "id", "name", "kind", "enabled", "blend", "offset", "source", "width", "height", "scale", "bakeFps", "baked",
    ]);
    expect(Object.keys(out.layers[0].baked)).toEqual(["image", "frames", "cols", "rows", "fps", "fingerprint", "params"]);
  });
});
