import { parseHex, resolveInk, packRgba, type Ink } from "./color.js";
import type { CodeFrame } from "./frame.js";

export interface ShapeOpts {
  /** Alpha 0..1, applied by ordered dither. Default 1. */
  a?: number;
  /** Draw only the 1 px ring of edge cells. Default false (filled). */
  outline?: boolean;
}

/** 4x4 Bayer thresholds, indexed ((by & 3) << 2) | (bx & 3) on buffer coordinates. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

const TWO_PI = Math.PI * 2;

const fin = (...v: number[]): boolean => {
  for (const n of v) if (!Number.isFinite(n)) return false;
  return true;
};
const clamp01 = (a: number): number => (a < 0 ? 0 : a > 1 ? 1 : a);

/**
 * Pure software painter over a CodeFrame. Local coordinates put (0, 0) at the
 * buffer centre; integer cell (x, y) is buffer pixel (floor(x + w/2), floor(y + h/2)).
 */
export class Painter {
  private readonly pal: (number | null)[];
  private readonly ox: number;
  private readonly oy: number;

  constructor(
    private readonly frame: CodeFrame,
    palette: readonly string[],
  ) {
    this.pal = palette.map(parseHex);
    this.ox = Math.floor(frame.w / 2);
    this.oy = Math.floor(frame.h / 2);
  }

  // ---- pixels ----

  set(x: number, y: number, c: Ink, a = 1): void {
    if (!fin(x, y, a)) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    this.put(Math.floor(x + this.frame.w / 2), Math.floor(y + this.frame.h / 2), col, a);
  }

  get(x: number, y: number): number {
    if (!fin(x, y)) return 0;
    const bx = Math.floor(x + this.frame.w / 2);
    const by = Math.floor(y + this.frame.h / 2);
    if (bx < 0 || by < 0 || bx >= this.frame.w || by >= this.frame.h) return 0;
    return this.frame.color[by * this.frame.w + bx]!;
  }

  clear(): void {
    this.frame.color.fill(0);
    this.frame.light.fill(0);
  }

  /** Hard write with ordered-dither alpha, in buffer coordinates. */
  private put(bx: number, by: number, col: number, a: number): void {
    const f = this.frame;
    if (bx < 0 || by < 0 || bx >= f.w || by >= f.h) return;
    if (a < 1 && !(a > BAYER[((by & 3) << 2) | (bx & 3)]!)) return;
    f.color[by * f.w + bx] = col;
  }

  // ---- hard shapes ----

  line(x0: number, y0: number, x1: number, y1: number, c: Ink, a = 1): void {
    if (!fin(x0, y0, x1, y1, a)) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    this.walkLine(x0, y0, x1, y1, (bx, by) => this.put(bx, by, col, a));
  }

  /**
   * Visit the buffer pixels of a line (endpoint-inclusive), clipped to the
   * buffer. Every coordinate maps by floor(v + size/2). The walk always runs
   * from the lexicographically smaller endpoint so a line covers the same
   * cells drawn forwards or reversed.
   */
  private walkLine(x0: number, y0: number, x1: number, y1: number, visit: (bx: number, by: number) => void): void {
    if (x1 < x0 || (x1 === x0 && y1 < y0)) {
      [x0, x1] = [x1, x0];
      [y0, y1] = [y1, y0];
    }
    const { w, h } = this.frame;
    const hw = w / 2;
    const hh = h / 2;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    // Liang-Barsky against the buffer box (one cell of margin) in local space.
    let t0 = 0;
    let t1 = 1;
    const edges: [number, number][] = [
      [-dx, x0 - (-this.ox - 1)],
      [dx, w - this.ox - x0],
      [-dy, y0 - (-this.oy - 1)],
      [dy, h - this.oy - y0],
    ];
    for (const [p, q] of edges) {
      if (p === 0) {
        if (q < 0) return;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (t0 > t1) return;
    if (n < 1e-9) {
      visit(Math.floor(x0 + hw), Math.floor(y0 + hh));
      return;
    }
    const a = Math.ceil(t0 * n);
    const b = Math.floor(t1 * n);
    for (let s = a; s <= b; s++) {
      visit(Math.floor(x0 + hw + (dx * s) / n), Math.floor(y0 + hh + (dy * s) / n));
    }
  }

  /** Fill (or outline) the cells for which `inside` holds, scanning bbox ∩ buffer. */
  private cells(
    bx0: number,
    by0: number,
    bx1: number,
    by1: number,
    inside: (i: number, j: number) => boolean,
    c: Ink,
    o?: ShapeOpts,
  ): void {
    const a = o?.a ?? 1;
    if (!fin(a)) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    const { w, h } = this.frame;
    const i0 = Math.max(Math.ceil(bx0), -this.ox);
    const i1 = Math.min(Math.floor(bx1), w - 1 - this.ox);
    const j0 = Math.max(Math.ceil(by0), -this.oy);
    const j1 = Math.min(Math.floor(by1), h - 1 - this.oy);
    const outline = o?.outline === true;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (!inside(i, j)) continue;
        if (outline && inside(i - 1, j) && inside(i + 1, j) && inside(i, j - 1) && inside(i, j + 1)) continue;
        this.put(i + this.ox, j + this.oy, col, a);
      }
    }
  }

  rect(x: number, y: number, w: number, h: number, c: Ink, o?: ShapeOpts): void {
    if (!fin(x, y, w, h) || w <= 0 || h <= 0) return;
    this.cells(x, y, x + w, y + h, (i, j) => i >= x && i < x + w && j >= y && j < y + h, c, o);
  }

  circle(x: number, y: number, r: number, c: Ink, o?: ShapeOpts): void {
    if (!fin(x, y, r) || r < 0) return;
    const r2 = r * r;
    this.cells(x - r, y - r, x + r, y + r, (i, j) => (i - x) ** 2 + (j - y) ** 2 <= r2, c, o);
  }

  ellipse(x: number, y: number, rx: number, ry: number, c: Ink, o?: ShapeOpts): void {
    if (!fin(x, y, rx, ry) || rx <= 0 || ry <= 0) return;
    this.cells(x - rx, y - ry, x + rx, y + ry, (i, j) => ((i - x) / rx) ** 2 + ((j - y) / ry) ** 2 <= 1, c, o);
  }

  tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: Ink, o?: ShapeOpts): void {
    if (!fin(x0, y0, x1, y1, x2, y2)) return;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area === 0) {
      this.line(x0, y0, x2, y2, c, o?.a ?? 1);
      this.line(x0, y0, x1, y1, c, o?.a ?? 1);
      this.line(x1, y1, x2, y2, c, o?.a ?? 1);
      return;
    }
    const s = area > 0 ? 1 : -1;
    const edge = (ax: number, ay: number, bx: number, by: number, i: number, j: number): boolean =>
      s * ((bx - ax) * (j - ay) - (by - ay) * (i - ax)) >= 0;
    this.cells(
      Math.min(x0, x1, x2),
      Math.min(y0, y1, y2),
      Math.max(x0, x1, x2),
      Math.max(y0, y1, y2),
      (i, j) => edge(x0, y0, x1, y1, i, j) && edge(x1, y1, x2, y2, i, j) && edge(x2, y2, x0, y0, i, j),
      c,
      o,
    );
  }

  /** Ring of the given thickness centred on r, between angles a0 and a1 (radians, atan2 sense). */
  arc(x: number, y: number, r: number, thickness: number, a0: number, a1: number, c: Ink, a = 1): void {
    if (!fin(x, y, r, thickness, a0, a1) || r < 0 || thickness <= 0) return;
    const half = thickness / 2;
    const sweep = a1 - a0;
    if (sweep <= 0) return;
    const full = sweep >= TWO_PI;
    const out = r + half;
    this.cells(
      x - out,
      y - out,
      x + out,
      y + out,
      (i, j) => {
        const dx = i - x;
        const dy = j - y;
        if (Math.abs(Math.hypot(dx, dy) - r) > half) return false;
        if (full) return true;
        let t = (Math.atan2(dy, dx) - a0) % TWO_PI;
        if (t < 0) t += TWO_PI;
        return t <= sweep;
      },
      c,
      { a },
    );
  }

  // ---- soft ----

  /** Alpha-over into the colour plane; the result keeps its own alpha. */
  blend(x: number, y: number, c: Ink, a: number): void {
    if (!fin(x, y, a)) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    this.blendPx(Math.floor(x + this.frame.w / 2), Math.floor(y + this.frame.h / 2), col, a);
  }

  private blendPx(bx: number, by: number, col: number, a: number): void {
    const f = this.frame;
    if (bx < 0 || by < 0 || bx >= f.w || by >= f.h) return;
    const sa = (col >>> 24) / 255 * clamp01(a);
    if (sa <= 0) return;
    const idx = by * f.w + bx;
    const d = f.color[idx]!;
    const da = (d >>> 24) / 255;
    const oa = sa + da * (1 - sa);
    const mix = (s: number, t: number): number => Math.round((s * sa + t * da * (1 - sa)) / oa);
    f.color[idx] = packRgba(
      mix(col & 255, d & 255),
      mix((col >>> 8) & 255, (d >>> 8) & 255),
      mix((col >>> 16) & 255, (d >>> 16) & 255),
      Math.round(oa * 255),
    );
  }

  /** Soft-edged disc: coverage falls off across the last cell of the radius. */
  disc(x: number, y: number, r: number, c: Ink, a: number): void {
    if (!fin(x, y, r, a) || r < 0) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    const { w, h } = this.frame;
    const i0 = Math.max(Math.floor(x - r - 1), -this.ox);
    const i1 = Math.min(Math.ceil(x + r + 1), w - 1 - this.ox);
    const j0 = Math.max(Math.floor(y - r - 1), -this.oy);
    const j1 = Math.min(Math.ceil(y + r + 1), h - 1 - this.oy);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const cov = clamp01(r + 0.5 - Math.hypot(i - x, j - y));
        if (cov > 0) this.blendPx(i + this.ox, j + this.oy, col, a * cov);
      }
    }
  }

  // ---- light plane ----

  private lightPx(bx: number, by: number, col: number, f: number): void {
    const fr = this.frame;
    if (bx < 0 || by < 0 || bx >= fr.w || by >= fr.h || !(f > 0)) return;
    const k = f * ((col >>> 24) / 255);
    const idx = by * fr.w + bx;
    const e = fr.light[idx]!;
    const add = (sh: number): number => Math.min(255, ((e >>> sh) & 255) + Math.round(((col >>> sh) & 255) * k));
    fr.light[idx] = packRgba(add(0), add(8), add(16), 255);
  }

  light(x: number, y: number, c: Ink, k = 1): void {
    if (!fin(x, y, k)) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    this.lightPx(Math.floor(x + this.frame.w / 2), Math.floor(y + this.frame.h / 2), col, k);
  }

  /** Scan the cells within `reach` of the box, adding k * (1 - d/r)^2 where d(i, j) < r. */
  private glowCells(
    bx0: number,
    by0: number,
    bx1: number,
    by1: number,
    r: number,
    dist: (i: number, j: number) => number,
    c: Ink,
    k: number,
  ): void {
    if (!fin(r, k) || r <= 0) return;
    const col = resolveInk(c, this.pal);
    if (col === null) return;
    const { w, h } = this.frame;
    const i0 = Math.max(Math.floor(bx0 - r), -this.ox);
    const i1 = Math.min(Math.ceil(bx1 + r), w - 1 - this.ox);
    const j0 = Math.max(Math.floor(by0 - r), -this.oy);
    const j1 = Math.min(Math.ceil(by1 + r), h - 1 - this.oy);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = dist(i, j);
        if (d < r) this.lightPx(i + this.ox, j + this.oy, col, k * (1 - d / r) ** 2);
      }
    }
  }

  glow(x: number, y: number, r: number, c: Ink, k = 0.5): void {
    if (!fin(x, y)) return;
    this.glowCells(x, y, x, y, r, (i, j) => Math.hypot(i - x, j - y), c, k);
  }

  glowLine(x0: number, y0: number, x1: number, y1: number, r: number, c: Ink, k = 0.5): void {
    if (!fin(x0, y0, x1, y1)) return;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    this.glowCells(
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.max(x0, x1),
      Math.max(y0, y1),
      r,
      (i, j) => {
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((i - x0) * dx + (j - y0) * dy) / len2));
        return Math.hypot(i - (x0 + dx * t), j - (y0 + dy * t));
      },
      c,
      k,
    );
  }

  /** Glow around a ring of radius R, falling off over r either side. */
  glowRing(x: number, y: number, R: number, r: number, c: Ink, k = 0.5): void {
    if (!fin(x, y, R) || R < 0) return;
    this.glowCells(x - R, y - R, x + R, y + R, r, (i, j) => Math.abs(Math.hypot(i - x, j - y) - R), c, k);
  }

  // ---- shader ----

  /** Call fn once per cell in [x0, x1) x [y0, y1), in local coordinates. */
  shade(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    fn: (x: number, y: number) => Ink | null | undefined,
  ): void {
    if (!fin(x0, y0, x1, y1)) return;
    const { w, h } = this.frame;
    const i0 = Math.max(Math.ceil(x0), -this.ox);
    const i1 = Math.min(Math.ceil(x1) - 1, w - 1 - this.ox);
    const j0 = Math.max(Math.ceil(y0), -this.oy);
    const j1 = Math.min(Math.ceil(y1) - 1, h - 1 - this.oy);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = fn(i, j);
        if (c === null || c === undefined) continue;
        const col = resolveInk(c, this.pal);
        if (col !== null) this.put(i + this.ox, j + this.oy, col, 1);
      }
    }
  }
}
