// Live code (schemaVersion 15, phase 19): `attachLiveCode` takes the ES module the
// editor exports beside a `.prt` (`<base>.code.js`, real draw functions keyed by
// layer id) and sets a `live` hook on each matching code slot. An adapter that
// draws buffers (Pixi v8) calls `slot.live.render(t, seconds)` during its update;
// core never does. The runtime never compiles source text: the functions arrive
// already evaluated, as the game's own bundled code.
// Imports from core are types only, so this subpath does not pull in the core
// bundle; format/codeLayer.ts brings only small pure helpers.
import type { Effect } from "../core/effect.js";
import type { CodeLayerSlot, LiveHook } from "../core/codeLayerSlot.js";
import { codeFingerprint, resolvePalette, CODE_LIVE_BUDGET_MS } from "../format/codeLayer.js";
import { createFrame } from "./frame.js";
import { renderCodeFrame, type DrawFn } from "./render.js";

/** The default export of an editor-generated `.code.js` file. */
export interface LiveCodeModule {
  particlrCode: 1;
  /** Keyed by code layer id. `fingerprint` is `codeFingerprint(source)` at export. */
  layers: Record<string, { fingerprint: string; draw: DrawFn }>;
}

export interface LiveCodeHandle {
  /** One-time warnings, in the order they happened (missing, stale, throw, budget). */
  readonly warnings: string[];
  /** Ids of the layers this handle still drives live. */
  liveLayerIds(): string[];
  /** Clears every hook this handle set (a hook replaced by a later attach is left alone). */
  detach(): void;
}

export const liveCodeNotModuleWarning = (): string =>
  "Live code: the module is not a particlr live code file (particlrCode 1); every code layer plays baked frames.";
export const liveCodeMissingWarning = (name: string): string =>
  `Code layer "${name}" is not in the live code file; playing baked frames.`;
export const liveCodeStaleWarning = (name: string): string =>
  `Code layer "${name}": the live code file does not match its code; re-export the .js from the editor. Playing baked frames.`;
export const liveCodeThrewWarning = (name: string, message: string): string =>
  `Code layer "${name}" threw in live code (${message}); playing baked frames from now on.`;
export const liveCodeBudgetWarning = (name: string, ms: number, budgetMs: number): string =>
  `Code layer "${name}" took ${ms} ms to draw a frame (budget ${budgetMs} ms).`;

export function attachLiveCode(effect: Effect, mod: LiveCodeModule, opts?: { budgetMs?: number }): LiveCodeHandle {
  const warnings: string[] = [];
  const set: [CodeLayerSlot, LiveHook][] = [];
  const budgetMs = opts?.budgetMs ?? CODE_LIVE_BUDGET_MS;
  const handle: LiveCodeHandle = {
    warnings,
    liveLayerIds: () => set.filter(([s, h]) => s.live === h).map(([s]) => s.layer.id),
    detach() {
      for (const [s, h] of set) if (s.live === h) s.live = null;
    },
  };
  if (mod?.particlrCode !== 1 || typeof mod.layers !== "object" || mod.layers === null) {
    warnings.push(liveCodeNotModuleWarning());
    return handle;
  }
  const doc = effect.doc;
  for (const slot of effect.codeSlots()) {
    // Every code layer, enabled or not: a layer enabled later must play live,
    // and the adapter skips the draw while it is disabled.
    const layer = slot.layer;
    const entry = Object.prototype.hasOwnProperty.call(mod.layers, layer.id) ? mod.layers[layer.id] : undefined;
    if (!entry || typeof entry.draw !== "function") {
      warnings.push(liveCodeMissingWarning(layer.name));
      continue;
    }
    if (entry.fingerprint !== codeFingerprint(layer.source)) {
      warnings.push(liveCodeStaleWarning(layer.name));
      continue;
    }
    const draw = entry.draw;
    const frame = createFrame(layer.width, layer.height);
    const out = new Uint8ClampedArray(layer.width * layer.height * 4);
    const palette = resolvePalette(doc);
    let overWarned = false;
    const hook: LiveHook = {
      render(t, seconds) {
        if (!doc.looping && t >= 1) return null;
        const params: Record<string, number> = {};
        for (const p of doc.params) if (p.kind === "scalar") params[p.name] = effect.getParam(p.name);
        // No DOM lib in the core tsconfig; `performance` is optional (old hosts).
        const perf = (globalThis as { performance?: { now(): number } }).performance;
        const t0 = perf ? perf.now() : 0;
        try {
          renderCodeFrame(draw, frame, t, {
            seconds,
            duration: doc.duration,
            seed: slot.seed,
            params,
            palette,
            width: layer.width,
            height: layer.height,
            looping: doc.looping,
          }, out);
        } catch (e) {
          warnings.push(liveCodeThrewWarning(layer.name, e instanceof Error ? e.message : String(e)));
          if (slot.live === hook) slot.live = null;
          return null;
        }
        if (perf && !overWarned) {
          const ms = perf.now() - t0;
          if (ms > budgetMs) {
            overWarned = true;
            warnings.push(liveCodeBudgetWarning(layer.name, Math.round(ms * 100) / 100, budgetMs));
          }
        }
        return out;
      },
    };
    slot.live = hook;
    set.push([slot, hook]);
  }
  return handle;
}
