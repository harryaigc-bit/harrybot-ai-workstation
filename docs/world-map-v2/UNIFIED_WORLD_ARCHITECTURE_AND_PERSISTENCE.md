# Unified WorldMap architecture and persistence

Safety continuation: `6cdd435ae82be5e6523723d005c34af6758c657b` supersedes the
pre-seed checkpoint and inline-asset limitations described in this historical report.
Read [FINAL_SAFETY_INTEGRATION_HANDOFF.md](FINAL_SAFETY_INTEGRATION_HANDOFF.md) for the
durable state machine, bounded chunk recovery, cleanup, actual IPC and host rollout
requirements. The original verified implementation and evidence below are preserved.

Implementation: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`.
Branch `codex/worldmap-v2-unified-world`; isolated worktree
`D:/hairuibo-worktrees/hairuibo-worldmap-v2-gap-closure`.

## One logical document

`UnifiedWorldSession` owns the scene, saved baseline/head and one mixed undo/redo
history. `AsyncPagedTerrain` owns all editable terrain, including unloaded owner
descriptors. A frozen `TerrainReader` exposes sampling; projections never receive
writable authoritative buffers. `SceneSessionPort` lets existing synchronous scene
controllers propose edits through `UnifiedPlanningPort`. Its detached planning
snapshot is disposable, never a second renderer authority or save path.

The identity is project/map/document/session ID/session epoch. Promotion keeps all
five and the existing draft revision. Terrain, scene, combined and structural edits
advance that same revision. Both projections use identity/epoch/revision tags and
separate applied tags; previous coverage remains explicitly loading while newer
coverage is prepared. A camera move changes neither bounds nor business revision.

Snapshot contracts remain terrain2.1/2.2 plus scene2.3. No SQLite schema was added.
ENU meters, Float32 heights, Float64 coordinate arithmetic, unique floor-based
256-cell ownership, positive exterior samples and SW–NE triangles are unchanged.
Unloaded samples are PENDING, separate from NoData, outside and valid zero.

## Promotion and proposals

`WorldMapDocumentSession.beginPromotion(token)` captures a detached validated
`WorldSessionTransfer`: current and acknowledged saved snapshots, saved revision,
mixed undo/redo, invalidation, dirty state, session identity and current revision.
The source locks against editing and Save until cancel or successful handoff.
Pending/lost-ack Save requests block promotion. Exact AssetVersion conflicts in
any transferred history state block it before storage writes. Unsupported history
or recovery-metadata budgets fail explicitly, without dropping history/assets.

`promoteWorldSession` checks scope, encodes scene/assets, seeds bounded owner pages,
constructs the unified session, then disposes the source. Failure unlocks the intact
source. Retrying recognizes only its own incomplete seed and invokes CAS maintenance;
an existing complete draft is never overwritten. A process crash before complete
seed publication leaves an explicitly incomplete draft, which cannot masquerade
as a complete map. Unpublished source samples cannot be reconstructed from a partial
seed: saved revisions remain the fallback, and live-source retry is verified.
Unsaved crash durability is only claimed after complete draft publication/flush.

`AsyncPagedTerrain.publishSnapshot` validates the complete detached proposal before
writing resources. Main publishes immutable pages and one atomic CAS head carrying
the exact page set, bounds, revision and scene recovery extension. Replacement
publication supports shrink as well as expansion; no old off-bounds owners compete.
Failed publication retains the prior active authority. Cancellation is checked
before publication; a successful acknowledged publication is a commit, even if a
late cancellation arrives. No rollback is fabricated after the commit point.

Brushes use `planPagedBrush`: stream exact candidate/SMOOTH halo samples, reuse the
existing spatial brush rule, then load required patch owners and apply once.
Numeric, slope/control-point proposals, physical grading/carving, scene commands,
full and selective history restoration reuse existing validators. Scene-plus-terrain
proposals publish together and enter history as one operation. Returned receipts,
scene data and snapshots do not alias private history. AssetVersion bytes stay
pinned even after an asset is removed and later reintroduced.

## Save and recovery

Temporary draft page publication is not MapRevision Save. Only explicit Save calls
the existing authenticated RevisionStore and checks expected saved head. Before
that request, the temporary extension journals its exact operation ID/head. Lost
acknowledgements reuse the same request; restart reconciles it with Main LIST/LOAD
and exact content, without adopting a newer unrelated session's head. After durable
Save, temporary acknowledgement failure is reported as a recovery warning, not a
false Save failure. New edits are blocked while an unresolved Save needs retry.

Recovery metadata version1 stores session ID, saved revision, scene graph, base64
exact assets and optional Save journal, inside a SHA256-verified payload. Restore
validates graph and bytes before use. Saved snapshots/resources are in the separate
immutable revision store. The new scope-local Main asset guard compares AssetVersion
format/size/chunk hashes against every retained revision before publishing new Save
resources. Removal and re-addition cannot reassign bytes. No schema migration or real
project database is involved.

Sample patches and before/after structural snapshots share one history. Eviction
does not delete it; structural undo can restore exact prior bounds, scene, hierarchy,
assets and validity. Snapshot history reuses equal immutable buffers. Undo stacks
remain session-local, explicitly `undoRecovery=SESSION_LOCAL`; restart restores
temporary content and immutable saved history, not a fabricated pointer-gesture
stack. Recovered drafts without a loaded saved baseline remain conservatively dirty.

## Viewport and derived resources

2D bounds determine exact visible cells. 3D frustum intersection uses a conservative
verified elevation envelope; updates widen it safely, structural publication recomputes
it. At most16 tiles display and 32/192 MiB remain in the derived cache. If actual union
coverage exceeds16, the workbench reports DISPLAY BUDGET and is not CURRENT; users
zoom/pan to a supported viewport. Coverage follows navigation across the larger world,
not one selected tile. Sequential `readWindow`/worker jobs retain one authoritative
page residency policy; the exact one-sample normal/contour halo can span nine owners.
The display window is at most 259² samples and is a disposable copy.

Scene attachment readers stream exact root anchors and path-edge samples separately,
including parent transforms, curved paths and NoData. Up to 65,536 derived scene samples
are retained; unavailable anchors suppress dependent geometry rather than place it at
zero. Both existing semantic renderers use that reader. Geometry/raster buffers with
unchanged identities can be reused after revision retagging. GPU resources are disposed
on topology replacement, teardown and context loss; recovery rebuilds current coverage.

## Bounds and remaining host contract

| Resource                                    | Explicit limit                                     |
| ------------------------------------------- | -------------------------------------------------- |
| Authoritative logical samples / owner pages | 8,388,608 /128                                     |
| Resident owner pages                        | 1–8, default8; 2.5 MiB at 8                        |
| Packed full page buffer                     | 40 MiB maximum, plus bounded validation/IPC copies |
| Pending document operations                 | 32                                                 |
| Numeric/brush candidate samples             | 16,384; patch owners must fit resident capacity    |
| SMOOTH derived halo samples                 | 49,158                                             |
| Transferred snapshot history                | Existing32 MiB /65,536 patch samples               |
| New unified snapshot history                | 64 MiB /65,536 patch samples; equal buffers shared |
| Recovery payload / manifest                 | 512 KiB /1 MiB                                     |
| Standalone temporary disk                   | 64 MiB per scope, eight persisted scopes           |
| Geometry exporter                           | Existing1,000,000-cell guard, unchanged            |

The new64 MiB snapshot-history ceiling accommodates bounded larger-world structural
undo without removing the existing promotion/source guard. It is an explicit memory
ceiling, not total process memory. Large model assets/scene metadata that exceed the
512 KiB encoded recovery payload are currently unsupported for unified promotion and
are rejected before source mutation. External chunked draft assets remain a limitation.

`DraftPageDiskStore.maintain` verifies scope/CAS, ownership, roots, links and every
retained dependency before removing unreachable temporary blobs/staging. Supplied
retained manifests and the current complete head are roots. Explicit incomplete-seed
discard removes that head first and is restart-safe. Saved-history roots are never
traversed. No ordinary cache eviction runs GC. Actual process-crash tests cover
publication and maintenance stages; power-loss/directory-fsync guarantees are not
claimed. Main remains the single writer; production multi-process locking, capability
issuance and host routing require separate Claude integration approval.
