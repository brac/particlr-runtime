// A code layer's place in a running Effect (schemaVersion 14). Core never runs
// the layer's source: the host renders it (the editor's worker, or a Node test via
// `@particlr/runtime/code`) and hands the RGBA bytes in with setBuffer. The slot
// sits at the layer's document index in `Effect.layers`, so every later layer keeps
// its index, its derived seed, and its renderer slot.
import type { CodeLayer, RGBAColor } from "../format/types.js";

/** Live code hook (schemaVersion 15), set by `attachLiveCode` from
 * `@particlr/runtime/code`. Adapters call it; core never does. `null` from
 * `render` means "fall back to baked for this frame". */
export interface LiveHook {
  render(t: number, seconds: number): Uint8ClampedArray | null;
}

export class CodeLayerSlot {
  readonly kind = "code" as const;
  readonly layer: CodeLayer;
  readonly index: number;
  /** `deriveLayerSeed(effectSeed, index)`; re-derived by `Effect.reset(seed)`. */
  seed: number;
  /** Latest straight-alpha RGBA frame, `width * height * 4` bytes, or null. */
  buffer: Uint8ClampedArray | null = null;
  /** Bumped by every setBuffer/clearBuffer; adapters re-upload when it changes. */
  bufferVersion = 0;
  /** Resolved `tintParam` (the stored RGBA, shared) or null; set by the Effect. */
  tintMul: RGBAColor | null = null;
  /** Resolved `opacityParam` value or null; set by the Effect. */
  opacityMul: number | null = null;
  /** Live code hook or null; `reset(seed)` keeps it. */
  live: LiveHook | null = null;

  constructor(layer: CodeLayer, index: number, seed: number) {
    this.layer = layer;
    this.index = index;
    this.seed = seed;
  }

  setBuffer(rgba: Uint8ClampedArray): void {
    if (rgba.length !== this.layer.width * this.layer.height * 4) throw new Error("code layer buffer size mismatch");
    this.buffer = rgba;
    this.bufferVersion++;
  }

  clearBuffer(): void {
    this.buffer = null;
    this.bufferVersion++;
  }

  /** Effect.reset hook: new seed, no frame. */
  reset(seed: number): void {
    this.seed = seed;
    this.clearBuffer();
  }
}
