// Code layer limits and the document palette (schemaVersion 14). Magic numbers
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

/** The warning every surface without a code-layer drawer reports, once per code layer. */
export const codeLayerSkippedWarning = (name: string): string =>
  `Code layer "${name}" skipped: this renderer does not draw code layers yet.`;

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
