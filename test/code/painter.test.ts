import { describe, expect, it } from "vitest";
import { Painter, clearFrame, createFrame } from "../../src/code/index";

const RED = "#ff0000";
const PACKED_RED = 0xff0000ff;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function setup(n = 8, palette: string[] = ["#ff0000", "#00ff00", "#0000ff"]) {
  const f = createFrame(n, n);
  return { f, p: new Painter(f, palette) };
}
const at = (f: { w: number; color: Uint32Array }, x: number, y: number) => f.color[y * f.w + x]!;
const count = (a: Uint32Array) => a.reduce((n, v) => n + (v !== 0 ? 1 : 0), 0);

/** Render a buffer window as rows of "#" (written) and "." (empty). */
function rows(f: { w: number; color: Uint32Array }, x: number, y: number, w: number, h: number): string[] {
  const out: string[] = [];
  for (let j = y; j < y + h; j++) {
    let s = "";
    for (let i = x; i < x + w; i++) s += f.color[j * f.w + i] !== 0 ? "#" : ".";
    out.push(s);
  }
  return out;
}

describe("frame", () => {
  it("creates and clears", () => {
    const f = createFrame(4, 3);
    expect(f.color.length).toBe(12);
    expect(f.light.length).toBe(12);
    f.color[5] = 1;
    f.light[5] = 1;
    clearFrame(f);
    expect(count(f.color) + count(f.light)).toBe(0);
  });
});

describe("set / get", () => {
  it("set at (0,0) writes buffer pixel (4,4) on an 8x8 frame", () => {
    const { f, p } = setup();
    p.set(0, 0, RED);
    expect(at(f, 4, 4)).toBe(PACKED_RED);
    expect(count(f.color)).toBe(1);
    expect(p.get(0, 0)).toBe(PACKED_RED);
    expect(p.get(1, 0)).toBe(0);
    expect(p.get(100, 100)).toBe(0);
  });
  it("set outside is ignored", () => {
    const { f, p } = setup();
    p.set(-5, 0, RED);
    p.set(4, 0, RED);
    p.set(0, 4, RED);
    p.set(1e12, 1e12, RED);
    expect(count(f.color)).toBe(0);
  });
  it("palette index clamps", () => {
    const { f, p } = setup();
    p.set(-3, 0, -1);
    p.set(-2, 0, 2.7);
    p.set(-1, 0, 99);
    expect(at(f, 1, 4)).toBe(PACKED_RED);
    expect(at(f, 2, 4)).toBe(0xffff0000);
    expect(at(f, 3, 4)).toBe(0xffff0000);
  });
  it("hex alpha and invalid strings", () => {
    const { f, p } = setup();
    p.set(0, 0, "#11223380");
    expect(at(f, 4, 4)).toBe(0x80332211);
    p.set(1, 0, "nope");
    p.set(2, 0, "#12");
    expect(count(f.color)).toBe(1);
  });
  it("clear empties both planes", () => {
    const { f, p } = setup();
    p.set(0, 0, RED);
    p.light(0, 0, RED);
    p.clear();
    expect(count(f.color) + count(f.light)).toBe(0);
  });
});

describe("dither", () => {
  it("a = 0.5 writes exactly 8 of 16 cells in a 4x4 block, in Bayer order", () => {
    const { f, p } = setup();
    for (let y = -4; y < 0; y++) for (let x = -4; x < 0; x++) p.set(x, y, RED, 0.5);
    let written = 0;
    for (let by = 0; by < 4; by++)
      for (let bx = 0; bx < 4; bx++) {
        const v = BAYER[(by << 2) | bx]!;
        const on = at(f, bx, by) !== 0;
        expect(on).toBe(v < 8);
        if (on) written++;
      }
    expect(written).toBe(8);
  });
  it("exact cells on a 10x10 frame (centre offset 5), a = 0.5 and a = 0.25", () => {
    // Buffer block (4..7, 4..7) is local cells -1..2.
    const run = (a: number) => {
      const { f, p } = setup(10);
      for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) p.set(x, y, RED, a);
      expect(count(f.color)).toBe(rows(f, 4, 4, 4, 4).join("").split("#").length - 1);
      return rows(f, 4, 4, 4, 4);
    };
    expect(run(0.5)).toEqual(["#.#.", ".#.#", "#.#.", ".#.#"]);
    expect(run(0.25)).toEqual(["#.#.", "....", "#.#.", "...."]);
  });
  it("a = 0 writes nothing, a = 1 writes all", () => {
    const { f, p } = setup();
    p.rect(-4, -4, 8, 8, RED, { a: 0 });
    expect(count(f.color)).toBe(0);
    p.rect(-4, -4, 8, 8, RED);
    expect(count(f.color)).toBe(64);
  });
});

describe("shapes", () => {
  it("rect fill and outline", () => {
    const { f, p } = setup();
    p.rect(-2, -2, 4, 4, RED);
    expect(count(f.color)).toBe(16);
    clearFrame(f);
    p.rect(-2, -2, 4, 4, RED, { outline: true });
    expect(count(f.color)).toBe(12);
    expect(at(f, 3, 3)).toBe(0);
    expect(at(f, 2, 2)).toBe(PACKED_RED);
  });
  it("circle r=3 filled pixel count", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).circle(0, 0, 3, RED);
    expect(count(f.color)).toBe(29);
    expect(at(f, 8, 8)).toBe(PACKED_RED);
    expect(at(f, 11, 8)).toBe(PACKED_RED);
    expect(at(f, 12, 8)).toBe(0);
  });
  it("circle outline is exactly the edge cells for r=3", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).circle(0, 0, 3, RED, { outline: true });
    expect(count(f.color)).toBe(16);
    expect(rows(f, 5, 5, 7, 7)).toEqual([
      "...#...",
      ".##.##.",
      ".#...#.",
      "#.....#",
      ".#...#.",
      ".##.##.",
      "...#...",
    ]);
  });
  it("line horizontal and vertical are exact", () => {
    const { f, p } = setup();
    p.line(-3, 0, 2, 0, RED);
    expect(rows(f, 0, 4, 8, 1)).toEqual([".######."]);
    expect(count(f.color)).toBe(6);
    clearFrame(f);
    p.line(0, -3, 0, 2, RED);
    expect(rows(f, 4, 0, 1, 8)).toEqual([".", "#", "#", "#", "#", "#", "#", "."]);
    expect(count(f.color)).toBe(6);
  });
  it("line shallow slope is exact", () => {
    const { f, p } = setup();
    p.line(-3, 0, 3, 2, RED);
    expect(rows(f, 0, 4, 8, 3)).toEqual([".###....", "....###.", ".......#"]);
    expect(count(f.color)).toBe(7);
  });
  it("line covers the same cells forwards and reversed", () => {
    const cases: [number, number, number, number][] = [
      [-3, 0, 3, 2],
      [-3, -2, 4, 1],
      [0, 0, 5, 3],
      [-2.5, 1.3, 3.2, -2.7],
      [3, 3, 3, -3],
    ];
    for (const [x0, y0, x1, y1] of cases) {
      const a = setup(16);
      const b = setup(16);
      a.p.line(x0, y0, x1, y1, RED);
      b.p.line(x1, y1, x0, y0, RED);
      expect(Array.from(b.f.color)).toEqual(Array.from(a.f.color));
      expect(count(a.f.color)).toBeGreaterThan(0);
    }
  });
  it("line diagonal is 1 px wide and endpoint-inclusive", () => {
    const { f, p } = setup();
    p.line(-3, -3, 2, 2, RED);
    expect(count(f.color)).toBe(6);
    for (let i = 0; i < 6; i++) expect(at(f, 1 + i, 1 + i)).toBe(PACKED_RED);
  });
  it("tri", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).tri(-4, -4, 4, -4, -4, 4, RED);
    expect(at(f, 4, 4)).toBe(PACKED_RED);
    expect(at(f, 12, 4)).toBe(PACKED_RED);
    expect(at(f, 4, 12)).toBe(PACKED_RED);
    expect(at(f, 12, 12)).toBe(0);
    expect(count(f.color)).toBe(45);
  });
  it("ellipse", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).ellipse(0, 0, 4, 2, RED);
    expect(at(f, 12, 8)).toBe(PACKED_RED);
    expect(at(f, 8, 10)).toBe(PACKED_RED);
    expect(at(f, 8, 11)).toBe(0);
    expect(at(f, 13, 8)).toBe(0);
  });
  it("arc thickness 2 covers only the angle range", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).arc(0, 0, 5, 2, 0, Math.PI / 2, RED);
    expect(count(f.color)).toBeGreaterThan(0);
    for (let by = 0; by < 16; by++)
      for (let bx = 0; bx < 16; bx++) {
        if (at(f, bx, by) === 0) continue;
        const dx = bx - 8;
        const dy = by - 8;
        expect(dx).toBeGreaterThanOrEqual(0);
        expect(dy).toBeGreaterThanOrEqual(0);
        const d = Math.hypot(dx, dy);
        expect(Math.abs(d - 5)).toBeLessThanOrEqual(1);
      }
    expect(at(f, 13, 8)).toBe(PACKED_RED);
    expect(at(f, 3, 8)).toBe(0);
    expect(at(f, 8, 3)).toBe(0);
  });
});

describe("soft and light", () => {
  it("blend 0.5 over empty keeps alpha 128", () => {
    const { f, p } = setup();
    p.blend(0, 0, RED, 0.5);
    expect(at(f, 4, 4)).toBe(0x800000ff);
  });
  it("blend over an opaque pixel stays opaque", () => {
    const { f, p } = setup();
    p.set(0, 0, "#0000ff");
    p.blend(0, 0, RED, 0.5);
    const v = at(f, 4, 4);
    expect(v >>> 24).toBe(255);
    expect(v & 0xff).toBeGreaterThan(100);
    expect((v >>> 16) & 0xff).toBeGreaterThan(100);
  });
  it("disc writes the colour plane", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).disc(0, 0, 3, RED, 1);
    expect(at(f, 8, 8) >>> 24).toBe(255);
  });
  it("glow adds to light plane only", () => {
    const f = createFrame(16, 16);
    const p = new Painter(f, []);
    p.glow(0, 0, 5, "#ff8000", 1);
    expect(count(f.color)).toBe(0);
    expect(f.light[8 * 16 + 8]! & 0xff).toBe(255);
    expect((f.light[8 * 16 + 8]! >>> 8) & 0xff).toBe(128);
    // d = 2: (1 - 2/5)^2 = 0.36
    expect(f.light[8 * 16 + 10]! & 0xff).toBe(Math.round(255 * 0.36));
    expect(f.light[8 * 16 + 13]! & 0xff).toBe(0);
  });
  it("light clamps at 255", () => {
    const { f, p } = setup();
    p.light(0, 0, "#c86400", 1);
    p.light(0, 0, "#c86400", 1);
    const v = f.light[4 * 8 + 4]!;
    expect(v & 0xff).toBe(255);
    expect((v >>> 8) & 0xff).toBe(200);
    expect(count(f.color)).toBe(0);
  });
  it("glowLine and glowRing light the right cells", () => {
    const f = createFrame(16, 16);
    const p = new Painter(f, []);
    p.glowLine(-4, 0, 4, 0, 2, RED, 1);
    expect(f.light[8 * 16 + 8]! & 0xff).toBe(255);
    expect(f.light[10 * 16 + 8]! & 0xff).toBe(0);
    clearFrame(f);
    p.glowRing(0, 0, 4, 2, RED, 1);
    expect(f.light[8 * 16 + 12]! & 0xff).toBe(255);
    expect(f.light[8 * 16 + 8]! & 0xff).toBe(0);
  });
});

describe("shade", () => {
  it("calls fn once per pixel centre in the box", () => {
    const { f, p } = setup();
    const seen: string[] = [];
    p.shade(-2, -2, 2, 2, (x, y) => {
      seen.push(`${x},${y}`);
      return x === 0 && y === 0 ? RED : null;
    });
    expect(seen.length).toBe(16);
    expect(new Set(seen).size).toBe(16);
    expect(seen).toContain("-2,-2");
    expect(seen).toContain("1,1");
    expect(seen).not.toContain("2,2");
    expect(count(f.color)).toBe(1);
    expect(at(f, 4, 4)).toBe(PACKED_RED);
  });
});

describe("degenerate inputs", () => {
  it("do not throw and finish quickly", () => {
    const f = createFrame(16, 16);
    const p = new Painter(f, ["#ff0000"]);
    const t0 = performance.now();
    p.circle(0, 0, 1e9, 0);
    expect(count(f.color)).toBe(256);
    clearFrame(f);
    p.line(Number.NaN, 0, 3, 3, 0);
    p.line(0, 0, 1e12, 1e12, 0);
    p.rect(-Infinity, 0, 4, 4, 0);
    p.rect(0, 0, Infinity, Infinity, 0);
    p.glow(0, 0, -5, 0);
    p.glow(0, 0, Number.NaN, 0);
    p.ellipse(0, 0, 1e9, 1e9, 0);
    p.arc(0, 0, 1e9, 1e9, 0, 1e9, 0);
    p.tri(0, 0, 1e12, 0, 0, 1e12, 0);
    p.disc(0, 0, 1e9, 0, 1);
    p.glowLine(0, 0, 1e12, 1e12, 1e9, 0);
    p.shade(-1e9, -1e9, 1e9, 1e9, () => null);
    expect(performance.now() - t0).toBeLessThan(50);
  });
  it("NaN leaves the frame untouched", () => {
    const f = createFrame(16, 16);
    const p = new Painter(f, ["#ff0000"]);
    p.line(Number.NaN, 0, 3, 3, 0);
    p.circle(Number.NaN, 0, 3, 0);
    p.rect(0, Number.NaN, 3, 3, 0);
    p.glow(0, 0, -5, 0);
    p.set(Number.NaN, 0, 0);
    expect(count(f.color) + count(f.light)).toBe(0);
  });
  it("a huge line is clipped, not skipped", () => {
    const f = createFrame(16, 16);
    new Painter(f, []).line(-1e9, 0, 1e9, 0, RED);
    expect(count(f.color)).toBe(16);
  });
});
