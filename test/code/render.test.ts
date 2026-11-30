import { describe, expect, it } from "vitest";
import { createFrame, renderCodeFrame, type CodeCtxData, type DrawFn } from "../../src/code/index";

const data: CodeCtxData = {
  seconds: 0.5, duration: 1, seed: 9, params: { k: 1 }, palette: ["#ff0000", "#00ff00"],
  width: 8, height: 8, looping: true,
};

describe("renderCodeFrame", () => {
  it("is deterministic", () => {
    const draw: DrawFn = (p, t, ctx) => {
      for (let i = 0; i < 6; i++) p.set(Math.floor(ctx.rand() * 8) - 4, Math.floor(ctx.rand() * 8) - 4, i & 1, t);
    };
    const f = createFrame(8, 8);
    const a = renderCodeFrame(draw, f, 0.5, data, new Uint8ClampedArray(256)).slice();
    const b = renderCodeFrame(draw, f, 0.5, data, new Uint8ClampedArray(256)).slice();
    expect(Array.from(b)).toEqual(Array.from(a));
    expect(a.some((v) => v !== 0)).toBe(true);
  });
  it("ctx.rand restarts per call", () => {
    const seen: number[] = [];
    const draw: DrawFn = (_p, _t, ctx) => void seen.push(ctx.rand());
    const f = createFrame(8, 8);
    renderCodeFrame(draw, f, 0, data, new Uint8ClampedArray(256));
    renderCodeFrame(draw, f, 0, data, new Uint8ClampedArray(256));
    expect(seen[0]).toBe(seen[1]);
  });
});
