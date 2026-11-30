# Final promotion recovery and asset-safety plan

Baseline: `45aa748658160a60125ca693d946f2d85f83e66b`, containing tested source
`c2d0fa078915f451569652ee32f7b13f3a65bcf4`.
Continuation: `codex/worldmap-v2-final-safety`, isolated worktree
`D:/hairuibo-worktrees/hairuibo-worldmap-v2-final-safety`.

The supplied directive authorizes continuous implementation and verification. This
plan changes only promotion durability and temporary recovery resources. Existing
scene editing, rendering, saved revisions and exporters remain the reused baseline.

## Audit and design decisions

1. Existing `beginPromotion` freezes a detached `WorldSessionTransfer`, including
   current/saved terrain and scene snapshots, saved revision, dirty state and mixed
   history. Reuse this contract, with stricter validation at its recovery boundary.
2. Existing paged seeding publishes incomplete owner-page heads before a final
   complete head. A seed is not a source checkpoint. Publish a separate verified,
   durable source checkpoint before the first seed page.
3. Existing scene recovery embeds assets as base64 in a 512 KiB JSON envelope.
   Keep that bounded legacy reader, and add versioned chunk descriptors backed by
   Main-owned SHA-256 resources. Do not enlarge inline JSON limits.
4. Temporary resource/journal operations share the existing storage root queue,
   trusted scope/epoch, filesystem checks and 64 MiB standalone disk quota. Saved
   RevisionStore files are outside cleanup traversal. No schema migration is needed.

## Implementation batches

| Batch                   | Modules                                                                                | Required result and tests                                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage                 | DraftPageDiskStore/files/types, portable store contracts, PagingService/adapter        | Bounded 256 KiB chunks; hashes/lengths; durable upload pins; scoped CAS promotion journal; cleanup roots; quota/cancellation/concurrency/security and actual process-crash tests                                                       |
| Checkpoint and recovery | transfer validator, checkpoint serializer, promotion, unified metadata/session         | Exact typed-array references into chunks; complete readback before READY; seed resume/committed adoption; live undo/redo and exact source identity; corrupt/missing/oversized/stale/lost-ack tests                                     |
| Standalone acceptance   | existing isolated entry and new runtime script                                         | Native fault injection after checkpoint and partial seed; abrupt process termination; restart exact unsaved scene/terrain/asset recovery; promotion, explicit Save, reopen and safe cleanup with a supported asset larger than 512 KiB |
| Consolidation           | existing relevant regressions, type/lint/format/build, benchmark scripts, handoff docs | Preserve 1,313-test baseline; run coherent focused then cross-module gates; repeat unchanged fixtures without broad optimization; freeze candidate and report actual statuses                                                          |

## Promotion protocol

Persist PREPARING, then complete SOURCE_CHECKPOINT_READY, PAGED_SEED_PUBLISHING,
PAGED_SEED_COMMITTED, PROMOTION_ACKNOWLEDGED and CLEANUP_ELIGIBLE through guarded
CAS states. Keep the source live until replacement verification. Checkpoint roots
remain pinned through incomplete publication and lost acknowledgements. Recovery
must verify checkpoint bytes and exact scope, then reseed an incomplete head or
adopt a matching committed head idempotently. A conflicting/newer head fails closed.
An unresolved Save blocks checkpointing. Checkpoints never create MapRevision Save.

## Integrity risks and boundaries

- Encoded transfer growth and materialization: retain history/sample/asset guards,
  bound descriptor counts and total bytes before allocations, deduplicate exact
  resource bytes while preserving typed-array sharing on recovery.
- Interruption and GC: journal/head/upload pins are roots; cleanup is explicit and
  cannot remove active source or saved-history dependencies. Tombstones retain CAS
  generations to reject stale resurrection.
- The supported threat model remains one trusted Main writer, untrusted Renderer
  requests and process-crash recovery. Production multi-process ownership and
  Windows physical power-loss guarantees remain separately documented boundaries.
- No protected branches/worktrees, real project databases, FACS, Director Core or
  Open Design `workstation.html` are modified. All artifacts stay in `.tmp/` here.

## Completion evidence

Record unique test counts and exact exits, actual native/Electron crash stages,
resource hashes and screenshots, benchmark regressions, resource bounds, production
IPC/permission/backup handoff and all independent required flags in
[the engineering and verification report](ENGINEERING_VERIFICATION.md). Commit verified source, report, and
stop; no merge, push, production UI or speculative optimization follows.
