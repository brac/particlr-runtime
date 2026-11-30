import { parseHex, packRgba, resolveInk, type Ink } from "./color.js";

/** Standard mulberry32, copied from core/prng.ts (code must not import core). Floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixed per-(seed, i, salt) generator, identical on every call. */
function rngFor(seed: number, i: number, salt = 0): () => number {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return mulberry32((h ^ (h >>> 16)) >>> 0);
}

export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;

export const ease = {
  inQuad: (u: number): number => u * u,
  outQuad: (u: number): number => 1 - (1 - u) * (1 - u),
  inOutQuad: (u: number): number => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)),
  inCubic: (u: number): number => u * u * u,
  outCubic: (u: number): number => 1 - (1 - u) ** 3,
  inOutCubic: (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - 4 * (1 - u) ** 3),
  outBack: (u: number): number => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
};

/** Blend two inks per channel (alpha included) into a packed colour; 0 when either is invalid. */
export function mix(c1: Ink, c2: Ink, u: number, palette: readonly string[]): number {
  const pal = palette.map(parseHex);
  const a = resolveInk(c1, pal);
  const b = resolveInk(c2, pal);
  if (a === null || b === null || !Number.isFinite(u)) return 0;
  const ch = (s: number): number => Math.round(lerp((a >>> s) & 255, (b >>> s) & 255, u));
  return packRgba(ch(0), ch(8), ch(16), ch(24));
}

/** Resample a ramp to n entries keeping both ends (pixelfx semantics). */
export function fit(ramp: readonly string[], n: number): string[] {
  if (ramp.length === n) return ramp.slice();
  if (ramp.length === 0 || n <= 0) return [];
  return Array.from({ length: n }, (_, i) => ramp[Math.round((i * (ramp.length - 1)) / Math.max(1, n - 1))]!);
}

/**
 * Seeded value noise in [0, 1]. A 3D integer lattice (x, y, t) is hashed to
 * values; sampling smoothstep-interpolates the 8 surrounding corners.
 */
export function noise(x: number, y: number, t: number, seed: number): number {
  if (!Number.isFinite(x + y + t)) return 0;
  const x0 = Math.floor(x), y0 = Math.floor(y), t0 = Math.floor(t);
  const s = (v: number): number => v * v * (3 - 2 * v);
  const fx = s(x - x0), fy = s(y - y0), ft = s(t - t0);
  const h = (a: number, b: number, c: number): number => {
    let k = (seed ^ Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1)) >>> 0;
    k = Math.imul(k ^ (k >>> 15), 0x85ebca6b);
    k = Math.imul(k ^ (k >>> 13), 0xc2b2ae35);
    return ((k ^ (k >>> 16)) >>> 0) / 4294967295;
  };
  const f = (c: number): number =>
    lerp(
      lerp(h(x0, y0, c), h(x0 + 1, y0, c), fx),
      lerp(h(x0, y0 + 1, c), h(x0 + 1, y0 + 1, c), fx),
      fy,
    );
  return lerp(f(t0), f(t0 + 1), ft);
}

type Life = number | ((r: () => number) => number);
type ParticleFn = (age: number, life: number, r: () => number, i: number) => void;

/**
 * Particles repeating every `period` (normalized t). Particle i is born at its own
 * phase and lives `life`; fn runs for each live copy with an rng identical every period.
 */
export function cycle(t: number, period: number, count: number, seed: number, life: Life, fn: ParticleFn): void {
  if (!(period > 0) || !Number.isFinite(t)) return;
  for (let i = 0; i < count; i++) {
    const g = rngFor(seed, i, 911);
    const born = g() * period;
    const L = typeof life === "function" ? life(g) : life;
    let age = (((t - born) % period) + period) % period;
    for (; age < L; age += period) fn(age, L, rngFor(seed, i), i);
  }
}

/** Particles born at `rate` per unit t between t0 and t1; fn for each alive at t. */
export function stream(t: number, t0: number, t1: number, rate: number, seed: number, life: Life, fn: ParticleFn): void {
  if (!(rate > 0) || !Number.isFinite(t)) return;
  const n = Math.floor((Math.min(t, t1) - t0) * rate);
  for (let i = 0; i <= n; i++) {
    const born = t0 + i / rate;
    const g = rngFor(seed, i, 911);
    const L = typeof life === "function" ? life(g) : life;
    const age = t - born;
    if (age >= 0 && age < L) fn(age, L, rngFor(seed, i), i);
  }
}
