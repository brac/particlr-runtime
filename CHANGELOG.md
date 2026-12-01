# Changelog — @particlr/runtime

## 0.11.0 — prepared 2026-12-01 (not yet published)

Code layers in games. `schemaVersion` 15.

### Added

- **`schemaVersion` 15**: a code layer may carry `baked` (one PNG sheet of
  pre-rendered frames: `image`, `frames`, `cols`, `rows`, `fps`,
  `fingerprint`, `params`) and `bakeFps` (1 to 60, default 30). The `14:`
  migration only sets the literal. A runtime at v14 refuses v15. Limits are in
  `CODE_BAKE_LIMITS` (sheet at most 2048 pixels a side).
- **Baked playback in all four adapters.** Pixi v8, Pixi v7, Three.js and
  Phaser 4 draw a code layer's baked frame as a nearest-sampled quad
  (`width * scale` by `height * scale`, centred on the emitter plus `offset`)
  with the layer's blend, tint and opacity. No user code runs in the game.
  Frame `k = floor(frac(t) * frames)` looping; a one-shot draws nothing after
  its end. Core exports `bakedFrameIndex` and `frozenParams`.
- **Live code (Pixi v8).** `attachLiveCode(effect, module)` in
  `@particlr/runtime/code` takes the `.code.js` module the editor exports
  beside the `.prt` (real functions keyed by layer id, never source text) and
  sets a `live` hook on each matching code slot, so the layer reacts to
  `setParam`. A missing, stale (fingerprint mismatch) or throwing layer falls
  back to baked frames with one warning; a slow frame warns once against a
  budget (`budgetMs`). Returns a handle with `warnings`, `liveLayerIds()` and
  `detach()`.
- `codeFingerprint(source)` (FNV-1a 32-bit, 8 hex chars) and
  `codeParamReads(source)` in the format module.
- Adapter warnings, once each: no baked frames, baked frames out of date with
  the code, a baked layer reading a param that differs from its default, and
  on Pixi v7, Three.js and Phaser a live hook that cannot play there yet.

### Changed

- The pixi7, three and phaser adapters no longer skip code layers: they play
  baked frames. A code layer without `baked` is hidden with the "no baked
  frames" warning (the `codeLayerSkippedWarning` export keeps its name).
- Size budgets (each raise pending Ben's sign-off): core plus format 26.66 of
  27 KB (was 26; 25.43 before this release), Three adapter 9.11 of 9.25 KB
  (was 8.25; 8.14 before), Phaser adapter 10.36 of 10.5 KB (was 10; 9.48
  before). The `code` subpath is 4.29 of 8 KB (3.26 before).

## 0.10.0 — 2026-11-30

Code layers. `schemaVersion` 14.

### Added

- **`schemaVersion` 14**: a `kind`-discriminated layer union (`"emitter"` or
  `"code"`), document `palette`, and a `13:` migration that fills
  `kind: "emitter"` and changes nothing else. A runtime at v13 refuses v14.
- **`@particlr/runtime/code`** subpath: `createFrame`, `Painter`, the helpers
  (`noise`, `ease`, `lerp`, `mix`, `fit`, `cycle`, `stream`), `composite`,
  `renderCodeFrame`. See the README.
- Code slots on `Effect` (`slot.setBuffer`); the Pixi v8 adapter draws them.

### Changed

- The pixi7, three and phaser adapters skip code layers with a warning.
- Core plus format budget 26 KB gzipped (was 25); measured 25.43 KB.
- The published build no longer contains `.js.map` and `.d.ts.map` files.
  They pointed at `src/` paths that are not in the tarball. No API or
  behaviour change.

### Changed (types)

- `Layer` is now `EmitterLayer | CodeLayer`. Code that reads emitter fields
  (`emission`, `shape`, `particle` and the rest) from a `Layer` must narrow it
  first with `isEmitterLayer(layer)` (or `isCodeLayer`).
- `Effect.layers` now returns `ReadonlyArray<LayerSim | CodeLayerSlot>`. Narrow
  each entry with `ls.kind === "emitter"` before using `LayerSim` members.

## 0.9.0 — 2026-11-02

Pixel trails. Trails can keep their particle's colour and tint while fading,
and can be drawn as hard copies of the particle instead of a ribbon. Goldens
unchanged: all four container lanes pass at pixel tolerance 0 with default
documents.

### Added

- **`schemaVersion` 13.** A `12:` migration fills `style: "ribbon"` and
  `colorMode: "replace"` into every non-null trail, so a migrated v12 document
  draws exactly as before. A runtime at v12 refuses v13 documents.
- **`trail.colorMode`: `"replace"` (default) or `"multiply"`.** Multiply takes
  the trail gradient's rgb times the particle's current colour (tint and opacity
  included); alpha is unchanged.
- **`trail.style`: `"ribbon"` (default) or `"stamps"`.** Stamps draw one square
  copy of the particle texture per stored point, at the particle's size and
  rotation, oldest first. `width` is ignored; with `mode: "connect"` the style is
  ignored with a warning. Stamps are always square and do not take the head's
  aspect, speed stretch or flips.
- New export `makeTrailGeometryFor(trail, cap)` sizes trail buffers for any mode
  and style. Stamp geometry is built in core `trailGeometry`, so the Pixi v8,
  Pixi v7, Three and Phaser adapters need no colour code of their own.

### Changed

- Size budgets: core plus format 24.21 of 25 KB. The Three adapter budget was
  raised from 8.00 to 8.25 KB (that bundle inlines core trail code).

## 0.8.1 — 2026-10-19

Dependency refresh. No source, document, validator, or sim changes; goldens
are byte-identical on the new renderer versions.

### Changed

- The `three` peer range widened from `^0.185.0` to `^0.185.0 || ^0.186.0`. A
  caret on a 0.x version excludes the next minor, so three r186 users hit a
  peer conflict under the old range.
- Dev/test pins moved to `pixi.js` 8.22.0 and `three` 0.186.1. The Pixi peer
  range is unchanged (`>=7.2.0 <9`).
- Host-facing note: since Pixi 8.20 a `ParticleContainer` inherits its
  ancestor render-group tint and alpha. The adapter sets per-particle
  tint/alpha only, so standalone output is unchanged, but an effect parented
  under a tinted container now shows that tint multiplied in.

## 0.8.0 — 2026-08-18

### Added

- **`@particlr/runtime/phaser`** — a Phaser 4 rasterizer for the same 2D
  simulation, with `registerParticlr()` loader and factory sugar. See the
  root [`CHANGELOG.md`](../../CHANGELOG.md) for the full entry.

## 0.7.0 — 2026-08-17

The Three.js adapter release. Additive — no document, validator, or sim
changes; every existing consumer upgrades clean.

### Added

- **`@particlr/runtime/three`** — a Three.js rasterizer for the same 2D
  simulation (V2_DESIGN Part 1). The host gets a `THREE.Group` to place in
  its scene; the effect renders on that object's local XY plane, with an
  optional billboard mode. One instanced draw per layer; trails, dissolve,
  flipbooks, and all blend modes supported. `three` (^0.185) is an optional
  peer dependency. Adapter budget ≤ 8 KB gzipped (ships at 7.78), measured
  in CI alongside the core gate.
- Structural sim-parity goldens: the renderer-agnostic `LayerRenderBuffers`
  state is hashed per preset at frames 15/30/60, proving every adapter
  receives byte-identical sim state.
- A Three raster golden lane (`tests/golden-three`, monorepo-only) with its
  own container-generated baselines at pixel tolerance 0, plus the one-time
  human Pixi-vs-Three equivalence sign-off (2026-08-17).

### Changed

- Procedural texture pixel math (built-ins + dissolve noise) moved to an
  adapter-shared internal `src/texgen` module. Public surfaces unchanged:
  `@particlr/runtime/pixi` and `./textures` re-export the same names.

### Known divergences from the Pixi adapter (documented in the README)

- Colors upload at float precision (no 8-bit tint quantization).
- A layer combining flipbook and dissolve samples the erosion noise at
  windowed UVs, so the pattern shifts per frame (Pixi samples sheet UVs).
- The adapter never disposes textures; billboard mode applies to sprite
  quads only (trail ribbons stay in the group's plane) and supports uniform
  group scale only.

## 0.6.0 — 2026-08-15 (unreleased at time of writing)

Hardening release from the 2026-08-15 adversarial audit. Minor bump, not a
patch, because two changes are consumer-visible:

### Breaking

- **The validator now rejects documents it previously accepted.** Fields the
  TypeScript types declare required must be present: `circle.innerRadius`,
  `circle.arc`/`arcMode`/`arcSpeed`, `cone.arcMode`/`arcSpeed`
  (`missing-shape-field`), and the collision fields `killOnCollide` /
  `minKillSpeed` (`missing-collision-field`). Previously a partial (hand- or
  LLM-authored) document validated clean and then misbehaved silently at sim
  time (NaN sampling that blanked the layer). Errors carry the JSON path of
  each missing field. Additionally, gradient/curve tracks are capped at 64
  keys and burst `cycles`/`count` are capped (a document exceeding the caps
  is rejected rather than freezing the sim).
- **Sub-emitter output change:** two sub-emitter references sharing a trigger
  previously drew identical PRNG streams (visibly cloned children). Sibling
  streams are now decorrelated, so such documents render differently — and
  correctly.

### Fixed

- `step(dt)` rejects `NaN` dt (previously NaN slipped past both guards and
  permanently corrupted every live particle's position).
- Emitter displacement is scaled by `clampedDt/rawDt` when the 1/20 s dt
  clamp engages, so a lagging host no longer teleports world-space trails.
- Disabled layers still age (a re-enabled layer no longer bursts stale
  particles); disabled sub-emitter child layers are skipped entirely.
- Trail textures rebind on async decode in both the Pixi v8 and v7 adapters
  (trails no longer render with a placeholder texture after a slow decode).

### Migration

Documents exported by the particlr editor at `schemaVersion` 12 are already
complete and validate unchanged. If you construct `.prt` JSON by hand or via
an LLM, run it through `parseParticle` and fill any reported
`missing-shape-field` / `missing-collision-field` paths.

## 0.5.2 and earlier

See git history in the public mirror
(<https://github.com/brac/particlr-runtime>) and the project devlogs.
