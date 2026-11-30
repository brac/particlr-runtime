import type { CodeFrame } from "./frame.js";

/** Composite colour + additive light planes to straight (non-premultiplied) RGBA. */
export function composite(f: CodeFrame, out: Uint8ClampedArray): Uint8ClampedArray {
  const n = f.w * f.h;
  for (let i = 0; i < n; i++) {
    const c = f.color[i]!;
    const l = f.light[i]!;
    const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255, ca = c >>> 24;
    const lr = l & 255, lg = (l >>> 8) & 255, lb = (l >>> 16) & 255;
    const o = i * 4;
    if (!(lr | lg | lb)) {
      out[o] = cr;
      out[o + 1] = cg;
      out[o + 2] = cb;
      out[o + 3] = ca;
    } else if (ca === 255) {
      out[o] = Math.min(255, cr + lr);
      out[o + 1] = Math.min(255, cg + lg);
      out[o + 2] = Math.min(255, cb + lb);
      out[o + 3] = 255;
    } else {
      const k = ca / 255;
      const na = Math.min(1, Math.max(k, Math.max(lr, lg, lb) / 255));
      out[o] = Math.min(255, (cr * k + lr) / na);
      out[o + 1] = Math.min(255, (cg * k + lg) / na);
      out[o + 2] = Math.min(255, (cb * k + lb) / na);
      out[o + 3] = na * 255;
    }
  }
  return out;
}
