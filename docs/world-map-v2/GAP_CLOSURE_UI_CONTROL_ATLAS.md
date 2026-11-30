# Gap-closure engineering control/API atlas

Source implementation commit: 07ac4addc28e3d537b6add4a9ebff39b6302cbdb.
Implementation root: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.
This supplements [the unified interface atlas](UNIFIED_WORLD_INTERFACE_ATLAS.md). It describes actual
standalone capabilities, not production-connected prototype controls.

## Direct editing control mapping

The existing engineering entry remains
`apps/desktop/src/renderer/world-map-v2/dev/index.html`. `direct-panel.ts` mounts
`#direct-tools`; both existing canvases feed the same controller and session.
`direct-overlay.ts` draws disposable handles; `dev/map-pointers.ts` owns DOM input.

| Actual development control                           | Public operation / meaning                                                       |
| ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| `tool` + `start`                                     | `scene.start(ROAD/RIVER/LAKE/BUILDING/ROOM/FURNITURE, options)`                  |
| Canvas click                                         | `handlePointer({type:'DOWN',pointerId,point})`; ENU world coordinates            |
| Preview/accepted handle drag                         | DOWN/MOVE/UP with `vertexIndex`; confirmation commits                            |
| `finish`, Enter                                      | `scene.finish()` or `selection.finish()`                                         |
| `cancel`, Escape, blur                               | `cancel()`; no partial document mutation                                         |
| `select`, `object`, `choose`                         | `scene.select(id)`, shared SceneEditor/Projection selection                      |
| Object drag                                          | `beginMove` plus pointer MOVE/UP; one history entry                              |
| `vertex`, `insert`, `remove`                         | `insertVertex(index,worldPoint)` /`removeVertex(index)`                          |
| `width`, `height`, `rotation`, `scale`, `properties` | `updateProperties(...)`; validation before commit                                |
| `construction`, `depth`, `construct`                 | `construct(NONE/GRADE/CARVE,depth)` on existing road/water; atomic terrain+scene |
| `floors`                                             | Initial building interior count; later changes use existing building panel       |
| `cutaway`, `full`                                    | Selected building/floor projection cutaway; restore full view                    |
| `grid`                                               | Simple world-coordinate metric snapping, zero disables                           |
| `readonly`                                           | Development rejection flag, not production permission authority                  |
| `EXPORT_RECT` /`EXPORT_POLYGON`                      | Ephemeral selection; existing exporter receives confirmed world polygon          |

Controller state includes mode, selected ID/vertex, detached points/handles,
preview object, cursor, true path length and error. Construction options are
`construction`, `depth`, `floors`, `parentId`. Room creation requires an editable
floor; furniture requires a room. Selected parent transforms are inverted exactly
once. Existing scene controls still expose Up, anchor mode, curved paths, stable
floor count, explicit upper-floor deletion confirmation and road templates.

Export selection state additionally includes `includedObjectIds`,
`retainedBuildingIds`, and footprints with `retainedWhole`. Confirmed selection
populates `#portability-controls [data-id=selection]`. GLB/glTF/OBJ continue through
the established exporter, artifact publisher and independent parsers. LOCAL and
GLOBAL coordinates, geometry-only/merged output and material limitations remain
the existing exporter contract.

## Paging contracts and controls

Core: `AsyncPagedTerrain`, `AsyncTerrainStore`, `AsyncTerrainScope`,
`AsyncTerrainManifest`, `AsyncTerrainPage`, `AsyncTerrainPageWrite` are exported by
`@hairuibo/world-map-core`. Scope is four UUIDs: project/map/document/sessionEpoch.
The terrain-only core validates data contracts with `TerrainV2Result`; asynchronous
storage/cancellation/quota failures reject with explicit error names.

Reader addition: `{status:'PENDING',pageId}`. Consumers must distinguish it from
NO_DATA, OUTSIDE and VALID zero. `sampleHeight` retains triangle interpolation;
ordinary synchronous `snapshotTile` rejects pending pages. `snapshotPagedTile`
streams owner blocks for its exact derivative halo. `pagedRayHit` loads current
samples during ray traversal and rejects stale/canceled work.

`PagedDocumentSession` owns its document privately and exposes a frozen reader.
Actual methods: `token`, `state`, `attachSavedHead`, `apply`, `history`, `save`,
`loadSaved`, `close`. Session-local sample history survives residency changes.
Raw core structural mutation is dirty/incompatible and cannot silently Save.
There is no paged scene promotion or structural-expansion undo facade yet.

The `paged-project` button enters an explicit larger terrain-only mode using the
same two canvases. `resume-paged` resumes the last temporary scope. `#paging-tools`
has tile load, temporary flush/release, numeric edit, undo/redo and explicit Save.
`coverage=SELECTED_TILE_ONLY` declares incomplete global display coverage. A view
is current only when both selected-tile tags match the same draft revision.

Development inspection surfaces:

- `window.worldMapV2`: standard workbench state, direct controllers, numeric and
  existing generation/persistence inspection. Not a production application API.
- `window.worldMapV2OpenPaged(input?,epoch?,reopen?)`: explicit isolated switch.
- `window.worldMapV2Paged`: state/session, numeric, loadTile, sample, project, save,
  loadSaved, flush/release and scope/input metadata. No raw writable document.

## Actual standalone IPC

The sandboxed preload exposes `worldMapV2Storage.paging(input)`, backed by
`wmv2:paging` in **standalone Main only**. Authentication reuses the existing
trusted main-frame sender and `wmv2:connect` capability. Requests accept precisely:

| Kind          | Fields besides kind/sessionEpoch                                         |
| ------------- | ------------------------------------------------------------------------ |
| READ_MANIFEST | none                                                                     |
| LOAD          | descriptor `{id,hash,version,byteLength}` matching current Main manifest |
| COMMIT        | expected storage generation, next generation, pages, optional metadata   |
| RECOVER       | none                                                                     |

No root, filename or arbitrary path is accepted. Main grants are generation-bound.
Eight persisted draft scopes ×64 MiB are permitted in the isolated profile;
per-document sample/page/resident/queue/history budgets are separate. The Main
implementation assumes one writer process. Paging is temporary recovery data,
never a successful Save acknowledgement. Manual Save still uses the existing
immutable revision service. Production Main registration is **not implemented**.

## Integration work still required

- Map approved Open Design controls to these validated methods in the single final
  `workstation.html` deliverable. That file was not changed here.
- Establish production Main grants from actual project repositories and permission
  services, not the standalone fixture's development scope issuer.
- Implement scene-bearing session promotion, semantic overlays in the live paged
  mode, and paged structural undo before claiming a unified large-world semantic
  workstation. Keep exact saved scene/asset identities during that work.
- Supply final gesture/camera/visual specifications and actual visual comparison.
- Live generation credentials/provider integration remain NOT_CONFIGURED. Retain
  the offline ScenePlan validation/execution boundary; do not modify Director Core.
- Claude production integration, migrations and main/M14 merge require separate
  authorization. No interface in this document authorizes those actions.

Validation and reproducible commands: see the final report and the performance,
streaming and direct-editing reports in this directory. Actual Electron captures
live under `.tmp/gap/{direct-runtime,paging-runtime,performance}`.
