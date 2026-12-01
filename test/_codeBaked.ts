// Shared by the Pixi v8 and v7 baked-playback tests (phase 19 M3). No pixi
// import, so both vitest projects can load it. The expected frame for sheet cell
// k is drawn here from the layer's own code (renderCodeFrame at t = k / frames,
// the bake rules in FORMAT_SPEC "Baked frames"), independently of the sheet the
// adapter decodes, so a wrong frame pick shows up as a byte mismatch.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseParticle, resolvePalette, type Effect, type CodeLayerSlot, type ParticleDoc } from "../src/index.js";
import { createFrame, renderCodeFrame, type DrawFn } from "../src/code/index.js";
import { decodeRgbaPng, encodeRgbaPng } from "./_png.js";

const fixturePath = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/code-layer-baked.prt");

/** A fresh parse of code-layer-baked.prt (layers: "ring" 4 frames, "bolt" 8). */
export function loadBakedDoc(): ParticleDoc {
  const r = parseParticle(readFileSync(fixturePath, "utf8"));
  if (!r.ok || r.doc === null) throw new Error(JSON.stringify(r.errors));
  return r.doc;
}

/** The RGBA a baked cell `k` must hold: the layer's code at t = k / frames, every
 * scalar param at its default, the slot's seed, the document palette. */
export function expectedCell(fx: Effect, slot: CodeLayerSlot, k: number): Uint8ClampedArray {
  const doc = fx.doc;
  const l = slot.layer;
  const t = k / l.baked!.frames;
  const draw = new Function(`${l.source}\nreturn draw;`)() as DrawFn;
  const params: Record<string, number> = {};
  for (const p of doc.params) if (p.kind === "scalar") params[p.name] = p.default;
  return renderCodeFrame(draw, createFrame(l.width, l.height), t, {
    seconds: t * doc.duration,
    duration: doc.duration,
    seed: slot.seed,
    params,
    palette: resolvePalette(doc),
    width: l.width,
    height: l.height,
    looping: doc.looping,
  }, new Uint8ClampedArray(l.width * l.height * 4));
}

/** Copy the `w x h` rectangle at (x, y) out of a `sheetWidth`-wide RGBA buffer. */
export function cropRgba(
  rgba: ArrayLike<number>,
  sheetWidth: number,
  x: number,
  y: number,
  w: number,
  h: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let i = 0; i < w * 4; i++) out[row * w * 4 + i] = rgba[((y + row) * sheetWidth + x) * 4 + i]!;
  }
  return out;
}

/** Re-pack code layer `index`'s baked sheet into a `cols x rows` grid (cells
 * stay row-major from the top-left), so frame selection across rows is tested
 * too: the fixture's sheets are single rows. Mutates `doc`. */
export function regridBaked(doc: ParticleDoc, index: number, cols: number, rows: number): void {
  const l = doc.layers[index]!;
  if (l.kind !== "code" || !l.baked) throw new Error("not a baked code layer");
  const b = l.baked;
  const { width: sw, rgba } = decodeRgbaPng(b.image);
  const w = l.width;
  const h = l.height;
  const out = new Uint8Array(cols * w * rows * h * 4);
  for (let k = 0; k < b.frames; k++) {
    const cell = cropRgba(rgba, sw, (k % b.cols) * w, Math.floor(k / b.cols) * h, w, h);
    const ox = (k % cols) * w;
    const oy = Math.floor(k / cols) * h;
    for (let row = 0; row < h; row++) out.set(cell.subarray(row * w * 4, (row + 1) * w * 4), ((oy + row) * cols * w + ox) * 4);
  }
  b.image = encodeRgbaPng(cols * w, rows * h, out);
  b.cols = cols;
  b.rows = rows;
}

/** The RGBA of pixel (px, py) in a `w`-wide buffer, as a 4-element array. */
export function pixelAt(rgba: ArrayLike<number>, w: number, px: number, py: number): number[] {
  const o = (py * w + px) * 4;
  return [rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!];
}
