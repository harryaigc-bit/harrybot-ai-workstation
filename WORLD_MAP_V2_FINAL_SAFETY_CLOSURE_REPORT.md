# WorldMap V2 final promotion recovery and asset-safety closure

Date: 2026-10-22, Asia/Taipei. Executor: Codex. Acceptance owner: ChatGPT.

**READY FOR CHATGPT FINAL ENGINEERING ACCEPTANCE** within the bounded standalone
engineering scope. Both requested safety goals are implemented and verified. The
100 ms performance gate remains PARTIAL, and final Open Design/Claude production
integration remain PENDING. This is not production release readiness.

## Git baseline and freeze candidate

- Branch: `codex/worldmap-v2-final-safety`.
- Worktree: `D:/hairuibo-worktrees/hairuibo-worldmap-v2-final-safety`.
- Verified parent/report HEAD: `45aa748658160a60125ca693d946f2d85f83e66b`.
- Its tested source `c2d0fa078915f451569652ee32f7b13f3a65bcf4` remains an ancestor.
- Exact verified source/frozen integration candidate:
  `6cdd435ae82be5e6523723d005c34af6758c657b`.
- Reports and handoff are a separate child documentation commit; its exact final
  HEAD is returned in the delivery message. Resolve it with
  `git log -1 --format=%H -- WORLD_MAP_V2_FINAL_SAFETY_CLOSURE_REPORT.md`.

The previous unified/gap/full/Phase 1/2A/2B worktrees and reports are preserved. No
reset, merge, rebase, push, release, real-user database access, migration or production
integration occurred. FACS, Director Core, sealed V1 and `workstation.html` are unchanged.

## Independent gates

| Flag                            | Status  | Evidence / boundary                                                                                                                  |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| WMV2_SOURCE_CHECKPOINT          | PASS    | Durable full WorldSessionTransfer before seed; exact current/saved terrain, scene/assets, identity, dirty state and mixed history    |
| WMV2_CRASH_SAFE_PROMOTION       | PASS    | Native process-crash tests plus three real Electron abrupt Main exits; last complete verified checkpoint or committed seed recovered |
| WMV2_PROMOTION_IDEMPOTENCY      | PASS    | CAS states/tombstones, repeated recovery, lost seed acknowledgement retry, exact committed adoption and newer-head rejection         |
| WMV2_LARGE_ASSET_RECOVERY       | PASS    | Actual 870,063-byte supported OBJ survives unsaved checkpoint, process death, promotion, explicit Save, restart and cleanup          |
| WMV2_CHUNK_INTEGRITY            | PASS    | SHA-256/length/reference checks, bounded chunks/counts/bytes, corrupt/missing/forged resources and quota rejection                   |
| WMV2_MANUAL_SAVE_INTEGRITY      | PASS    | No promotion Save; explicit complete Save/reopen and existing lost-ack/conflict/native regressions                                   |
| WMV2_IMMUTABLE_HISTORY          | PASS    | Original and new saved revisions verified after cleanup/restart; saved storage excluded from temp GC                                 |
| WMV2_SCENE_AND_TERRAIN_IDENTITY | PASS    | Exact logical sample hash, hierarchy/object IDs, AssetVersion bytes and captured full-transfer hash match                            |
| WMV2_REAL_ELECTRON_RECOVERY     | PASS    | 36 safety checks, 32 unified checks and 9 package/export groups, all actual commands exit 0                                          |
| WMV2_SECURITY_REGRESSION        | PASS    | 1,369 relevant tests, zero failures/skips; scope/epoch/revision/filesystem/hash/quota/fault guards retained                          |
| WMV2_PERFORMANCE                | PARTIAL | Same fixture 129.2064 ms; larger paged 231.3702 ms, with a 12.48% increase versus this run's exact-parent paged baseline             |
| WMV2_FINAL_ENGINEERING_FREEZE   | PASS    | Verified candidate committed; no further product feature or speculative optimization cycle started                                   |
| WMV2_OPEN_DESIGN_APPROVAL       | PENDING | Engineering capability mapping delivered; final visual/gesture approval remains externally owned                                     |
| WMV2_CLAUDE_INTEGRATION         | PENDING | Production grants, Main/preload wiring, host lifecycle and multi-process ownership remain separate authorized work                   |

Live provider remains NOT_CONFIGURED. No credentials/provider calls were introduced.
PASS describes the explicit supported resource and single-owner process-crash scope,
not unlimited assets, power-loss immunity or production authorization.

## Source checkpoint architecture

`WorldMapDocumentSession.beginPromotion` locks and validates the source. Existing
`WorldSessionTransfer` is reused instead of inventing another business document.
It captures current/saved TerrainSnapshots, packed Float32/validity bytes, coordinate
and ownership metadata, semantic layers/objects/paths/hierarchy, exact asset IDs and
bytes, saved revision, session/epoch, draft revision, dirty/invalidation state and
supported mixed undo/redo. An unresolved Save prohibits promotion.

A bounded transport envelope replaces typed arrays with chunk descriptors. SHA-256
checks cover each chunk and each assembled buffer/wire payload. Equal immutable
buffers share on reconstruction; signed zero and NoData bytes remain exact. New
wire-boundary validation rejects malformed history arrays/patches, invalid sample
flags, invalid dirty bounds/tile IDs and cross-document history before use.

Main durably publishes resources and a separate scoped journal before the first
terrain seed page. The source remains active and locked until exact replacement
verification and handoff. Any pre-handoff failure unlocks the intact source. A quota
failure does not discard scene, history, saved references or original samples.

## Promotion state machine and interruption behavior

The persisted CAS states are PREPARING, SOURCE_CHECKPOINT_READY,
PAGED_SEED_PUBLISHING, PAGED_SEED_COMMITTED, PROMOTION_ACKNOWLEDGED and CLEANUP_ELIGIBLE.
Every journal has an operation UUID, scope, monotonic generation, resource roots and
validated payload. Ready checkpoint payloads cannot change within one operation.
Cleanup writes a tombstone instead of resetting generation.

| Interruption window                                      | Verified behavior                                                                                                                                         |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before a complete checkpoint exists                      | Original live source is preserved on ordinary failure/cancel; after process death only a prior valid checkpoint/saved revision can supply unwritten bytes |
| During chunk staging/publication/pinning                 | Native abrupt child-process tests retain acknowledged pins, reject missing/corrupt data and clean only unreferenced staging/orphans                       |
| All source chunks published before READY acknowledgement | PREPARING already contains descriptors; recovery verifies complete source and finishes READY, including regeneration of derived scene recovery metadata   |
| Recapturing a changed source                             | Previous complete fallback and roots remain reachable while the newer preparation is incomplete                                                           |
| READY, before seed                                       | Restart validates the complete source transfer, then seeds it                                                                                             |
| Partial owner seed                                       | Own incomplete head is safely discarded and rebuilt from the checkpoint; no unknown height is fabricated                                                  |
| Complete seed, lost acknowledgement                      | Exact content/revision/session verification permits adoption; live retry also preserves the supported history and original source token                   |
| Acknowledged promotion / later edits                     | Journal is retained until eligible cleanup; recovery cannot roll back a newer draft to the checkpoint                                                     |
| Cleanup interrupted                                      | Native process termination after pin release/resource collection is restart-safe; current heads and saved resources remain rooted                         |

Runtime gesture history captured in the checkpoint is durably restorable. Later
ordinary session gestures retain the existing SESSION_LOCAL restart policy; no
gesture stack is invented. Immutable saved history is independently persistent.
Promotion, recovery, paging and checkpointing never create a MapRevision Save.

## Chunked assets, quotas and ownership

Legacy version 1 inline recovery remains readable and capped at 512 KiB. New version
2 recovery stores scene/wire and asset bytes through Main-owned descriptors, with
resource roots in the paging extension. It does not enlarge the inline JSON cap or
replace historical AssetVersion identities with latest versions.

Limits:

- Chunk: 1–262,144 bytes; SHA-256 plus exact length.
- Descriptor/reference count: 4,096; journals/manifests: 1 MiB each.
- Reassembled distinct recovery buffers plus wire: 64 MiB, symmetrically checked
  during preparation/read before allocation/publication.
- Existing standalone temporary quota: 64 MiB per scope, including pages, resources,
  journals, pins and staging; eight persisted scopes. It was not bypassed.
- Existing scene asset guards: 16 MiB each, 32 MiB total, 64 assets; existing model
  import limits still apply. Source history remains 32 MiB /65,536 patch samples.
- Terrain sample/residency/display/geometry-export limits remain unchanged.

Chunk operations are sequential. Valid source combinations exceeding the combined
recovery/history/disk caps are rejected safely; larger support is explicitly bounded.

Current heads, checkpoint journals, temporary draft metadata, retained manifests and
durable upload pins are roots. Pin generation fences and CAS prevent stale cleanup
from releasing newer uploads. Session operations serialize edit/flush/cleanup under
one document owner. Shared Main root queues serialize native publication/collection.
Production must retain that scheduling/ownership contract.

`cleanupPromotionRecovery` requires a complete verified head, acknowledged saved
reference and no pending Save. `abandonPreparingPromotion` additionally requires a
matching preparation, no head and no complete checkpoint/fallback. It cannot discard
complete but unacknowledged source content. Collection validates retained resources
before deleting only proven unreachable temporary files. Saved RevisionStore roots
are never traversed and ordinary cache eviction never deletes saved history.

## Focused and relevant regression evidence

**1,369 unique tests passed in 111 files; 0 failed, 0 skipped.** The previous
1,313-test baseline remains included. Focused reruns are not added twice.

| cwd                     | Exact command                                                                                                                                            | Files / tests | Exit |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---- |
| packages/world-map-core | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2`                                                                                           | 31 /599       | 0    |
| apps/desktop            | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d`                 | 61 /642       | 0    |
| packages/database       | `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=2 src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts` | 19 /128       | 0    |

Logs: `.tmp/safety/core-regression.log`, `desktop-final.log`,
`database-regression-final.log`. New focused files contain 13 renderer safety cases,
25 malformed-transfer cases and 16 resource/native-crash cases, plus Main/adapter
extensions. Coverage includes unsaved scenes, history/assets, scope and stale epochs,
corruption/missing chunks, forged identities, quota, cancellation before/after commit,
concurrent requests, idempotency, fallback retention and cleanup.

Existing common sampling, seams/NoData, shared 2D/3D revisions, viewport/expansion,
precision, grading/carving, building/interior hierarchy, mixed undo, manual Save,
selective/full history restore, native ZIP, independent GLB/glTF/OBJ parsers and V1
regressions remain enabled.

Intermediate failures were diagnosed and fixed before the final gates: lost seed
acknowledgement retry, completed-resource recovery before READY, reserved transport
tags and asymmetric resource budgets. A new quota test's expensive repeated deep
byte-array assertions were replaced with exact hashed full-transfer comparisons;
timeouts/assertions were not disabled. One old exact directory-inventory assertion
now expects the new resources directory and additionally asserts it is empty for
terrain-only storage. Existing integrity assertions remain intact.

Diagnostic filtered red runs naturally did not execute unrelated cases; their
skipped counts are not the final regression gate. No final failing test was skipped.

## Type, lint, format and builds

Root commands, all exit 0:

```powershell
node scripts/world-map-v2-check-build.mjs
node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json
node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 packages/database/src/world-map-v2
node scripts/world-map-v2-workbench.mjs --build-only
```

Changed-file Prettier check and `git diff --check` pass. Lint has zero errors and
21 retained existing explicit-return-type warnings; new safety modules add no
warnings or suppressions. The prior report counted 22 warnings.

From apps/desktop, also exit 0:

```powershell
node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/safety/production-renderer
```

The existing >500 kB chunk warning remains; compilation is not production integration.
Node 24.19 ABI137 and existing separate Electron 33.4.11 ABI130 binding were used.
No ABI switching or dependency installation in protected worktrees was performed.
An early direct dependency typebuild's ignored output was archived into `.tmp/safety/`;
the completed build gates redirect output there. All new temporary evidence is in
this isolated worktree, with no Windows Desktop-root output.

## Actual Electron and independent native IO evidence

On exact source `6cdd435ae82be5e6523723d005c34af6758c657b`:

| Root command                                        | Actual result                                                                                  | Exit |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---- |
| `node scripts/world-map-v2-safety-runtime.mjs`      | 3 actual Main process-death scenarios, 12 checks each, 36 total                                | 0    |
| `node scripts/world-map-v2-unified-runtime.mjs`     | Existing 32-check scene-bearing promotion/streaming/edit/Save/restart/history/context workflow | 0    |
| `node scripts/world-map-v2-phase5-runtime.mjs`      | 9 package/template/export/parser groups                                                        | 0    |
| `node scripts/world-map-v2-gap-performance.mjs`     | Original fixture, all 12 real-pointer samples                                                  | 0    |
| `node scripts/world-map-v2-unified-performance.mjs` | Larger scene-bearing paged fixture, all 12 samples and 3 remounts                              | 0    |

Exact exits/source/times: `.tmp/safety/committed-evidence.json` and matching logs.
The new runtime uses native storage writes and `process.exit(86)` in isolated Main
after actual durable IO, before returning IPC acknowledgement. There is no mocked
recovery response or graceful rollback. Faults occur at checkpointReady,
firstSeedPage and seedCommitted; restart removes the fault environment setting.

The scenario creates terrain, road, water, building and supported imported OBJ;
explicitly saves original history; changes terrain/scene and retains undo+redo;
interrupts the unsaved promotion; restarts; reads and hashes the entire source
checkpoint; resumes/adopts; checks exact identities/bytes/hierarchy/history; saves
revision 2 explicitly; restarts again; verifies both saved revisions and cleanup.

Actual imported OBJ: **870,063 bytes**, SHA-256
`72d4440968e11d16f223e772bbaf28aea9ff5f28445e67d8af8dc1da4789437f`.
Exact logical terrain hash in all three scenarios:
`5c3ba7981caf90b34b7ddc089c76d8e011b4af9652cc49f52807697b1ac4b4f6`.
AssetVersion UUIDs, full source-transfer hashes, draft revision 12 and all scene IDs
are retained per scenario in `.tmp/safety/runtime/results.json` and
`.tmp/safety/performance-summary.json`.

Supplemental native filesystem verification rehashed all current pages/chunks after
cleanup in all three profiles: nine references each, five remaining resource files,
zero staging files, and durable journal tombstones. Evidence:
`.tmp/safety/native-resource-verification.json`.

Six genuine safety captures:

- `.tmp/safety/runtime/checkpointReady-unsaved-source.png`
- `.tmp/safety/runtime/checkpointReady-recovered-paged-world.png`
- `.tmp/safety/runtime/firstSeedPage-unsaved-source.png`
- `.tmp/safety/runtime/firstSeedPage-recovered-paged-world.png`
- `.tmp/safety/runtime/seedCommitted-unsaved-source.png`
- `.tmp/safety/runtime/seedCommitted-recovered-paged-world.png`

Existing larger streaming captures remain in `.tmp/unified/runtime/` and
`.tmp/unified/paged-performance/`. These are development candidate views, with no
Open Design/TopoExport fidelity claim. Intermediate failure artifacts are diagnostic,
not passed evidence; final results and source-tagged logs identify successful runs.

## Performance regression, not a new optimization cycle

Same hardware: Ryzen 9 8945HX, 32 logical CPUs, 33,521,246,208 RAM bytes,
Windows 10.0.26200, RTX 5070 Ti Laptop via ANGLE/D3D11. Same fixture sizes, two
560×560 surfaces, viewport 1366×937, DPR1.5, pointer/poll methodology and 12 samples.
Nearest-rank p95 is the maximum for this small sample. No slow sample is omitted.
CPU submission is not GPU completion or visual presentation.

The previous report's 117.9413/184.8954 ms remain historical. For a new comparison,
the exact parent was rebuilt under `.tmp/safety/baseline-source/`; 1,010 relevant
source files were independently matched to their Git blob hashes, with zero
mismatches. Baseline and candidate performance commands ran sequentially without
concurrent test/build jobs. Earlier contended baseline samples remain diagnostic
and are not used for the following comparison.

| Metric                                                            | Exact-parent rerun | Final safety source |
| ----------------------------------------------------------------- | -----------------: | ------------------: |
| 768×768 /769² samples, 19 objects, 9 display tiles: dual-view p95 |        135.5749 ms |         129.2064 ms |
| Relative change                                                   |                  — |         4.70% lower |
| Same-fixture Save                                                 |        311.4549 ms |         312.5184 ms |
| Same-fixture load                                                 |           62.20 ms |            67.60 ms |
| Same-fixture sampled used JS heap                                 |            76.6 MB |             81.4 MB |
| 1536×1024 /1,575,425 samples, 19 objects, 12 union tiles: p95     |        205.6946 ms |         231.3702 ms |
| Larger paged relative change                                      |                  — |   **12.48% higher** |
| Larger Save                                                       |       1260.4518 ms |        1303.0571 ms |
| Larger load                                                       |          136.30 ms |           132.90 ms |
| Larger sampled used JS heap                                       |             103 MB |             91.7 MB |
| Larger CPU submission p95                                         |           30.60 ms |            38.80 ms |

Both candidate p95 values exceed 100 ms. Larger-world regression is explicitly
retained and the performance gate is PARTIAL. This safety-only assignment does not
claim a statistically established speedup or start a broader rewrite to chase it.

Larger derived/page snapshot p95 increased from 123.80 to 137.60 ms; worker round
trip 34.00→35.90 ms; worker build 33.80→35.50 ms. Candidate planning 0.80 ms,
mutation 0.60 ms, 2D draw 18.40 ms. Each local edit rebuilt one tile/reused eleven,
with eight page loads, eight resident pages and 35 backing owners. Added resource
root/security checks lie on the paging path, but exact causal IO/security versus
OS/GPU variability was not isolated. Checks were not bypassed for timing.
Three paged remounts measured 1717.99/1730.12/1699.27 ms, with 12 geometries/zero
textures in those reset viewports. These are not long-run leak or peak-memory proofs.

Raw artifacts: baseline `.tmp/safety/baseline-source/.tmp/{gap/performance,
unified/paged-performance}/results.json`; candidate `.tmp/gap/performance/results.json`
and `.tmp/unified/paged-performance/results.json`; summary and Git provenance under
`.tmp/safety/`. GPU presentation, peak native/process memory and independent IO/hash
subdivisions remain unmeasured. Precision, saved samples and history were not reduced.

## Final integration handoff and limitations

Actual API/state/IPC, permissions, cleanup, migration and backup inventory:
`docs/world-map-v2/FINAL_SAFETY_INTEGRATION_HANDOFF.md`.
The existing Claude interface atlas, architecture document and Open Design gaps
point to that current supplement. Prior reports remain intact as historical evidence.

Production must supply authenticated project capabilities, actual Main/preload
registration, one document owner, real permission/read-only enforcement, lifecycle
and recovery discovery, storage budgets and multi-process locking where required.
Standalone test-identity grants are not production authorization. No SQLite schema
changed. Future rollout must coordinate old inline/new chunk readers and retain a
consistent saved database/resource backup; do not downgrade with new pending drafts
or garbage-collect user history to recover temporary space.

Physical power loss and Windows directory-fsync guarantees remain outside the tested
process-crash model. Data never durably captured cannot be recovered from nowhere.
These are explicit platform/initial-capture boundaries, not fabricated restoration.
The active source is never discarded before a verified complete replacement exists.

Open Design owns final states/wording/progress/errors/layout/gestures in its one final
`workstation.html`. Claude owns later authorized host integration. Live provider stays
NOT_CONFIGURED. No new final HTML page, production control, provider service, M14
connection, merge, push, release or deployment was added.

## Protected state and startup

Verified unchanged refs:

- main `7c661e5955fe4b13396ba2565bc9ba6f601c453b`.
- M14 `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`.
- `CR08-FINAL-SEALED` annotated object `75c21278f16657e92009c11a28c4d630ef5632b3`,
  peeled to sealed main above.
- Unified branch `45aa748658160a60125ca693d946f2d85f83e66b`.
- Gap branch `dcaac9cdc3230d8b8c0442efc49a3edb130655a0`.
- Full branch `a30cee88b6445b9130d3445512d5893860a5d21b`.
- Phase 2A `75d524e9247be2940df27f2af00aad148fa278d8`; Phase 2B
  `bb5ff04252dadd536bd56d2d9adb36074785ea1e`.
- Phase 1 HEAD remains sealed main; its preexisting untracked report is preserved,
  SHA256 `AE442D1FF6D724D4CB5AE5890F82E72FB30BD3C9295EC1B58DF9105A7379A375`.

Start the isolated workbench:

```powershell
Set-Location 'D:/hairuibo-worktrees/hairuibo-worldmap-v2-final-safety'
node scripts/world-map-v2-workbench.mjs
```

Source candidate is frozen. Stop for ChatGPT acceptance; no next feature phase or
Claude production integration is started.

## Complete implementation inventory

The source commit contains 28 files; the documentation commit adds this report and
the integration supplement and updates three existing handoff/architecture documents.
The complete source inventory follows.

- `apps/desktop/src/main/world-map-v2/paging-service.test.ts`
- `apps/desktop/src/main/world-map-v2/paging-service.ts`
- `apps/desktop/src/main/world-map-v2/standalone.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/main.ts`
- `apps/desktop/src/renderer/world-map-v2/dev/unified-entry.ts`
- `apps/desktop/src/renderer/world-map-v2/final-safety.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.test.ts`
- `apps/desktop/src/renderer/world-map-v2/paging-adapter.ts`
- `apps/desktop/src/renderer/world-map-v2/session-transfer-wire.test.ts`
- `apps/desktop/src/renderer/world-map-v2/session-transfer.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-metadata.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-promotion.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-resources.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-workbench-api.ts`
- `apps/desktop/src/renderer/world-map-v2/unified-world-session.ts`
- `docs/world-map-v2/FINAL_SAFETY_IMPLEMENTATION_PLAN.md`
- `packages/database/src/world-map-v2/draft-page-files.ts`
- `packages/database/src/world-map-v2/draft-page-integration.test.ts`
- `packages/database/src/world-map-v2/draft-page-store.ts`
- `packages/database/src/world-map-v2/draft-page-test-support.ts`
- `packages/database/src/world-map-v2/draft-page-types.ts`
- `packages/database/src/world-map-v2/draft-resource-store.test.ts`
- `packages/database/src/world-map-v2/draft-resource-store.ts`
- `packages/database/src/world-map-v2/draft-resource-types.ts`
- `packages/world-map-core/src/index.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-test-support.ts`
- `packages/world-map-core/src/v2/async-paged-terrain-types.ts`
- `scripts/world-map-v2-safety-runtime.mjs`

Documentation delivery:

- `WORLD_MAP_V2_FINAL_SAFETY_CLOSURE_REPORT.md`
- `docs/world-map-v2/FINAL_SAFETY_INTEGRATION_HANDOFF.md`
- `docs/world-map-v2/WORLDMAP_V2_INTERFACE_ATLAS_FOR_CLAUDE.md`
- `docs/world-map-v2/WORLDMAP_V2_OPEN_DESIGN_UI_GAPS.md`
- `docs/world-map-v2/UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md`

**READY FOR CHATGPT FINAL ENGINEERING ACCEPTANCE**
