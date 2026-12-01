import { CODE_LAYER_LIMITS, type CodeLayer, type ParticleDoc } from "../src/index.js";

/** A valid code layer for the "skip and warn" tests of adapters that do not draw one. */
export function makeCodeLayer(name: string): CodeLayer {
  return {
    id: "c1",
    name,
    kind: "code",
    enabled: true,
    blend: "add",
    offset: { x: 0, y: 0 },
    source: "function draw(p, t, ctx) {}",
    width: 8,
    height: 8,
    scale: CODE_LAYER_LIMITS.defaultScale,
  };
}

/** A copy of `doc` with one code layer appended after its emitter layers. */
export function withCodeLayer(doc: ParticleDoc, name: string): ParticleDoc {
  const copy = structuredClone(doc);
  copy.layers.push(makeCodeLayer(name));
  return copy;
}

export const skippedWarning = (name: string): string =>
  `Code layer "${name}" has no baked frames: export it from the particlr editor to play it here.`;
