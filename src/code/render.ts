import { clearFrame, type CodeFrame } from "./frame.js";
import { Painter } from "./painter.js";
import { composite } from "./composite.js";
import { mulberry32 } from "./helpers.js";

/** Structured-clone safe context data. */
export interface CodeCtxData {
  seconds: number;
  duration: number;
  seed: number;
  params: Readonly<Record<string, number>>;
  palette: readonly string[];
  width: number;
  height: number;
  looping: boolean;
}

export interface CodeCtx extends CodeCtxData {
  rand: () => number;
}

export type DrawFn = (p: Painter, t: number, ctx: CodeCtx) => void;

/** Context with a fresh mulberry32(seed) stream. */
export function makeCtx(d: CodeCtxData): CodeCtx {
  return { ...d, rand: mulberry32(d.seed) };
}

/** Clear, draw, composite. Deterministic for equal (draw, t, data). */
export function renderCodeFrame(
  draw: DrawFn,
  frame: CodeFrame,
  t: number,
  data: CodeCtxData,
  out: Uint8ClampedArray,
): Uint8ClampedArray {
  clearFrame(frame);
  draw(new Painter(frame, data.palette), t, makeCtx(data));
  return composite(frame, out);
}
