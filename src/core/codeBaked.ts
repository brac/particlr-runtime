// Baked code-layer helpers (schemaVersion 15). Pure; adapters use them to pick a
// sheet frame and to word the one-time frozen-param warning. Core never decodes
// the sheet and never runs code (FORMAT_SPEC "Baked frames").
import type { Effect } from "./effect.js";
import type { CodeLayerSlot } from "./codeLayerSlot.js";
import { CODE_BAKE_FRAME_EPSILON } from "../format/codeLayer.js";

/** Sheet frame for normalized time `t`: looping wraps, a one-shot holds the last
 * frame until `t >= 1` and then returns -1 (draw nothing). */
export function bakedFrameIndex(t: number, frames: number, looping: boolean): number {
  if (looping) t -= Math.floor(t);
  else if (t >= 1) return -1;
  const k = Math.floor(t * frames + CODE_BAKE_FRAME_EPSILON);
  return k < 0 ? 0 : k < frames ? k : frames - 1;
}

/** Scalar params the slot's baked frames read (`"*"` = every scalar param) whose
 * current value differs from the default, in document param order. */
export function frozenParams(effect: Effect, slot: CodeLayerSlot): string[] {
  const reads = slot.layer.baked?.params;
  if (!reads) return [];
  const all = reads.includes("*");
  const out: string[] = [];
  for (const p of effect.doc.params) {
    if (p.kind === "scalar" && (all || reads.includes(p.name)) && effect.getParam(p.name) !== p.default) out.push(p.name);
  }
  return out;
}
