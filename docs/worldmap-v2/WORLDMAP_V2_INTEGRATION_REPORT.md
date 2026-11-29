# WorldMap V2 · Integration report

Branch `integration/worldmap-v2` (isolated; **not** merged into `main` or `integration/m14`, nothing pushed or released).
Engine: the frozen Codex WorldMap V2 engine `ac025a6` merged unchanged. UI source: `workstation.html` (`tpl-worldmap`).
Acceptance status: **AUTOMATED_TEST_PASS only — awaiting the user's manual acceptance.**

## 1. What the user sees now

| Requirement (UI architecture correction)                                      | Result                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clicking 作品集 → 作品 → `地图` shows the full 2D/3D editor inside U3 at once | Yes. No introduction page, no `打开世界地图` button. A work with saved maps opens its newest map; a work without one opens a fresh blank map (unsaved until the user saves).                                                                                                              |
| No separate WorldMap page / route, U1 context unchanged                       | The hidden `worldmap` module and the `#worldmap/…` route are gone. The address stays `#portfolio` (or `#database`) and U1 keeps its highlight.                                                                                                                                            |
| 数据库 → 场景库 → 项目事实 → 作品地图 edits the same map                      | Yes. One editor (one session, one document identity) per project session lives in a persistent host element that the visible surface adopts. An unsaved draft edited in 作品集 is the same draft shown in 数据库.                                                                         |
| M14 test workspace / test project not in the shipped UI                       | The shipped sources contain no such string or control. `M14 电影测试` existed only as the _name of the fixture project that the old M14 smoke scripts create_; the new checks use neutral fixtures (`我的工作区`, `第二个工作区`) and the first-launch check runs on **empty** user data. |
| Launch ready to use, no setup                                                 | First launch on empty user data opens the workstation directly with the default workspace `我的工作区` (existing M14 startup behaviour, re-verified); no wizard, no dialog.                                                                                                               |
| Manual Save and dirty-exit rules                                              | Unchanged and extended: leaving the map library, switching map, switching work, **switching project** and **closing the window / quitting** with unsaved changes ask 保存 / 不保存 / 取消.                                                                                                |

Obsolete V1 map pages (`renderer/world-map` pages, `world-map-3d-host` components, `world-map-spatial` UI, their UI tests and the V1 UI smoke) were removed. V1 services, stores, libraries (`world-map-3d`) and their logic tests are kept.

## 2. Architecture

- **Main** (`apps/desktop/src/main/world-map-v2-host/`): project-owned V2 storage `<project>/world-map-v2/`, catalog, grants (Main issues every grant; the renderer sends no path/root/identity), portability worker thread, verified artifact publication and delivery to a user-chosen folder, unsaved-map exit guard, **lifecycle contributor** (see §5).
- **IPC** (`packages/ipc-contracts/src/world-map-v2.ts`, `hairuiboAPI.worldMapV2`): typed bridge carrying the engine's storage / paging / portability protocol unchanged.
- **Renderer** (`apps/desktop/src/renderer/worldmap/`): `WorldEditor` (non-React owner of one open map: unified session, paged document, 2D + 3D views, scene editor, direct controllers), operation modules, React UI (top bar, tool rail, stage with real 2D/3D canvases + overlay, camera cluster, floor bar, status bar, banners, dock: 图层 / 层级 / 属性 / 对象库, dialogs). `WorldMapProvider` is mounted once in the shell; `WorldMapSurface` is the only thing a module renders.
- **Shell**: `leave-guards` registry asked before a project is replaced; `WorldMapProvider` registers a guard.

## 3. UI → API mapping and control accounting

`docs/worldmap-v2/UI_TO_API_MAPPING.md` (generated; `node scripts/worldmap-v2/control-map.mjs --check` fails on any unaccounted or untagged control).

- The frozen atlas has **204** controls. **198** are production controls; **6** are the prototype-only `WM-DEMO-*` diagnostics, which are **removed** (no simulation control exists in the UI).
- Reconciliation of 198 and 197: the 198 atlas production controls = **197 controls that exist in the UI** (187 SUPPORTED + 6 PARTIAL + 4 DISABLED with an on-screen reason) + **1 SUPERSEDED** (`ENTRY-EXIT`: the map is embedded in U3, so there is nothing to exit, and the control does not exist). Together with the 6 REMOVED this is the full atlas: 187 + 6 + 4 + 1 + 6 = 204. Earlier text that said “197 production-tagged” and “198 production” counted the same set with and without the superseded control.
- **7 controls are not in the atlas** and are needed by the real architecture: `HIER-TAB`, `DB-WORK-SELECT`, `OBJ-IMPORT-FILE`, `OUT-DELIVER`, `SAVE-CONFLICT-OPEN`, `GEN-SCOPE-REPLACE` and `GEN-LIVE` (disabled, live generation is not configured). They are tagged in the UI, listed in an extra table of `UI_TO_API_MAPPING.md` and checked by `control-map.mjs --check` (the earlier text named only five of them). Controls present in the UI: 197 + 7 = 204.

Disabled / limited, each stated in the UI: `CRE-GEN-RIVERS`, `CRE-GEN-NL`, `GEN-SCOPE-NEW`, `SAVE-CONFLICT-COPY` (disabled); `OBJ-ITEM` (library = tree / fence / obstacle / furniture-in-room / imported model), `FLOOR-VIS` (one floor at a time), `UNIT-ANCHOR` (world origin only), `CRE-IMP-FILE` (PNG, GLB/glTF/OBJ, .wmv2 only), `GEN-PROMPT` (recorded as provenance, not understood), `GEN-LAYER-CHECK` (categories chosen before generation).

## 4. Capability wiring (all real, none simulated)

Terrain brush / numeric elevation / slope / expansion / units / scale (engine proposals, one undo entry each) · scene editing (layers, objects, inspector, hierarchy, interior) · Save (immutable revisions, never automatic) · history (list, preview, scoped restore into the draft) · import (PNG height map, model→terrain with diagnostics, independent model, `.wmv2`) · export (GLB / glTF / OBJ / native package; verified publication; folder delivery through a native dialog) · paging (temporary draft pages) · deterministic offline scene generation (live generation is `NOT_CONFIGURED` and shown so).

## 5. Production integration gaps resolved

- **Backup, restore, export, import, duplicate** now carry V2 maps. The V2 storage is bound to its folder, so it is never copied raw: every saved map (full history) travels as an engine `.wmv2` package in `world-map-v2-pending/`; the target project adopts them as new maps with fresh identities on first open (work ids remapped through the lifecycle remap, card facts and thumbnails included; a crash leaves the package pending for the next open). Verified end-to-end in real Electron (duplicate and backup → import).
- **Workers under the production CSP**: the renderer's terrain and scene-generation workers run from the built `file://` renderer with the shipped CSP (scene generation and 2D/3D projection ran in the real app); the main-process portability worker runs from `dist/main/world-map-v2-worker.cjs`. The repository has **no packaging pipeline** (no electron-builder / forge / asar configuration), so a _packaged_ build could not be exercised; see Remaining limitations.
- `vite.config.main.ts`: shared chunks stay next to `index.cjs` (a `chunks/` sub-folder had broken the `__dirname`-relative renderer path).

## 6. Tests (automated only)

- **Full forced regression** (`turbo`, every package: typecheck, lint, tests, build): 104/104 tasks passed on the previous final build (`07a95e6`). After the UX closure change (two product files) the desktop package was re-run on its own: typecheck clean, ESLint 0 errors, 205 files / 2035 tests passed (2031 + 4 new `needsSave` tests). The turbo run was not repeated.
- Tests added or updated for this integration: main (`exit-guard`, `catalog` native, `lifecycle`, `handlers` native), renderer (`leave-guards`, `editor-helpers`, `worldmap-ui`, `rendererBoundary`), `ProjectControl`, preload/handler parity, project lifecycle registration / close / ownership, `PortfolioShell`, `noDevGate`, IPC channel naming (`ipc-contracts`), and the B18 world-map test matrix (repointed from deleted V1 UI evidence to the V2 evidence).
- **Real Electron** (built files, `scripts/worldmap-v2/runtime-smoke.mjs`): first-launch scenario 20/20, two-project scenario 6/6, no runtime errors. Covers launch with no setup, direct U3 editor, both entry paths, save / history / restore, export (GLB/glTF/OBJ/package) and generation, dirty-exit on project switch and window close, backup/duplicate carrying maps, read-only project, and renderer security probes (the renderer cannot name a path, project, grant or artifact).
- **M14 shell smokes** (startup, shell, portfolio, database, window-chrome) pass on freshly prepared data; the portfolio smoke selector was updated to the embedded map surface.
- **Control coverage, stated plainly:** the real-Electron smokes exercised 84 of the 197 atlas controls that exist in the UI. The remaining controls (create/unit/export/generate dialog fields, water and precision panels, floors/rooms/furniture, library, save conflict and retry paths, etc.) are wired to the real operations and covered by unit/jsdom tests where applicable, but were **not all driven end-to-end in Electron**. Manual acceptance should walk these.
- **History of the gates:** the full forced regression (104/104, desktop 2031/2031, 13 m 22 s, nothing cached, `.tmp/worldmap-v2/regression5.log`) and the first Electron runs (20/20, 6/6) were produced on `07a95e6`, the product code before the UX closure. The UX closure then changed two product files (see the dirty-state item) and the relevant batch was re-run on the rebuilt app: typecheck, ESLint, the whole desktop suite, the WorldMap Electron scenarios (20/20, 6/6) and the five M14 smokes.
- **M14 shell smokes** (shell, startup, portfolio, database, window-chrome), each with a freshly prepared runtime (Node ABI to prepare, Electron ABI to run), on the rebuilt app after the UX closure: all exit 0 with zero page, console and fatal errors. (An intermediate version of the portfolio smoke answered the close dialog in its teardown because an untouched blank map used to ask; that workaround is gone now that it no longer asks.)
- `scripts/m14/prepare-shell-runtime.mjs` still seeds two projects named “M14 电影测试 / 电影可编辑” for the smoke harness. That is test data in an isolated temporary user-data folder; the shipped UI never shows it (the WorldMap smoke bans these names in the real first-launch UI).
- **Dirty state (UX closure):** a blank map that the shell opened by itself when you click 地图 on a work without maps is _untouched_ while its draft is still at its starting revision, has no undo/redo history and was never saved. Such a map does not count as unsaved: closing the window, switching project or switching work asks nothing. The first edit (or any undo/redo), or a map created through 新建地图 / generation / import / template, keeps the full manual-Save protection (保存 / 不保存 / 取消). Implementation: `WorldEditor.isUntouchedAutoMap()` + `needsSave()` in `WorldMapProvider.tsx` (also what is mirrored to Main for the window-close guard). Real Electron evidence: the two-project scenario switches project with an untouched map (no dialog), the portfolio smoke now closes the app with an untouched map without answering any dialog (exit 0), and the first-launch scenario still shows the dialog after an edit (cancel, 不保存) and on window close.
- Native ABI note: the workspace is switched between Node ABI (vitest/turbo) and Electron ABI (Electron runs); switch before each kind of run.
- Screenshots: `docs/worldmap-v2/screenshots/`.

## 7. Remaining limitations

1. No packaging pipeline in the repository → packaged-app (asar) behaviour of the worker thread and workers is **untested**; the built-file Electron run is the closest check.
2. `SAVE-CONFLICT-COPY`, rivers in terrain generation, natural-language generation, live generation, scale anchors other than the world origin, independent per-floor hiding, JPG/TIFF/FBX import are not implemented and are disabled or limited with an on-screen reason.
3. Project **relocation / rebind** still makes the V2 storage fail closed (by the engine's design); the UI shows the real reason and no map is lost.
4. A restore into the _same_ project skips maps that are already present; a restore never deletes maps.
5. The 3D view shows the engine's simple geometry; imported detailed models are drawn from the original asset only where the engine supports it.
6. All checks are automated; manual acceptance by the user is still required. Not every control was driven in real Electron (see §6).
