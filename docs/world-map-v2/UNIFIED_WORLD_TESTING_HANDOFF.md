# Unified WorldMap verification handoff

Implementation/source: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`.
Worktree `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
Node 24.19 ABI137; Electron 33.4.11 ABI130 uses its existing separate native binding.
TypeScript 6.0.3, Vitest 3.2.7, Vite 6.4.3, Three 0.180, Prettier 3.9.6.
No new dependency, schema migration or production entry was introduced.

## Relevant regression, unique counts

| cwd                                       | Command                                                                                                                                                                  |   Files |   Passed | Failed/skipped |  Exit |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------: | -------: | -------------: | ----: |
| packages/world-map-core                   | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2`                                                                                                           |      31 |      599 |            0/0 |     0 |
| apps/desktop                              | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d`                                 |      57 |      599 |            0/0 |     0 |
| packages/database                         | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts`                 |      18 |      112 |            0/0 |     0 |
| apps/desktop, final added lifecycle cases | `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2/unified-planning-port.test.ts src/renderer/world-map-v2/unified-dispose.test.ts --maxWorkers=2` |       2 |        3 |            0/0 |     0 |
| Unique total                              | Final lifecycle files are distinct from the earlier consolidated desktop collection                                                                                      | **108** | **1313** |        **0/0** | **0** |

Do not add focused reruns to this total. Logs are `.tmp/unified/{core,desktop,
database}-regression-final.log` and `planning-port-final.log`. A future single desktop
command includes those last two files automatically. This is the relevant suite,
not a claim that the entire monorepo suite ran.

New coverage includes exact scene/history transfer and locks; pending Save gates;
AssetVersion conflicts across removed/reintroduced assets; wrong scope and stale
epochs/revisions; lost Save acknowledgement/restart reconciliation and newer-head
conflicts; full/selected historical restore; exact structural shrink/redo; real-disk
GC followed by history/reopen; incomplete-seed retry without overwriting a complete
draft; cancellation while pages load; immediate disposal; exact negative/corner/
positive-boundary halo bytes and NoData; cache/viewport budgets; rapid queued pointer
events; atomic grading; immutable typed arrays; metadata/hash/quota rejection.

Existing terrain, V1 contracts, native SQLite history, ZIP packages, independent
GLB/glTF/OBJ parsers, scene hierarchy, precision constraints and offline generation
regressions stay enabled. One old native-package test was strengthened: assigning
different bytes to a saved AssetVersion now fails at Save before publication,
instead of allowing inconsistent history and failing only at later export. It also
asserts the first saved revision and export remain valid. No failing test was skipped,
assertion suppressed or security error ignored.

## Build/type/lint/format

All commands exited0, from root unless stated:

```powershell
node scripts/world-map-v2-check-build.mjs
node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json
node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 packages/database/src/world-map-v2
node scripts/world-map-v2-workbench.mjs --build-only
# apps/desktop:
node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/unified/production-renderer
```

Lint has zero errors and 22 explicit-return-type style warnings. They were retained,
not disabled. Production renderer build retains its existing >500 kB chunk warning;
this validates compilation and does not integrate V2. Prettier `--write` then `--check`
ran over the exact changed TS/MJS/HTML/Markdown inventory, followed by clean
`git diff --check`. All generated outputs are under this isolated worktree `.tmp/`.

Early unbuilt-reference TS6305 checks were superseded by the referenced build and
noEmit gate. Early formatting/type/runtime failures were diagnosed and fixed; they
are not counted as passed evidence. Source tests were batched, then relevant
regression consolidated. Native bindings were not switched in protected worktrees.

## Actual Electron commands

| Root command                                        | Evidence                                                                                        |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `node scripts/world-map-v2-unified-runtime.mjs`     | 32 checks; complete scene-bearing promotion/navigation/edit/Save/restart/history, five captures |
| `node scripts/world-map-v2-gap-direct-runtime.mjs`  | 36 existing actual direct-edit checks                                                           |
| `node scripts/world-map-v2-gap-paging-runtime.mjs`  | 18 existing terrain-only paging checks, retained as regression                                  |
| `node scripts/world-map-v2-electron-runtime.mjs`    | 9 existing Save/history/exit groups                                                             |
| `node scripts/world-map-v2-phase5-runtime.mjs`      | 9 package/template/export/parser groups                                                         |
| `node scripts/world-map-v2-phase6-runtime.mjs`      | 6 offline ScenePlan groups                                                                      |
| `node scripts/world-map-v2-gap-performance.mjs`     | Same768-cell fixture,12 alternating real pointer brushes                                        |
| `node scripts/world-map-v2-unified-performance.mjs` | Larger1536×1024 paged world,19 objects,12 alternating pointer brushes, three remounts           |

Every listed command exited0. `.tmp/unified/runtime-batch.json` records the six
workflow exits; `final-runtime-perf.json` records the committed-source build, repeated
32-check workflow and both performance commands. Browser stubs do not replace these
actual Electron runs. Current-source browser-only older scripts were not additionally
rerun; actual Electron covers context loss/recovery in the unified mode.

The 32-check scenario creates roads/water/building/interiors/model bytes before
promotion, preserves exact identity/dirty/history, displays multiple terrain tiles,
uses real2D and authoritative3D pointer edits, draws a building, cancels a polygon,
modifies/grades an existing road and verifies atomic undo/redo. It expands explicitly
to 1,575,425 samples, navigates distant regions without business expansion, edits a
four-owner boundary, evicts pages, shrinks/redo-restores bounds, Saves completely,
crashes/restarts the isolated process, resumes exact unsaved content, loads/restores
immutable saved content, checks AssetVersion bytes, cleans temporary garbage and
recovers WebGL. No real project database is used.

Artifacts: `.tmp/unified/runtime/results.json` and:

- `promoted-nine-tile-semantic-world.png`
- `paged-direct-building-and-both-terrain-views.png`
- `larger-world-multi-region-streaming.png`
- `larger-paged-semantic-draft-before-restart.png`
- `reopened-complete-saved-world.png`

The scenario produces five named workflow captures; additional performance captures
are in `.tmp/unified/same-fixture-final` and `.tmp/unified/paged-performance`.
Old `failure*.json/png` may remain beside results as diagnosed intermediate attempts;
only the final successful result/command logs substantiate acceptance.

Security fault injection and wrong-project/session/corrupt-page/quota/interrupted-load
cases are primarily focused integration/unit tests, not all independently driven by
the GUI. OS power loss, multi-process production locking, live provider, final
Open Design fidelity and production capability routing are not tested or approved.

Start the isolated workbench:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure'
node scripts/world-map-v2-workbench.mjs
```

Use Promote current world, New unified world or Resume unified temporary world.
Explicit Save is required. The old terrain-only controls remain development
regression fixtures; they are not separate production UI variants.
