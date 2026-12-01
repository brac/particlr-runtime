// Code layer limits and the document palette (schemaVersion 14), plus the baked
// frame limits, fingerprint, param scan and warning texts (schemaVersion 15). Magic numbers
// for code layers live here; the validator, editor and worker import them.

import type { ParticleDoc } from "./types.js";

export const CODE_LAYER_LIMITS = {
  maxSourceLength: 65536,
  minSize: 1,
  maxSize: 256,
  defaultSize: 64,
  minScale: 1,
  maxScale: 16,
  defaultScale: 4,
  minPalette: 2,
  maxPalette: 32,
} as const;

/** Built-in 8-step ramp used when a document has no `palette`, dark to bright. */
export const DEFAULT_PALETTE: readonly string[] = [
  "#140c1c",
  "#442434",
  "#854c30",
  "#d04648",
  "#d27d2c",
  "#dad45e",
  "#deeed6",
  "#ffffff",
];

/** Baked frames (schemaVersion 15): sheet, frame-rate and image-size limits. */
export const CODE_BAKE_LIMITS = {
  maxSheet: 2048,
  defaultFps: 30,
  minFps: 1,
  maxFps: 60,
  maxImageChars: 8_388_608,
  /** 60 s (the editor's longest duration) at maxFps; under Phaser's Uint16 frame. */
  maxFrames: 3600,
} as const;

/** Added to `t * frames` before the floor in `bakedFrameIndex`, so an exact
 * `k / frames` picks frame `k` despite float error (FORMAT_SPEC "Frame timing"). */
export const CODE_BAKE_FRAME_EPSILON = 1e-9;

/** Live code (`attachLiveCode`): default per-layer, per-frame draw budget in ms,
 * the editor worker's budget. Over it warns once; the layer keeps drawing. */
export const CODE_LIVE_BUDGET_MS = 4;

/** FNV-1a 32-bit over the source's UTF-16 code units, as 8 lowercase hex chars.
 * Detects a stale bake; not a security measure (FORMAT_SPEC "Baked frames"). */
export function codeFingerprint(source: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) h = Math.imul(h ^ source.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Param names a source reads: `params.name`, `params?.name`, `params["name"]`;
 * any other use of the word `params` reports `"*"` (unknown). Sorted, unique. */
export function codeParamReads(source: string): string[] {
  const out = new Set<string>();
  const re = /\bparams\b(?:\s*\??\.\s*([A-Za-z_$][\w$]*)|\s*\[\s*(?:"([^"\\]+)"|'([^'\\]+)')\s*\])?/g;
  for (let m = re.exec(source); m !== null; m = re.exec(source)) out.add(m[1] ?? m[2] ?? m[3] ?? "*");
  return [...out].sort();
}

/** No baked frames and no live code: the layer is hidden. */
export const codeLayerNoBakedWarning = (name: string): string =>
  `Code layer "${name}" has no baked frames: export it from the particlr editor to play it here.`;

/** The older name of `codeLayerNoBakedWarning`, kept for existing callers. */
export const codeLayerSkippedWarning = codeLayerNoBakedWarning;

export const codeLayerStaleBakeWarning = (name: string): string =>
  `Code layer "${name}": baked frames are out of date with its code; re-export from the editor.`;

export const codeLayerFrozenParamWarning = (name: string, param: string): string =>
  `Code layer "${name}" reads param "${param}", but plays baked frames, which use the param's default. Import its .js file (live mode) to make it react.`;

export const codeLayerLiveUnsupportedWarning = (name: string): string =>
  `Code layer "${name}": live code plays on Pixi v8 only for now; playing baked frames.`;

/** The palette a code layer draws with: the document's own, else the default. */
export function resolvePalette(doc: ParticleDoc): readonly string[] {
  return doc.palette !== undefined ? doc.palette : DEFAULT_PALETTE;
}

/** Layer keys that exist only on an emitter layer; a code layer must not carry any. */
export const EMITTER_ONLY_KEYS: readonly string[] = [
  "texture",
  "emission",
  "shape",
  "space",
  "inheritVelocity",
  "attractorInfluence",
  "initial",
  "overLifetime",
  "limitVelocity",
  "noise",
  "wind",
  "bySpeed",
  "byEmitterSpeed",
  "startColor",
  "randomFlip",
  "render",
  "dissolve",
  "collision",
  "killZones",
  "attractor",
  "subEmitters",
  "trail",
];
