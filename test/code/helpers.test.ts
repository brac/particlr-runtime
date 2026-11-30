import { describe, expect, it } from "vitest";
import { cycle, stream, noise, fit, mulberry32, mix, ease } from "../../src/code/index";
import { mulberry32 as coreMulberry } from "../../src/core/prng";

describe("mulberry32 copy", () => {
  it("matches core", () => {
    for (const seed of [1, 42, 0xdeadbeef]) {
      const a = mulberry32(seed), b = coreMulberry(seed);
      for (let i = 0; i < 16; i++) expect(a()).toBe(b());
    }
  });
});

describe("cycle / stream", () => {
  const collect = (t: number): string[] => {
    const out: string[] = [];
    cycle(t, 1, 10, 7, 0.6, (age, _l, r, i) => out.push(`${i}:${age.toFixed(9)}:${r().toFixed(9)}`));
    return out.sort();
  };
  it("cycle seams: calls at t=0 equal calls at t=1", () => {
    const a = collect(0);
    expect(a.length).toBeGreaterThan(0);
    expect(collect(1)).toEqual(a);
  });
  it("stream emits floor((t - t0) * rate) + 1 particles inside [t0, t1]", () => {
    for (const t of [0.2, 0.5, 0.95]) {
      const seen: number[] = [];
      stream(t, 0.1, 1, 20, 3, 100, (_a, _l, _r, i) => seen.push(i));
      expect(seen.length).toBe(Math.floor((t - 0.1) * 20) + 1);
    }
  });
  it("life may be a function of the rng", () => {
    let n = 0;
    cycle(0.5, 1, 5, 1, (r) => 0.5 + r(), () => n++);
    expect(n).toBeGreaterThan(0);
  });
});

describe("noise / fit / mix / ease", () => {
  it("noise is deterministic and in range", () => {
    for (let i = 0; i < 1000; i++) {
      const x = i * 0.37, y = i * 0.11 - 20, t = i * 0.013;
      const v = noise(x, y, t, 5);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(noise(x, y, t, 5)).toBe(v);
    }
    expect(noise(0.5, 0.5, 0.5, 1)).not.toBe(noise(0.5, 0.5, 0.5, 2));
  });
  it("fit keeps both ends", () => {
    const r = ["#000000", "#555555", "#aaaaaa", "#ffffff"];
    for (const n of [2, 3, 7]) {
      const o = fit(r, n);
      expect(o.length).toBe(n);
      expect(o[0]).toBe("#000000");
      expect(o[n - 1]).toBe("#ffffff");
    }
  });
  it("mix blends and ease hits ends", () => {
    expect(mix("#000000", "#ff0000", 0.5, [])).toBe(0xff000080);
    for (const f of Object.values(ease)) {
      expect(f(0)).toBeCloseTo(0, 6);
      expect(f(1)).toBeCloseTo(1, 6);
    }
  });
});
