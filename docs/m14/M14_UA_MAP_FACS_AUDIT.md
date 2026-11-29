# M14 User-Acceptance Audit — World Map (UA-01) and FACS 3D (UA-02)

> Status: **both issues remain OPEN** until the owner confirms in the real Windows Electron app.
> `M14_USER_ACCEPTANCE` is **not** declared. Nothing was merged into `main`; no seal tag exists; no independent FACS branch was merged.
> Evidence files are under `.tmp/m14/screenshots/audit/` (design references and real-Electron screenshots).

| Item                 | UA-01 World Map                                                                                      | UA-02 FACS 3D                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Verdict              | Defect confirmed. M14 only re-coloured the English "minimum functional" page (CSS skin).             | Defect confirmed. The FACS Authoring editor / 3D runtime were never ported to M14; they are not on `integration/m14`. |
| Corrected now        | **Yes**, for everything the frozen 4ui 地图 frame covers (toolbar, stage, zoom, scale bar, Chinese). | **No — blocked.** Needs the owner's decision to merge `codex/cf02-facs-production-runtime`.                           |
| Stopped for decision | Parts with no 4ui design (list in §A.5).                                                             | Merge approval and the exact conflicts (§B.4).                                                                        |

---

## A. UA-01 — World Map

### A.1 Audit result

| Question                                                | Finding                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing 2D / 3D components                             | Sealed CR08 page: `WorldMapPage` → `WorldMapView` (2D, `WorldMapStore`) + `SpatialPanel` (shared `SpatialDraftStore`) + lazy `WorldMap3DPreview` (read-only 3D). All present on this branch and working.                                                                                                                   |
| Did M14 only recolour an old page?                      | **Yes.** Batch 11 mapped the `.wm-*` classes to design tokens (`world-map-design.css`) and mounted the page in the 作品集 地图 tab. Layout, language, stage, zoom and scale bar of the design's 地图 tab were not built. Confirmed by `design-13-map.png` vs `map-02-created.png`.                                         |
| Are 3D preview and spatial editing reachable?           | **Yes**, they were reachable but visually unlike the design: `2D 地图 / 3D 预览（只读）` tabs appear when Main reports `capabilities.view3d = READY` (verified in the real app: `map2d READY, view3d READY, terrainEditing3d NOT_IMPLEMENTED`); the spatial editor (空间对象) sits under the 3D view and in the 2D canvas. |
| Does Portfolio map navigation reach the correct editor? | **Yes.** 作品集 → 电影台/短剧台 → work → 地图 tab mounts `WorldMapPage` (`portfolio/PortfolioU3.tsx`, `<div className="wm-host" data-od-id="portfolio-map">`). The page edits the same project world maps as the sealed module.                                                                                            |
| Missing / disconnected interactions                     | Landmark search was only in the side panel (English); no zoom; no scale bar; English labels; a stage far smaller than the design; map actions were reached by scrolling a stack of panels.                                                                                                                                 |

### A.2 Evidence

| Evidence               | File                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frozen design          | `.tmp/m14/screenshots/audit/design-13-map.png` (`workstation.html` 地图 view, source lines 5312–5354, CSS 1058–1081)                                         |
| Before (real Electron) | `map-01-empty.png`, `map-02-created.png`, `map-03-3d.png`, `map-04-addplace.png`                                                                             |
| After (real Electron)  | `map-fixed-01-empty.png`, `map-fixed-02-created.png`, `map-fixed-03-3d.png`, `map-fixed-04-addplace.png`, `map-fixed-05-zoom.png`, `map-fixed-06-search.png` |

### A.3 Production API used (nothing new)

`listWorldMaps`, `createWorldMap`, `loadWorldMapRendererView` (capabilities), place / route edit session (`MapEditSession` undo/redo/autosave), `searchWorldMapPlaces`, spatial draft APIs, 3D host API — all through the existing `WorldMapStore` / `SpatialDraftStore` / `worldMapApi`. No IPC channel, request type or data contract was added or changed.

### A.4 Correction (files changed)

| File                                      | Change                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world-map/Toolbar.tsx`                   | Design toolbar row in Chinese: map select · edit-mode segment (浏览 / 添加地点 / 绘制路线 / 添加路点) · **搜索地标** (bound to the existing store search) · 地标 count · 撤销 / 重做 · 新建地图 · autosave status.                                                                                                                                               |
| `world-map/MapCanvas.tsx`                 | Design stage: zoom **+ / −** (view only, ≤ 6×, centred on the selected place or the map centre, clamped inside the map) and a **scale bar** computed from `map.scale.metersPerUnit`; with no calibrated scale it says 「比例尺未校准」 (never an invented distance). Chinese hints / aria. Viewbox unchanged (720×480), so spatial-editor geometry is untouched. |
| `world-map/WorldMapView.tsx`              | Stage directly under the toolbar; production panels (routes, places list/search results, transport speeds, import/export, templates) moved under a 「地图工具」 heading, unchanged; Chinese banners / states.                                                                                                                                                    |
| `world-map/PlacesPanel.tsx`               | Duplicate search input removed (the toolbar one drives the same store action; the results list stays).                                                                                                                                                                                                                                                           |
| `world-map/viewModel.ts`                  | Chinese `autosaveLabel`; pure `zoomExtent`, `ZOOM_STEPS`, `scaleBar` helpers.                                                                                                                                                                                                                                                                                    |
| `world-map/world-map-design.css`          | `.seg` / stage / zoom / scale-bar styles from the design tokens, scoped to `.wm-host`.                                                                                                                                                                                                                                                                           |
| Tests                                     | `viewModel.test.ts` (+zoom, scale bar), `WorldMapView.test.tsx` (frame, uncalibrated / calibrated scale), new `MapCanvas.zoom.test.tsx`, updated labels in `WorldMapPage.preview3d.test.tsx`, `SpatialEditor2D.test.tsx`.                                                                                                                                        |
| `scripts/m14/map-runtime-smoke.mjs` (new) | Real Electron: Chinese toolbar → create map → add place by clicking the stage → count → search → zoom → undo/redo → 3D preview + 空间对象 → reload persistence.                                                                                                                                                                                                  |

Sealed behaviour preserved: tab labels "2D 地图" / "3D 预览（只读）" and the READY gating; business logic, stores and data contracts untouched.

### A.5 Stopped for a user decision — no design exists in 4ui

The frozen 地图 tab contains only: map select, 2D / 三维地图（待接入）, 搜索地标, 米 / 公里 / 自定义 unit, 历史版本 dialog, stage (zoom, scale bar), hint. It has **no frame** for, and these production features were therefore kept as their plain production panels (not redesigned, not removed):

1. Routes (draw, plan AUTO route, waypoints) and transport speeds.
2. Import / export of map packages, global location templates.
3. The spatial object editor (obstacles, mountains, rivers, buildings, move / rotate / scale, save) and its 3D version.
4. The 3D terrain preview itself (the design shows 3D as "待接入"; production reports READY — the production behaviour is kept).
5. Design controls with **no matching production interface**: **历史版本** dialog and the **米 / 公里 / 自定义** scale-unit selector (production has map calibration contracts but no UI binding in this page) — not built, not simulated.
6. The design's pin-style landmark markers / right-click add-delete menu (production: Add-place mode, drag to move).

Decision needed: supply 4ui frames for 1–3 and 5–6, or confirm the present arrangement (design frame for what it covers, production panels below).

### A.6 Focused test results

| Check                                                          | Result                                 |
| -------------------------------------------------------------- | -------------------------------------- |
| `vitest` world-map, world-map-spatial, portfolio, shell        | 43 files / 722 tests pass              |
| `eslint src/renderer`, `tsc --noEmit`, `prettier --check`      | clean                                  |
| `scripts/m14/map-runtime-smoke.mjs` (real Electron, built app) | PASS — 0 page / console / fatal errors |
| `scripts/m14/portfolio-runtime-smoke.mjs`                      | PASS — 0 errors                        |

The full forced regression is **not** re-run for this batch (focused regression only, as instructed).

---

## B. UA-02 — FACS 3D editing

### B.1 Audit result

| Question                            | Finding                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FACS 2D authoring UI                | Present: M14 数据库 → 表情库 → FACS 系统 → 2D 资料 (reference page, batch 6). Preserved unchanged.                                                                                                                                                                                                                      |
| 3D controls / renderer              | **Not on `integration/m14` or `main`.** The Three.js `HeadPreviewController`, `FacsRuntimeController`, the Authoring workspace and the 3D editor exist only on unmerged branches. The M14 build shows the design's "3D 编辑 · 预览不可用" row because no runtime is present (`facs-current-01-expression-library.png`). |
| Expression / AU contracts           | main has the Expression / AU APIs (`listExpressions`, `getExpressionAuComposition`, `setExpressionAuComposition`, phases, `bindCharacterExpression`, …) but **no per-AU independent left / right value persistence** and no head runtime contract.                                                                      |
| AU intensity, left/right, save/load | UI contract, view models, controller (`facs/ui-contract/*`, `FacsWorkspaceController`) and the atomic save flow exist only on the FACS branches; the migration `m08c_facs_final_expression_side_values` (independent L/R columns) exists only there.                                                                    |
| Character / expression DB bindings  | Binding APIs exist on main (`bindCharacterExpression` …); they do not carry the L/R side values.                                                                                                                                                                                                                        |
| Approved FACS 3D assets             | `apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb` and the sealed Canonical dataset (31 AUs, 46 correctives, 132 shape keys) — only on the FACS branches.                                                                                                                                             |
| Omitted, hidden, or not merged?     | **Omitted from M14 porting and not merged.** M14 batch 6 only implemented the 2D reference page; the 3D tab was shown as unavailable because the runtime is absent. Nothing is hidden behind a flag.                                                                                                                    |

### B.2 Branches (all unmerged into `main` and into `integration/m14`)

They form **one linear chain**; the tip contains the others:

`feature/facs-authoring-a` (c1b9302, Authoring workspace + atomic save) → `feature/facs-authoring-b-interface-prep` (acef3ee, UI contract) → `codex/facs-canonical-data-seal` (88c3ad5, sealed dataset) → **`codex/cf02-facs-production-runtime` (017778b)** (production head runtime, M14 workspace contract, expression persistence). Merging the tip carries all of it: 14 commits, 216 files, +37 646 / −47. Sealed by `docs/validation/FACS_FINAL_SEAL.md`; M14 contract: `docs/facs/M14-FACS-UI-CONTRACT.md`.

### B.3 Evidence

| Evidence               | File                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen design          | `design-21-facs-3d.png` (FACS 3D 编辑 mode; `workstation.html` script `src-facs-v4`, lines 2905–3830, `data-od-id="facs-3d-unavailable"` ≈3695, mode switch `fx4SetMode`) |
| Current real Electron  | `facs-current-01-expression-library.png`                                                                                                                                  |
| Current production API | 表情 / AU / phase / character-binding APIs listed in B.1 (printed by `facs_audit.mjs`); no head / FACS-runtime API on this branch                                         |

### B.4 Blocker and merge dry-run

Building the design's FACS Authoring UI on main's existing interfaces would mean inventing the head runtime, AU behaviour, and L/R persistence — explicitly forbidden — so **no UI was added** and the 2D page was left as is. The only approved source is the branch tip above.

A merge dry-run of `codex/cf02-facs-production-runtime` into `integration/m14` (not committed) conflicts in:
`apps/desktop/vite.config.main.ts`, `eslint.config.mjs`, `packages/ipc-contracts/src/{channels,index,requests,responses}.ts`, `packages/shared-types/src/index.ts`, `pnpm-lock.yaml`.
Also touches the sealed IPC contract files (new FACS channels), adds a DB migration, and bundles a production GLB (packaging).

### B.5 Options — decision needed

| Option              | What happens                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1 (recommended)** | Owner approves merging `codex/cf02-facs-production-runtime` into `integration/m14` (never `main`). I resolve the conflicts above conservatively (keep both sides), then build the design's 表情库 → FACS 3D 编辑 UI on `facs/ui-contract` (AU list, intensity, independent L/R, preview, save/load, character binding), keep the 2D page, run focused tests + real Electron smoke, and reopen the app. |
| 2                   | Owner supplies a different FACS source / commit to use.                                                                                                                                                                                                                                                                                                                                                |
| 3                   | Keep the 3D entry as "预览不可用" for M14 and ship FACS 3D as a separate release.                                                                                                                                                                                                                                                                                                                      |

No FACS branch has been merged, cherry-picked or modified.
