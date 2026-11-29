# CR-07 — 2D editor, 3D editor, hierarchy and primitive geometry (implementation report)

## 1. One draft, two views

`renderer/world-map-spatial/spatialDraftStore.ts` is the only editable copy of the scene of the active map. Both editors read and write it through pure operations from `@hairuibo/shared-types` (`moveWorld`, `rotateWorld`, `setSpatialSize`, `reparentSpatialObject`, `deleteSpatialSubtree`, …); every operation validates and returns `{ok}` / issue, so an invalid edit is refused in one place.

- **Explicit Save.** Editing only changes the draft (`dirty` indicator in the panel). `Save` sends the whole scene with the revision it was loaded at; `Discard` restores the last loaded/saved scene and sends nothing. Places/routes keep their existing autosave workflow; the panel states the difference.
- **Isolation.** Loads and saves are epoch-guarded (a late reply for an old identity is dropped); the draft is keyed by project + map. Navigating away or switching map/project **parks** an unsaved draft in memory (never saves, never discards, never shows it under another identity) and restores it on return; a read-only project drops the parked draft visibly.
- **Read-only.** All mutating operations refuse with an explicit error; the panel disables its controls; the 3D editor reports selection only.
- **Conflict.** A revision mismatch keeps the draft, shows the error and offers “reload from saved scene”.
- Tests: `spatialDraftStore.test.ts` (19), `SpatialEditor2D.test.tsx` (14), `SpatialEditor3D.test.tsx` (7).

## 2. 2D editor (`SpatialLayer.tsx`, `SpatialPanel.tsx`, `MapCanvas`)

Footprints are drawn in the existing SVG map canvas (rotated rectangles, river polylines), nested objects draw in hierarchy order. Tools: select/move (drag, world x/y only), rotate (drag around the origin, world yaw, Shift = 15°), scale (drag, footprint size). A 2D edit changes only the components it owns: **z, pitch, roll and height are never touched** (S03 verifies this with real drags). The panel provides create (map-level kinds, and “add child” with the allowed child kind), hierarchy list, inspector (local position/rotation/size, world pose read-out, parent selector listing only valid parents with “keep world position”, shape, colour, river points), delete with subtree confirmation. A refused number goes back to its previous value.

## 3. 3D editor (`world-map-3d/spatial-layer.ts`, `spatial-interaction.ts`, host binding)

No second engine: the layer lives inside the existing `WorldMapRenderer` scene (one `Group`), driven by the draft through `SpatialHostBinding` (`PreviewHost` option, `spatial3dBridge.ts` translates the draft into composed world transforms).

- **Frames.** Objects are stored in the map frame (x east, y north, z up). The layer converts with the same display origin as the terrain (display = (x−E0, z−H0, N0−y)); without terrain the origin is zero and the camera frames the objects once. Rotations are intrinsic Z-X-Y, rigid (resize changes size, never children).
- **Picking.** Raycast; the most specific hierarchy depth wins (a chair inside a translucent room inside a building is selectable), selection outline (non-pickable) follows the object.
- **Interaction** (capture-phase listener on the host element, **registered after the CR-06c session guard** and skipping events the guard already held back): a press on an object is consumed (OrbitControls never sees it); empty space is left to orbit/pan and a short click clears the selection. Select tool: drag on the horizontal plane through the object, `Ctrl` = lift (elevation only); rotate tool: world yaw (Shift 15°); scale tool: footprint (Shift = height). The engine only reports map-frame intents; the draft validates and re-renders.
- **Fail-closed session.** The host makes the editor non-editable while the session is gated/unverified; recreation re-attaches the editor after the guard; dispose unsubscribes and releases every spatial resource.
- **Context loss.** `releaseGpu()` (B2 path) disposes the GPU side of the layer and keeps the objects; after restoration they draw and pick again (unit, host and real-WebGL tests).
- **Terrain.** Scene objects and terrain share one frame; terrain is never edited (`terrainEditing3d` stays NOT_IMPLEMENTED); the CR-06c read-only terrain behaviours (historical versions, exact-byte AssetVersion, lazy chunk, CSP) are unchanged (CR-06c E2E re-run, §5 of the E2E evidence).
- Tests: `world-map-3d/spatial.test.ts` (19), `world-map-3d-host/previewHost.spatial.test.ts` (10).

## 4. Hierarchy and primitive geometry

Hierarchy: WorldMap > Building > Floor > Room > Furniture; mountains, rivers and obstacles at map level. Rules in `SPATIAL_PARENT_RULES`; cycles, depth > 4, cross-project and kind violations are refused in the shared model, the store and Main. Moving a parent moves its subtree (children keep local transforms; S07).

Primitive set: `BOX`, `CYLINDER`, `CONE`, `ROOM_SHELL` (four walls, inspectable inside), `PATH` ribbon for rivers. Unit geometries are shared; per-object materials and ribbon geometries are disposed on removal/change (S16 counts real WebGL buffers/VAOs: they return to the baseline). Defaults: obstacle = box, mountain = cone, building/floor = box, room = shell, furniture = box.

Rooms hold furniture; furniture can only be created inside a room; the interior is inspectable in 3D (S04–S06).

## 5. Future representation (Phase I)

`representation` is replaceable without recreating the object: `PRIMITIVE | PATH | ASSET_MODEL { assetId, assetVersionId, fallbackShape, color }`. The model type is **contract-only**: it is persisted, validated against the project’s assets, remapped by project clone/import and drawn as its fallback shape (the inspector says the model loader is coming later); loading must go through CR-01 exact bytes when implemented. S18 swaps primitive → model → primitive keeping id, name, parent and transform.

## 6. Limitations (explicit)

- No GLB/GLTF rendering for scene objects yet (contract only); no snapping/grid; no multi-select; no undo/redo for spatial edits (Discard returns to the saved scene); camera cannot be set top-down from the UI except by orbiting.
- The 3D tab label remains “3D 预览（只读）” (pinned CR-06b/c wording and M14 UI scope): the terrain preview is read-only, the scene objects in it are editable and the panel says so. Final UI wording belongs to M14.
- 2D footprints approximate rotated/tilted objects by their yaw-rotated plan rectangle.
- Portable map packages do not carry spatial objects (see the CR-04 assessment).
