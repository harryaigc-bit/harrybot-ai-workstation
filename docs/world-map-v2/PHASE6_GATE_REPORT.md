# Phase 6 engineering gate

Branch `codex/worldmap-v2-full`, isolated worktree `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`.
Implementation `49e0dee`; parent Phase 5 report `b1ec09afb9a09699d16cbddf46ea5204f653ca10`.
Complete changed-file inventory: `git show --format= --name-only 49e0dee` (28 files).

## Implemented contract and behavior

Shared `world-map-v2-generation.ts` versions `GenerateSceneRequest` and `ScenePlan` at 2.5.0:
prompt/seed, request UUID, exact document/project/map/session/epoch/revision, target index region,
meters, explicit element allowlist, budgets, NEW_MAP/ADD/confirmed REPLACE_REGION, provenance and
capability status. Core exports `validateGenerateSceneRequest`, `generateOfflineScene`,
`validateScenePlan`, `sceneGenerationCapabilities`, `GENERATION_ELEMENTS`, `GENERATION_LIMITS`.
New modules `scene-generation-{schema,request,offline,terrain,validation}.ts` separate data checks,
deterministic semantic construction and bounded terrain staging.

Offline generation produces actual editable terrain with optional mountain ridge/valley relief,
graded roads/building pads, carved river/lake depressions, semantic layers, buildings, floors,
rooms, furniture, trees, fences, obstacles and detailed-model-replaceable placeholders. The runtime
fixture contains 26 independent objects. It is a deterministic preset generator responsive to a
limited set of prompt keywords, **not live AI understanding or guaranteed arbitrary prompt quality**.
Region and resource limits are explicit: at most 16384 targeted samples, 256 new objects, 16 new
layers and 64MiB plan payload. Existing allocation limits remain enforced. NoData is rejected
explicitly rather than filled. Existing unselected objects/layers/assets and outside samples remain
unchanged; locked dependencies reject modifications.

Provider data is untrusted. Exact field membership, scope, allowed kinds, transforms, units,
parent graphs, assets, bounds, actual sample changes and byte budgets are checked before acceptance.
Executable/SQL/path payloads and unsupported provider claims fail without draft changes.
`SceneGenerationController` captures an immutable input and token; a dedicated Web Worker computes
offline output. Cancellation terminates the worker, timeout reports an error, out-of-order/stale
responses are dropped, and acceptance revalidates against the current revision. One accepted plan
uses the same `session.restore` command boundary and one undo entry. Reject/cancel never mutate.
Manual Save remains required. Accepted source provenance is versioned and retained through save,
history, undo/redo and native package round-trip; at most 64 accepted provenance records are allowed.

Development controls support new isolated blank project, target region, mode, explicit replacement
confirmation, preview summary, accept/reject/cancel and a clearly unavailable live-provider control.
`saved-selective-panel.ts` additionally connects saved-revision selection/dependency preview to
one undoable unsaved selective restoration, closing the earlier Phase 4 picker wiring limitation.
Semantic geometry now rebases before Float32 allocation; imported models share that display origin.

## Provider inspection

Read-only repository inspection found Main `settings/provider-connection-tester.ts` implements a
bounded credential-safe `GET /models` probe, expressly not a generation request. The public
`packages/prompt-engine/src/provider-bridge.ts` routes Director Core prompt execution and is not
a validated async WorldMap ScenePlan adapter. This isolated host does not access real registry
credentials or provider databases. No supported authorized live ScenePlan route was configured.
No Director Core/FACS changes or credential exposure. Live capability: **NOT_CONFIGURED**;
live provider E2E: **NOT_TESTED**. Offline capability and provenance explicitly identify the mock.

## Actual verification

| Workdir / command | Result | Exit |
|---|---|---:|
| core: `node ../../node_modules/vitest/vitest.mjs run` | 26 files / 581 PASS / 0 failed / 0 skipped | 0 |
| desktop: `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d` | 30 files / 464 PASS / 0 failed / 0 skipped | 0 |
| database: `node ../../node_modules/vitest/vitest.mjs run src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` | 11 files / 78 PASS / 0 failed / 0 skipped | 0 |
| root: `node scripts/world-map-v2-check-build.mjs` | Referenced package build/types, all outputs `.tmp/` | 0 |
| root: `node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json` | Desktop typecheck | 0 |
| root: `node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 apps/desktop/src/preload/world-map-v2-standalone.ts packages/database/src/world-map-v2 packages/shared-types/src/world-map-v2-scene.ts packages/shared-types/src/world-map-v2-generation.ts` | 0 errors/warnings | 0 |
| desktop: Vite `vite.config.world-map-v2.ts` and `vite.config.world-map-v2-main.ts` builds | Actual renderer/worker and Main/IO-worker | 0 |
| root: `node scripts/world-map-v2-phase6-runtime.mjs` | 4 grouped actual Electron workflows, 26 objects, no page errors | 0 |

**1123 focused/cross-module tests PASS**, plus actual runtime workflows. Tests cover deterministic
generation, malicious/excessive data, cycles/missing assets, parent containment, NoData, scope,
stale revision, cancellation/timeout, out-of-order results, atomic accept/reject, exact undo/redo,
independent model replacement and far-origin semantic coordinates. Earlier new tests used a
nonexistent dirty accessor, omitted command identity or exceeded the scene coordinate guard;
fixtures were corrected and assertions remain enabled. Final relevant suites are green.

Logs `.tmp/full/{core-6-final,desktop-6-green,database-6-final,types-6-green,noemit-6-green,lint-6-green,runtime-6-final}.log`.
True Electron captures `.tmp/evidence/phase6/{offline-preview-not-applied,fictional-village-contours,fictional-village-cutaway}.png`;
machine-readable fixture/provenance `results.json`. Runtime verifies preview leaves blank saved
revision1 untouched; accept+undo+redo and manual Save2; selective terrain restore preserves scene;
Save3; actual process close/restart; exact scene/provenance recovery; generated three-revision
package imports into a new independent project. Live and cancel controls preserve accepted content.

`WMV2_PHASE6_SCENE_PLAN=PASS` (offline engineering scope)

`WMV2_PHASE6_LIVE_PROVIDER=NOT_CONFIGURED`

Final visual layout/gestures remain provisional, Open Design approval pending. No M14/main merge,
push, real-project migration or production page changes. Continue to final engineering consolidation.
