# WM-R01 / WM-R02A / WM-R02B-1 / WM-R02B-2B-I TEST_ONLY Electron harness

From the repository root, with the existing pnpm workspace installed:

```powershell
node apps/desktop/tests/world-map-3d/smoke.mjs
```

This builds the isolated Vite entry and runs real Electron with sandbox and
context isolation enabled, Node integration disabled, and no production preload.
Playwright uses the already installed Electron and does not download a browser.
The test draws blue/orange geometry, checks screenshot pixels, exercises actual
mouse orbit/pan/wheel, reset, resize, pause/resume, real context loss/restoration
and five React mount/unmount cycles. It writes logs, screenshots, the build and
Electron user data exclusively to `.tmp/3d-worldmap/wm-r02b-2b-production-binding/renderer-regression/`. Hidden Electron input
may take several minutes on Windows. No native SQLite ABI switch is needed.

For a visible manual window (from `apps/desktop`):

```powershell
node tests/world-map-3d/smoke.mjs --build-only
pnpm exec electron tests/world-map-3d/electron.cjs --manual
```

Ensure `ELECTRON_RUN_AS_NODE` is unset when launching Electron manually. Left-drag
to orbit, right-drag to pan, wheel to zoom. Use Reset/Pause/Resume; resize the
window; Unmount must remove the canvas, Mount must create a fresh scene. Closing
the window exits the isolated process. The page explicitly labels all geometry
TEST_ONLY and has no save/edit/project/provider operation.

Unit tests (from `apps/desktop`):

```powershell
node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-3d --maxWorkers=2 --no-file-parallelism
```

The jsdom suite tests lifecycle and disposal with a fake GPU backend; only the
Electron smoke is evidence of actual WebGL drawing. The default desktop build
does not include this entry or test geometry.

WM-R02A appends real GLB and external-resource glTF checks after all original R01
assertions. Generated fixture provenance is in `fixtures/README.md`. Manual loading:
select `pyramid.glb`, or select `pyramid.gltf`, `geometry.bin`, and `color.png`
together. The input reads File bytes only; model references cannot access disk or
network. The loaded pyramid retains its original transform; focus is display-only.
Screenshots `model-glb.png` and `model-gltf.png` show parsed geometry, not the R01
procedural scene. Their TEST_ONLY page header is shared with the original harness.

WM-R02B-1 appends actual R16 elevation geometry and coexistence checks after all
R01/R02A smoke assertions. For manual terrain loading, select
`terrain-fixtures/hills-basin.json` AND `hills-basin.r16` together in the terrain
file input. Focus Terrain uses actual bounds; Unload Terrain preserves the model.
Select `fixtures/pyramid.glb` in the model input to preview both in one Scene.
Use left drag/right drag/wheel for orbit/pan/zoom. The default R01 reference scene
is retained for manual use; automated terrain checks mount an empty preview host.

Evidence: `terrain-elevation.png`, `terrain-overview.png`, `terrain-with-glb.png`,
`terrain-with-gltf.png`, `terrain-context-restored.png`. All files/userData/logs
write only to the current phase directory above. These are original TEST_ONLY
numeric elevations; no surveyed world terrain or production binding is claimed.

The PNG extension retains all 32 previous smoke checks. It decodes real PNG8 and
PNG16 files, compares all 825 pixels of each with `png-fixtures/truth.json`, draws
both as nonflat terrain, validates placed vertex bounds/focus, real GLB coexistence,
mouse controls, invalid/corrupt input rejection, repeated replacement and teardown.
Screenshots: `png8-terrain.png`, `png16-placed-terrain.png`,
`png16-terrain-glb-coexist.png`. For manual PNG preview, select `hills-16.png` and
`preview-16.json` together in the TEST_ONLY PNG input; use Focus Terrain. The
explicit metadata states local height calibration, unequal horizontal spacing,
source origin/row direction, scale/rotation/translation and display rebasing.
Use the matching `preview-8.json` for PNG8. No calibration is persisted.

Regenerate the original CC0 files with
`node apps/desktop/tests/world-map-3d/png-fixtures/generate.mjs` from repository root.
The numerical hills/basin/peak are synthetic TEST_ONLY data, not surveyed terrain.
PNG16 first samples are `[0,1,255,256,257,32767,32768,65534,65535]`; every sample
is listed in truth.json. Rows cycle through filters None/Sub/Up/Average/Paeth and
both files contain two IDAT chunks. No commercial or downloaded model/terrain is used.

## Formal production-contract E2E (TEST_ONLY entry, actual business pipeline)

From the integration worktree root, after the existing frozen install and build:

```powershell
pnpm native:electron
node apps/desktop/tests/world-map-3d/production-smoke.mjs
pnpm native:node
```

Native ABI switches affect this worktree's independent dependencies only. Run Node
tests before switching to Electron, or restore Node ABI before further native tests.
The runner builds production.html, boots the unmodified production Main/Preload,
selects the real main application document (not a ComfyUI auxiliary view), then
navigates that same trusted sandboxed window to the independent entry.

Only dialog outcomes are injected for ordinary operations. Projects, assets,
bindings, recipe authoring, Normalize, historical reads, byte reads, read-only and
reopen all use actual approved APIs. No prebuilt grid or mock success is accepted.
Negative file/record fault injection is performed by the driver on a disposable,
closed, phase-local test project, never by Renderer path/SQL access. The generated
test project intentionally ends with a missing old Placement snapshot; it is a
fault fixture, not a production seed or historical repair operation.

Output, runtime userData/projects, screenshots, 49-call identity trace and result
JSON live under `.tmp/3d-worldmap/wm-r02b-2b-production-binding/`. Screenshots include
production-png8-v1, production-png16-v2 and production-png8-glb-coexist (canvas crop
plus full window with state). The runner validates actual sampled bounds, camera
focus, version restore after live changes, selection races, project lifecycle,
permissions, corrupt files, gone exact versions and missing snapshots. Retired
renderers must have no geometry/texture/RAF left. This does not measure exact driver
VRAM and does not create a public M14 view or lossless B14 package.
