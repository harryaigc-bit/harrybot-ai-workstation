# CR-07 — real Electron E2E evidence

Driver: `apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs` (+ `cr07-electron.cjs`). Runs the ACTUAL built app (Main, Preload, renderer bundle, real project database, official services) with Playwright `_electron`.

Result: **PASS** — 20 recorded steps, 150 real UI actions (Playwright mouse/keyboard on the real page), console errors 0, page errors 0, network requests outside the app: 0, CSP violations: 0.

## What is UI, what is SETUP, what is FAULT injection

- FAULT: Main wrappers on worldmap:spatial-save / spatial-load (counter + optional hold) and version-bytes-read (counter); originals still run
- FAULT: WebGL live-object counters injected before any page script (createBuffer/VAO/texture/program minus deletes)
- driver answers native open dialogs (dialog.showOpenDialog override in Main)
- SETUP: projects, maps, asset import and terrain versions created through the real Preload API
- SETUP: the application is closed and started again (real restart); the project is reopened through the Preload API

Everything else is real UI: navigation, map choice, mode tabs, every spatial panel button and field, dragging in the 2D map and in the 3D viewport (real pointer events), Save, Discard, version selector. Observations are read back from DOM values, canvas pixels (magenta object colour analysed in Main with nativeImage) and real Main reads.

## Steps (kind: UI = real UI actions; SETUP = prepared via official Preload API; FAULT = injected fault / invalid direct call / counters; API = read-back)

| #   | Kind           | Result                                                                                                                                                                                                                |
| --- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | SETUP          | SETUP: 2 projects, 2 maps in the main project (one with a 2-version terrain), a GLB asset                                                                                                                             |
| 2   | API            | capabilities: view3d READY, terrainEditing3d NOT_IMPLEMENTED (scene-object editing is not terrain editing)                                                                                                            |
| 3   | UI             | S01 obstacle created in 2D (real clicks) is drawn in 3D                                                                                                                                                               |
| 4   | UI             | S02 obstacle dragged in 3D; 2D position equals it exactly; nothing saved                                                                                                                                              |
| 5   | UI             | S03 rotate and scale in 2D and in 3D (real drags): pitch, roll, elevation and height are never lost                                                                                                                   |
| 6   | UI             | S04 building with a floor and a room created through the panel (hierarchy shown)                                                                                                                                      |
| 7   | UI             | S05 furniture added inside the room and moved in 3D                                                                                                                                                                   |
| 8   | UI             | S06 furniture location checked in 2D (footprint nested inside room inside building)                                                                                                                                   |
| 9   | UI             | S07 building moved (fields): children keep local transforms and their world positions shift by exactly the same delta                                                                                                 |
| 10  | UI             | S08 six 2D<->3D round trips with unsaved changes: draft, selection list and dirty flag preserved, one canvas at a time, nothing saved                                                                                 |
| 11  | UI+SETUP       | S09 saved, application restarted, project reopened: byte-for-byte equal scene, same hierarchy, drawn at the same place                                                                                                |
| 12  | UI             | S10 discard restores the saved scene in the UI, sends no request and leaves the saved state unchanged                                                                                                                 |
| 13  | UI+FAULT       | S12 UI refuses invalid values and offers only valid parents; Main refuses wrong parent kind, cycle, out-of-range, zero size, cross-project and stale revision                                                         |
| 14  | UI+API         | S14 historical terrain versions preserved: versions identical after spatial saves; a historical version shows terrain + the CURRENT draft, with the scope note                                                        |
| 15  | FAULT          | S15 three real WebGL context losses/restorations with terrain and objects on screen: redrawn, draft intact, no byte refetch                                                                                           |
| 16  | FAULT          | S16 geometry resources follow the scene: rivers allocate GPU buffers/VAOs, deleting them returns the counters to the baseline                                                                                         |
| 17  | UI+FAULT       | S18 the furniture changes representation (primitive -> model reference -> primitive) keeping id, name, parent and transform; unknown references are refused; the model is drawn as its fallback shape                 |
| 18  | UI+SETUP+FAULT | S11 pending save + project switch + unsaved drafts: Main refuses the late write, the edit survives as a draft and saves later; each project keeps its own data, nothing leaks, nothing is silently saved or discarded |
| 19  | UI+FAULT       | S13 read-only project: objects are shown, every control is disabled, a 3D drag edits nothing, Main refuses a direct save                                                                                              |
| 20  | API            | S17 only two spatial Preload methods / Main channels exist; no raw IPC, Node or network access; no new files outside project storage; no CSP violation, console or page error                                         |

## Directive scenario map

| Scenario | Step                  |
| -------- | --------------------- |
| 1        | PASS (UI)             |
| 2        | PASS (UI)             |
| 3        | PASS (UI)             |
| 4        | PASS (UI)             |
| 5        | PASS (UI)             |
| 6        | PASS (UI)             |
| 7        | PASS (UI)             |
| 8        | PASS (UI)             |
| 9        | PASS (UI+SETUP)       |
| 10       | PASS (UI)             |
| 11       | PASS (UI+SETUP+FAULT) |
| 12       | PASS (UI+FAULT)       |
| 13       | PASS (UI+FAULT)       |
| 14       | PASS (UI+API)         |
| 15       | PASS (FAULT)          |
| 16       | PASS (FAULT)          |
| 17       | PASS (API)            |
| 18       | PASS (UI+FAULT)       |

## CR-06c regression on the same build

`cr06c-app-e2e.mjs --expect READY` re-run against this branch: PASS, 28 steps (read-only 3D preview, historical versions, context-loss x10, session gate, read-only project). `cr06c-bundle-audit.mjs`: PASS (main chunk free of Three.js/host code; no prohibited constructs).

## Artifacts

Screenshots and `e2e-result.json` are written to `.tmp/cr07/e2e/` (ignored, not committed). A copy of the result of the accepted run is kept at `.tmp/cr07/e2e-result-run1.json`.
