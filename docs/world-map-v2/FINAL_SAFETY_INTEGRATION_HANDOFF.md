# Final safety integration candidate

Verified source candidate: `6cdd435ae82be5e6523723d005c34af6758c657b`.
Branch `codex/worldmap-v2-final-safety`, isolated worktree
`D:/hairuibo-worktrees/hairuibo-worldmap-v2-final-safety`.
This supplements the prior unified atlas; earlier reports remain historical evidence.
It does not authorize production integration or approve Open Design visuals.

## Source checkpoint and promotion

`WorldSessionTransfer` remains the business handoff contract. It includes current
and acknowledged saved snapshots, exact terrain/validity bytes and scene/assets,
saved revision, session identity/epoch, captured draft revision, dirty state,
invalidation and supported mixed undo/redo. The recovery boundary now rejects
malformed patches, invalid dirty sets, wrong scopes and unresolved Save state.

`unified-resources.ts` provides a bounded transport envelope over this existing
contract. Typed arrays become exact hashed chunk references. Equal byte buffers
are shared on reassembly; signed zero survives JSON transport. It is not a second
editable terrain format or a new MapRevision schema.

`unified-promotion.ts` exports:

- `promoteWorldSession(source, token, store, host, signal?, hooks?)`.
- `readPromotionCheckpoint(scope, store, signal?)`: read-only, fully validated
  source transfer; no terrain publication or ownership change.
- `recoverPromotion(scope, store, host, signal?, hooks?)`: restore the last valid
  checkpoint into a verified paged session, or adopt its matching committed seed.
- `cleanupPromotionRecovery(scope, store, signal?)`: explicit cleanup after a
  complete recovery head with an acknowledged saved revision and no pending Save.
- `abandonPreparingPromotion(scope, store, expectedOperationId, signal?)`: explicit
  abandonment only with no terrain head, no complete checkpoint/fallback, matching
  PREPARING operation. Complete recoverable source content blocks abandonment.

The source is locked before capture and stays intact until the replacement is
verified. A lost seed acknowledgement can be retried against the identical source;
changed source/history or a newer head fails closed. No promotion creates a saved
MapRevision. The normal in-memory editor and paged semantic editor remain reused.

## Durable state machine

`PREPARING → SOURCE_CHECKPOINT_READY → PAGED_SEED_PUBLISHING →
PAGED_SEED_COMMITTED → PROMOTION_ACKNOWLEDGED → CLEANUP_ELIGIBLE`.

The separate journal has a monotonically increasing CAS generation and operation
UUID. Its PREPARING payload already locates planned checkpoint resources; uploaded
resources are durably pinned. If all checkpoint bytes published before READY was
acknowledged, recovery validates and completes that checkpoint. Incomplete recapture
retains a prior complete fallback and its roots. READY and subsequent payloads are
immutable within one operation. A live retry can supersede only an incomplete
precommit operation while preserving its old roots.

An incomplete terrain seed is discarded only through its own guarded maintenance,
then regenerated from the verified source. A complete head must match exact source
identity/content/revision before adoption. Retrying cannot roll back later edits.
Null journal values are durable tombstones; generations never reset after cleanup.

The complete source checkpoint includes its captured gesture history. Recovery via
that checkpoint can restore those exact stacks. Ordinary later draft restart still
uses the existing SESSION_LOCAL gesture-history policy; later gestures are not
invented from operation names. Immutable saved history remains independently durable.

Before any complete checkpoint exists, process death can only recover a prior valid
checkpoint or saved revision; bytes never durably written cannot be reconstructed.
That boundary is reported explicitly, with no fabricated zero samples.

## Actual Main/preload/renderer interface inventory

Portable `AsyncTerrainStore.resources` has four asynchronous scoped operations:

```ts
put(scope, bytes, signal?)                  // -> { hash, byteLength }
load(scope, descriptor, signal?)            // -> exact Uint8Array
readJournal(scope, signal?)                 // -> journal | null
commitJournal(scope, expected, value, signal?) // -> journal, including tombstone
```

The existing sandboxed `wmv2:paging` bridge adds actual request kinds:

| Kind           | Fields in addition to kind/sessionEpoch                               |
| -------------- | --------------------------------------------------------------------- |
| RESOURCE_PUT   | bytes                                                                 |
| RESOURCE_LOAD  | descriptor                                                            |
| JOURNAL_READ   | none                                                                  |
| JOURNAL_COMMIT | expected, value                                                       |
| MAINTAIN       | maintenance; optional releaseUploadPins and expectedJournalGeneration |

Existing COMMIT/LOAD/READ_MANIFEST/RECOVER remain. Main whitelists request fields,
supplies all filesystem paths, grants exact scope/epoch and revokes stale grants.
Resource reads require a matching current-head, journal or upload-pin reference.
Shared root queues serialize disk writes, manifest publication and GC. Files use
bounded reads, SHA-256, safe plain-file/root checks, file fsync and atomic rename.
Cancellation after acknowledged publication does not pretend to undo the commit.

Renderer `pagingAdapter` wires those real operations. `UnifiedWorldSession` accepts
optional `recoveryResources: {scope, resources}`; its `recover` accepts that context
too. Large scene recovery uses envelope version 2 and descriptor roots in
`metadata.extension.resourceRoots`. Legacy version 1 remains bounded and readable.
Promotion requires the resource capability; unsupported hosts fail explicitly.

The existing development entry adds `worldMapV2InspectPromotionRecovery()` and
records its recovery locator before any checkpoint writes. Resume chooses checkpoint
recovery for incomplete/unacknowledged promotion, and normal draft recovery for
later committed editing. `cleanupTemporary()` flushes the active draft before explicit
recovery cleanup. These are development inspection/control APIs, not production IPC.

## Limits and cleanup ownership

| Resource                     | Bound                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| Immutable chunk              | 1–262,144 bytes; SHA-256 and exact length                                                   |
| Chunk descriptors/references | 4,096; duplicate roots and invalid counts reject                                            |
| Recovery materialization     | 64 MiB of distinct reassembled buffers plus wire; symmetric preparation/read bounds         |
| Standalone temporary disk    | Existing 64 MiB per scope, including terrain, chunks, journals, pins and staging            |
| Persisted temporary scopes   | Existing eight                                                                              |
| Journal / terrain manifest   | Existing 1 MiB each                                                                         |
| Scene assets                 | Existing 16 MiB each /32 MiB total /64 assets; model import has its existing narrower guard |
| Source mixed history         | Existing 32 MiB /65,536 patch samples                                                       |
| Terrain/display/history      | Existing authoritative sample, residency, viewport and export guards unchanged              |

Operations stream chunks sequentially. A valid scene can still exceed the combined
checkpoint/history/disk budgets and be rejected safely before ownership transfer.
This is bounded larger-asset support, not unrestricted asset size or disk space.

GC keeps current page heads, recovery roots, checkpoint roots, upload pins and
explicitly retained manifests. Pins have journal-generation fences; releases require
an appropriate tombstone generation, retain newer uploads, and verify retained
resources before deletion. The workbench serializes editing/flush/cleanup through
its session operation queue. Production must preserve this one-owner scheduling
contract; arbitrary concurrent publishers must not share a session grant.

Only proven unreachable temporary files are collected. Saved RevisionStore resources
have another root and are never traversed. Ordinary display eviction does not GC
history. A missing/corrupt retained dependency fails closed rather than being pruned.

## Production responsibilities, migration and backup

Claude must later provide authenticated project capabilities, permission checks,
read-only enforcement, one active document owner, Main/preload route registration,
shutdown/recovery discovery and storage quotas in the actual host. Standalone
`connect` intentionally accepts disposable test identities; copying that grant policy
into production would be incorrect. Production multi-process locking remains pending.

No SQLite migration is required here and no real user project database was opened.
Existing version 1 temporary recovery remains readable; new chunked/journal resources
require coordinated Main and Renderer rollout. Old binaries reject unfamiliar draft
root contents rather than silently treating them as valid. Do not downgrade while a
new-format recovery operation is pending. Keep a consistent backup of saved SQLite
data and its immutable resource directory before future host migration; keep owned
temporary recovery directories intact until verified adoption or explicit cleanup.
Never clean user history to free a temporary paging quota.

Windows file fsync/rename supports the tested process-crash model. Physical power
loss, directory-fsync guarantees on Windows and hostile multi-process writers are not
claimed. These host contracts remain separate from standalone integrity acceptance.

## Open Design mapping and final freeze

Promote, Resume, manual Save and explicit temporary cleanup retain their engineering
controls. New connected states are preparing/ready/publishing/committed/recovered,
quota failure, checkpoint still required, missing/corrupt resource and stale operation.
Open Design owns final wording, progress/error placement, gestures and visuals in
the single final `workstation.html`. No production layout or extra final HTML entry
was added. The old UI variants are not new production targets.

The candidate freezes standalone feature development after safety verification.
Performance remains a separately measured PARTIAL gate when above 100 ms. Live
provider remains NOT_CONFIGURED; Director Core is untouched. Production integration,
Open Design approval, merge, push, release and deployment remain pending/unauthorized.
