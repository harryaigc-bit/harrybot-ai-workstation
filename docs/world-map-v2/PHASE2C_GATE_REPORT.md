# Phase 2C gate report

Date: 2026-10-21 Asia/Taipei. Gate: **PASS — persistence/security and exit-adapter engineering**. Continue automatically to Phase 3. Production Electron/M14 host registration is pending Claude integration, not claimed complete.

## Identity and preflight

- Worktree `D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`; branch `codex/worldmap-v2-full`.
- Starting commit `bb5ff04252dadd536bd56d2d9adb36074785ea1e`.
- Implementation `16e05db8570da03a1d87af0596c4c3958dcf34e4`; following documentation commit records this gate.
- Verified no existing Phase 2C continuation before worktree creation. Protected main/tag remain `7c661e5955fe4b13396ba2565bc9ba6f601c453b`; M14 `e5e3e4dccd6521bf3a9e690c44864fea17d8410d`; Phase 2A `75d524e9247be2940df27f2af00aad148fa278d8`; Phase 2B parent unchanged. Protected worktrees clean; Phase 1's existing untracked report preserved. No real project DB access, merge, push or destructive migration.
- Parent migrations use unique string IDs. M14 adds separate `m14_*` definitions. New `wmv2_001_document_history` is opt-in via the existing MigrationRunner; no executed definition or production builtin registry was changed. Tests install it alongside existing V1 project migrations and preserve a seeded project/WorldMap row exactly.

## Implemented interfaces and behavior

`TerrainSnapshot` v2.1.0 carries validated terrain metadata and a detached canonical row-major byte array: Float32 little-endian plus validity byte. `captureTerrain`, `validateTerrainSnapshot`, `restoreTerrain`, `sameTerrainContent` preserve signed zero, exact Float32 values and NoData. Bounds/size/masks/heights are checked before authoritative allocation. Metadata canonicalization excludes caller capability/path fields. Buffer input is copied before validation to avoid Buffer.slice aliasing.

`WorldMapDocumentSession.snapshot/acknowledgeSave/reopen/restore/savedRevision` retain one authoritative reader and content-based saved baseline. An ack for N does not clear N+1 edits. Undoing to actual saved content clears dirty. Historical restoration replaces complete validated content as one reversible snapshot entry; undo/redo preserves monotonic draft revisions. Snapshot-history bytes are capped at 32 MiB, patch history at the existing 65,536 samples. Full restore invalidates old and new bounds; projection caches/GPU resources outside restored bounds are pruned, including late worker replies.

`WorldMapSaveController` uses an injected persistence transport; Save is explicit. Failed/lost acknowledgments retain identical operation UUID/payload for retry. Pending/in-flight saves remain part of exit protection even if the user undoes back to the old baseline. `WorldMapExitGuard` covers map/project switching, route changes, project/window close and app quit with Save/Don't Save/Cancel; failed Save and later edits prevent unsafe exit. Concurrent requests coalesce. `bindGuardedClose` owns one listener and consumes a single reentrant-close permit, so another host's cancellation cannot permanently bypass protection.

`WorldMapStorageRouter` is a validated Main sender adapter. Trusted host code grants an exact sender/map/project/epoch/backend; untrusted origin/subframes, stale epochs, revoked senders and forged path/capability fields fail before backend work. Actual production IPC/preload/window registration is intentionally not installed in protected host code.

`installWorldMapV2Schema(db)` then `new RevisionStore(db, trustedRoot, options?)` provides `save/load/list/recover`. SQLite stores immutable full manifests with CAS head and operation idempotency. Files are bounded SHA-256 chunks, staged and fsynced, exclusively published and verified before DB commit. File publication and SQLite are not assumed jointly atomic: precommit failures leave only unreferenced files, and committed revisions retain all dependencies. Lost-ack retries return the existing revision; changed payload under the same operation UUID fails. Losing sessions retain their drafts.

Both Save and GC hold SQLite IMMEDIATE writer transactions, preventing GC from deleting another in-flight publication on the same DB. Recovery verifies all retained histories before orphan collection and is repeatable. Storage roots bind to a persistent DB token and canonical filename; unrelated/copied DBs cannot reuse a root accidentally. Paths are Main-generated UUID/hash names; ancestor links and file symlinks/hardlinks are rejected. Read-only/revoked/wrong-project authorities fail. Retained history is never evicted by cache/GC.

Explicit budgets: samples 5,242,880 bytes (existing core sample cap), chunks 327,680 bytes, manifest 1 MiB, all manifests 16 MiB / 4,096 revisions, root blobs+staging 512 MiB. Budget exhaustion rejects publication; no history removal. Details and fault hooks are in `packages/database/src/world-map-v2/README.md`.

## Changed files

Exact implementation inventory is reproducible with `git show --format= --name-only 16e05db8570da03a1d87af0596c4c3958dcf34e4` (36 files):

- `packages/shared-types/src/{index.ts,world-map-v2-storage.ts}`.
- `packages/world-map-core/src/index.ts`; `packages/world-map-core/src/v2/{terrain-document.ts,terrain-validation.ts,terrain-snapshot.ts,terrain-snapshot.test.ts}`.
- `packages/database/tsconfig.json` adds the actual core composite dependency.
- `packages/database/src/world-map-v2/{schema.ts,blob-store.ts,contracts.ts,revision-store.ts,index.ts,README.md,fixtures.test-support.ts,budgets.native.test.ts,crash.native.test.ts,revision-store.native.test.ts,schema.native.test.ts,security.native.test.ts}`.
- `apps/desktop/src/main/world-map-v2/{storage-router.ts,storage-router.test.ts}`.
- `apps/desktop/src/renderer/world-map-v2/{document-session.ts,session-history.ts,save-controller.ts,save-controller.test.ts,exit-guard.ts,projection-coordinator.ts,projection-coordinator.test.ts,terrain-views.ts,tile-projection.ts,edit-controller.ts,dev/main.ts}`.
- `scripts/world-map-v2-check-build.mjs` redirects reference-build configs/output into `.tmp/full/typebuild/` without changing package build configs.
- `docs/world-map-v2/{CONTINUOUS_IMPLEMENTATION_ORDER.md,FULL_CONTINUOUS_IMPLEMENTATION_PLAN.md}`.

## Actual verification

Node 24.19.0 / ABI 137. The native binary was explicitly provisioned for this worktree's Node runtime using `node scripts/native/switch-native-abi.cjs node`; no protected dependency installation was changed. Vitest 3.2.7; no SQLite test skips.

| Cwd                                 | Command                                                                                                                                                                                                                                | Exit / result                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| root                                | `pnpm install --frozen-lockfile --ignore-scripts`                                                                                                                                                                                      | 0; lockfile unchanged                                                                             |
| packages/world-map-core             | `node ../../node_modules/vitest/vitest.mjs run`                                                                                                                                                                                        | 0; 16 files, 488 passed / 0 failed / 0 skipped                                                    |
| apps/desktop                        | `node ../../node_modules/vitest/vitest.mjs run src/renderer/world-map-v2 src/main/world-map-v2 src/renderer/world-map-3d`                                                                                                              | 0; 24 files, 418 passed / 0 failed / 0 skipped                                                    |
| packages/database                   | `node ../../node_modules/vitest/vitest.mjs run src/world-map-v2 src/migrations/pre-m14-terrain-version-snapshot-migration.native.test.ts`                                                                                              | 0; 6 files, 57 passed / 0 failed / 0 skipped; 45 new storage tests + 12 existing V1 history tests |
| root                                | `node scripts/world-map-v2-check-build.mjs`                                                                                                                                                                                            | 0; desktop + all referenced package type/build gate, outputs isolated under .tmp                  |
| root                                | `node node_modules/typescript/bin/tsc --noEmit -p .tmp/full/typebuild/apps-desktop.json`                                                                                                                                               | 0                                                                                                 |
| root                                | `node node_modules/eslint/bin/eslint.js packages/world-map-core/src/v2 apps/desktop/src/renderer/world-map-v2 apps/desktop/src/main/world-map-v2 packages/database/src/world-map-v2 packages/shared-types/src/world-map-v2-storage.ts` | 0; 0 errors / 0 warnings, including all 16 touched Phase 2B warnings resolved                     |
| apps/desktop                        | `node node_modules/vite/bin/vite.js build --config vite.config.world-map-v2.ts`                                                                                                                                                        | 0; standalone renderer/worker build                                                               |
| apps/desktop                        | `node node_modules/vite/bin/vite.js build --config vite.config.renderer.ts --outDir ../../.tmp/full/production-renderer`                                                                                                               | 0; existing production renderer regression build                                                  |
| root, built preview running on 5183 | `node scripts/world-map-v2-runtime.mjs`                                                                                                                                                                                                | 0; 9 grouped renderer checks, 11 actual captures, no page errors                                  |

Total verified tests: **963 passed, 0 failed, 0 skipped**. Native tests include exact save/close/reopen, multiple immutable revisions, historical restore/new Save without changing old rows, CAS/concurrent sessions, duplicate operations/changed payload, wrong project/read-only/stale/revoked inputs, traversal/forged paths, oversize, missing/hash/size-corrupt chunks, staging/publication/rollback failures, recovery repetition and retention/GC. Five child-process cases actually exit without JavaScript unwinding at staged/linked/published/beforeCommit/afterCommit checkpoints and reopen SQLite afterward.

Independent read-only session review found and verified fixes for in-flight Save exit race, Buffer aliasing, invalid reopened revisions, reusable close permits, and stale render tiles on changed history bounds. Focused regression tests were added; the database implementation was separately reviewed by executor and verified natively. No assertions weakened or failures skipped. Initial fixture/type/lint/build-redirection failures were corrected before the gate. Documentation whitespace in the copied instruction is cleaned by the following report commit; no code change.

Logs: `.tmp/full/{core-2c-final,desktop-2c-final,database-2c-final,typebuild-isolated-2c,typecheck-2c-final,lint-2c-final,harness-2c-build,production-renderer-2c,browser-2c-final}.log`. Browser captures/metrics: `.tmp/phase2b/runtime/` inside this continuation worktree. This rerun measured 32.7274 ms p95 on the same small 65×65 fixture; it is only a regression observation, not a large-world target. Larger fixtures are Phase 3/final work.

## Limits, compatibility and next gate

- Persistence and lifecycle adapters: PASS. No auto-save. V1 schemas, packages and records are unchanged; namespaced storage is opt-in.
- Production IPC/preload/project-close registration: `PENDING_CLAUDE_INTEGRATION`; actual Electron close host end-to-end is not yet tested. Isolated Electron attempt and workbench Save controls are scheduled in consolidation; browser renderer regression and native persistence are independently verified now.
- Windows file bytes are fsynced, but Node cannot fsync the directory on Windows. Process-crash recovery is tested; abrupt power-loss guarantees depend on filesystem/OS and are not claimed.
- Moving/copying an already-bound DB/root needs an explicit relocation workflow. No automatic repair of corrupted committed resources; recovery refuses integrity failure instead of fabricating data.
- Current snapshot v2.1 is the bounded Phase 2A terrain representation. Sparse expansion, semantic fields, selective restore, packages/exports and scene generation remain scheduled Phase 3–6 tasks, not Phase 2C claims.
- Vite keeps the pre-existing >500 kB advisory. Open Design handoff is pending; it does not block independent storage work.

`WMV2_PHASE2C_PERSISTENCE=PASS`

`WMV2_PHASE2C_EXIT_GUARD=PASS` (validated adapter; production host pending)

No P0/P1 blocker remains. Proceed automatically to Phase 3 on this branch.
