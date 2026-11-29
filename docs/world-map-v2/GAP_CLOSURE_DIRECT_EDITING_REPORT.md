# Gap-closure direct editing evidence

Source implementation commit: 07ac4addc28e3d537b6add4a9ebff39b6302cbdb.
Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
The controls remain an isolated development workbench. No Open Design
`workstation.html`, M14 page or V1 interface was modified.

## Implemented interaction

`DirectSceneController` owns ephemeral CREATE/MOVE/VERTEX preview state. Its
constructor takes the existing `WorldMapDocumentSession` and invalidation callback.
Both views provide authoritative East/North coordinates. `start`, `handlePointer`,
`finish`, `cancel`, `select`, `beginMove`, `beginVertexDrag`, `insertVertex`,
`removeVertex`, `updateProperties`, `construct` and `state` form the public API.

- ROAD and RIVER: click custom control points; moving preview cursor; finish by
  button/Enter; select and drag vertices or objects; insert/remove points; width,
  supported geometry/transform controls and real curved/world-scale path length.
- LAKE and BUILDING: draw polygon vertices, drag draft handles before confirmation,
  reject invalid/self-crossing geometry, then edit the accepted footprint later.
- Construction: NONE is non-destructive; explicit GRADE/CARVE reuses the existing
  terrain construction planner. An existing road/water object can be switched
  between fixed construction height and terrain-following. Scene and terrain
  changes commit through one session restore and undo atomically.
- Buildings retain the existing procedural mass/interior builder. Building/floor/
  room selection exposes cutaway and restore-full-view controls. Rooms and
  furniture use verified inverse parent transforms; descendants are not scaled
  twice. Furniture can be placed and dragged; numeric Up/rotation/scale controls
  remain available in the semantic panel.
- The existing floor-count panel preserves retained floor IDs and requires the
  explicit upper-floor deletion checkbox. Existing physical road templates remain
  available. No V1 navigation route becomes a physical road automatically.
- Optional simple metric grid snapping, selected handles, invalid-operation output,
  locked/hidden ancestor rejection and development read-only rejection are wired.

`DirectSelectionController` owns ephemeral RECT/POLYGON export selection. Rectangle
release confirms; polygons use Finish. Accepted vertices can be dragged, inserted
or removed. Its state reports included object IDs, whole retained building trees,
and preview footprints using the existing clipping geometry. The selection is
copied to the existing exporter control; no alternate exporter was built.

Two verified export defects were corrected narrowly: custom off-center polygons
used width/depth placeholders for intersection, and rotated boxes used unrotated
footprints. Both preview and export now use the same transformed footprint.
Lake surfaces are clipped to the selected region. Roads/rivers and terrain remain
clipped; intersecting buildings retain their hierarchy whole. Independent OBJ,
GLB and glTF parsers remain enabled.

## Integrity and lifecycle

Pointer previews do not call persistence. One confirmed drawing or completed drag
is one validated reversible operation. Escape, pointer cancel, blur, hidden document,
context interruption and mode/session changes discard unfinished previews. Invalid
geometry does not partially mutate the scene or terrain. Epoch/revision checks
reject stale gestures. Both projections invalidate from the same session receipt.
Manual Save remains separate, and saved revisions remain immutable.

3D input uses the existing current-authority triangle ray traversal, with ENU to
East/Up/−North conversion. The paging mode adds an asynchronous owner-page ray
traversal; it never persists a stale GPU intersection. The direct semantic mode
uses horizontal terrain intersections for interior coordinates, then transforms
to the selected parent. Architectural floor-plane/face picking and BIM/CAD
constraints are not claimed.

## Tests and actual runtime

Focused behavioral tests include `direct-scene-controller.test.ts`,
`direct-preview-editing.test.ts`, `direct-selection-controller.test.ts`, existing
building/hierarchy tests and independent export parser tests. The final combined
desktop gate contains517 passing tests, zero failures/skips, exit0. Core594 and
database100 passing regressions retain project isolation, exact history, V1
compatibility, assets and immutable saved resources.

Actual standalone reproduction from the isolated worktree root:

```powershell
node scripts/world-map-v2-workbench.mjs --build-only
node scripts/world-map-v2-gap-direct-runtime.mjs
```

The runtime command exits0: **36 checks, six screenshots, no renderer exceptions**.
It uses actual mouse/keyboard input for 2D roads and vertex manipulation, existing
road grading/following, 3D river carving and exact atomic undo, 2D lake drawing,
3D building polygons and pre-confirmation handle dragging, local room geometry,
furniture movement, cutaway, Escape/blur/read-only/invalid-polygon rejection,
rectangle and 3D polygon export selection, real OBJ publication, explicit Save,
process termination/restart and exact reload of custom scene geometry.

Evidence: `.tmp/gap/direct-runtime/results.json` and PNG files in the same folder.
The blur case dispatches a real browser blur event; OS focus switching itself is
not automated. The retained Electron regression additionally exercises actual
save/close/open workflows. Browser renderer integration tests cover WebGL loss/
recovery, mode interruption, remount, brushes and shared revisions.

## Remaining limits and external dependencies

Single-object interaction is implemented; advanced multi-selection and CAD/BIM
operations are outside this engineering surface. Final gestures, colors, layout,
camera tuning and production permission controls require Open Design/Claude work.
The engineering read-only checkbox does not replace authenticated production
authorization. No final visual acceptance is asserted.

Direct semantic editing uses the standard in-memory document session. Its live
promotion into the asynchronous terrain paging mode is not implemented. The
terrain-only paging import rejects scene-bearing snapshots to prevent silent
loss. That remaining combined-editor limitation is described in the streaming
report and keeps overall engineering acceptance PARTIAL.

There is no live generation provider, production merge, new production UI entry,
real-project migration or automatic save in these interactions.
