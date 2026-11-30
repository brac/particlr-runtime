import { describe, expect, it } from "vitest";
import { composite, createFrame, packRgba } from "../../src/code/index";

describe("composite", () => {
  it("opaque + light adds and clamps", () => {
    const f = createFrame(1, 1);
    f.color[0] = packRgba(200, 10, 0, 255);
    f.light[0] = packRgba(100, 20, 0, 255);
    expect(Array.from(composite(f, new Uint8ClampedArray(4)))).toEqual([255, 30, 0, 255]);
  });
  it("light over transparent becomes colour with alpha = brightest light channel", () => {
    const f = createFrame(1, 1);
    f.light[0] = packRgba(200, 100, 0, 255);
    expect(Array.from(composite(f, new Uint8ClampedArray(4)))).toEqual([255, 128, 0, 200]);
  });
  it("empty is all zero", () => {
    const f = createFrame(2, 2);
    expect(Array.from(composite(f, new Uint8ClampedArray(16)))).toEqual(new Array(16).fill(0));
  });
});
