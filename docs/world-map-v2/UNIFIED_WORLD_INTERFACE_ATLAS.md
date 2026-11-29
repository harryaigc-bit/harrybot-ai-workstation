# Unified WorldMap engineering interface atlas

Source: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`.
All paths are relative to the isolated gap-closure worktree. This supplements the
Claude atlas and Open Design gap list. It authorizes no production integration.

## Actual session APIs

`apps/desktop/src/renderer/world-map-v2/unified-world-session.ts`:

- `token()`, `state()`, detached `scene()`, frozen `terrain` reader.
- `apply(token, TerrainCommand, signal?)`, `brush(token,path,settings,signal?)`:
  asynchronous authoritative patch edits with one history entry.
- `snapshot(signal?)`: complete detached terrain+scene+assets, bounded materialization.
- `restore(token,snapshot,signal?)`: validated atomic complete/structural proposal.
- `history(undo,signal?)`: shared terrain/scene/structural undo or redo.
- `save(signal?)`, `loadSaved(revision?)`, `matchesSaved()`.
- `flush(signal?)`: temporary recovery only; `close(discard?)`, immediate `dispose()`.
- `recover(document,host)`: verified scene recovery and pending Save reconciliation.

`authorityForWorkbench()` is an internal ownership handoff, deliberately absent from
the window inspection API. It is not permission for pointer handlers to mutate raw
samples. `state` exposes busy/closed/dirty, saved head, retryPending, recoveryWarning,
undo/redo depths, invalidation, residency/backing counts and storage generation.

`unified-operations.ts` exports `proposeWorld`, `brushWorld`, `sceneWorldCommand`,
`precisionWorld('SLOPE'|'CONTROLS',options)`, `restoreHistoricalWorld(revision,selection?)`
and `expandWorld(bounds)`. All take the session and captured token where applicable;
they reuse the existing construction/precision/selective-history contracts.

`document-session.ts` adds `beginPromotion`, `exportTransfer`, `cancelPromotion` and
`finishPromotion`; `session-transfer.ts` defines `WorldSessionTransfer` and its validator.
`unified-promotion.ts` exports `promoteWorldSession(source,token,store,host,signal?)`.
Pending Save, incompatible assets/history or allocation/storage failures block safely.

Core `AsyncPagedTerrain` adds `publishSnapshot`, `publishExtension`, `extension`,
`elevationRange` and bounded exact `readWindow`. Initial seed options accept revision
and extension. Projections use `snapshotPagedTile`, not full document snapshots.

## Actual viewport APIs

`UnifiedViewport(document,execute,publish,tokenProvider)` exposes `setCoverage`,
`invalidate(dirty?)`, `markApplied(view,tag)`, `state`, `waitForIdle`, `setContours`,
`contextLost`, `dispose`, and read-only derived `tiles`. State includes requested and
displayed IDs, loading/current, per-view applied tags, stale count and bounded job
timings. `viewportVisibleTileIds` and `cameraVisibleTileIds` return geometric coverage;
`unifiedWorldCoverage` applies the 16-tile budget and reports overflow explicitly.

`prepareSceneReader(document,scene,token,signal?)` creates a bounded read-only exact
attachment reader. `planPagedBrush` returns a proposal only. Neither writes business
state. Session disposal cancels unavailable-page commands; stale results cannot target
another map. Direct/controller previews use explicit prepare/queue/commit transitions.

## Engineering control mapping for Open Design and Claude

| Implemented standalone control                    | Real boundary                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| Promote current world                             | Save-pending gate → source lock → exact transfer → atomic published paged draft  |
| New unified world                                 | Main-owned scoped temporary pages plus semantic layers, saved head 0             |
| Resume unified temporary world                    | Verified paging manifest/scene payload, distinct from saved Open                 |
| 2D pan/wheel and E/N/span navigation              | Display bounds → coverage loading; never expansion                               |
| 3D provisional orbit/zoom                         | Frustum → coverage loading; no terrain command                                   |
| Edit brush / Numeric                              | Await authority → one reversible patch; radius/strength remain existing controls |
| Direct paths/polygons, handles, properties        | Existing direct controllers through async planning port                          |
| Road grading / river-lake carving                 | Existing validated combined proposal → one complete publication/history action   |
| Floors/rooms/furniture/cutaway                    | Existing semantic panel and validated parent-local hierarchy                     |
| Slope/control points                              | Existing precision panel, awaited proposal and explicit Accept                   |
| Undo/Redo                                         | One mixed session history, including structural bounds                           |
| Save / list / restore saved current or historical | Existing immutable RevisionStore; explicit Save only                             |
| Flush / release resident pages                    | Temporary recovery and cache residency, no Save acknowledgement                  |
| Clean unreachable temporary pages                 | Authenticated CAS maintenance; current/saved resources retained                  |
| Export-region rectangle/polygon/handles           | Existing direct selection fills portability region field                         |
| Native package/templates and GLB/glTF/OBJ         | Existing portability panel now accepts async complete snapshots                  |

Buttons/inputs disable while asynchronous direct preparation is pending. Escape/blur/
pointercancel cancel previews or loading gestures. A queued proposal is not displayed
as committed until publication updates the shared revision. Asynchronous failure is
reported immediately. Camera gestures/colors/layout are provisional engineering UI.

The existing development entry is unchanged:
`apps/desktop/src/renderer/world-map-v2/dev/index.html`. No competing production HTML
entry was added. `workstation.html` was not modified.

## Development-only inspection surface

Actual globals: `worldMapV2PromoteUnified()`, `worldMapV2OpenUnified(input?,recovery?)`,
`worldMapV2ResumeUnified()`, and `worldMapV2Unified` (also the active `worldMapV2` alias).
The unified API exposes state, read-only session facade, async numeric/brush/sceneCommand,
precision, expand, snapshot/restore, history, Save/loadSaved/restoreHistory, sample,
flush/release/cleanupTemporary, scope, viewport, project, sceneInitialize/sceneCreate,
waitForIdle, lose/restoreContext and dispose. Samples are asynchronous in unified mode.
Readouts must await them; never reuse the synchronous normal-session call convention.

## Real standalone IPC and remaining production work

Existing sandboxed preload remains the only storage bridge. `wmv2:paging` adds
`MAINTAIN {sessionEpoch, maintenance:{expectedDraftRevision,retainedManifests?,
discardIncompleteSeed?}}`. Existing LOAD/COMMIT/READ_MANIFEST/RECOVER remain scoped.
No renderer root/path field exists. Manual Save/history and portability use their
existing authenticated Main routes; no invented production IPC is listed here.

Before production connection, Claude must supply real project capability issuance,
single/multi-process ownership, host lifecycle and permission enforcement. Open Design
must map approved controls in its one final `workstation.html`, then validate gestures,
camera/visual specifications and actual comparisons. Live provider stays NOT_CONFIGURED.
Large draft asset chunking, pre-publication crash limits and all resource bounds are
listed in the architecture document. Engineering flags do not approve production UI.
