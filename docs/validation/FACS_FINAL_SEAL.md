# FACS 3D final seal and M14 contract validation

Branch: `codex/cf02-facs-production-runtime`

Start: `b55e30ddb74811158fe74ac26d723409d8089d18`

Scope: runtime boundary, existing Expression Library persistence and serializable workspace contract. No M14 visual implementation or mainline merge.

## Audit and implementation

The existing Three.js `HeadPreviewController`, asset reader, `GLTFLoader`, FACS morph manifest and `FacsRuntimeController` remain the rendering path. The sealed production Canonical dataset supplies the 31 AU identities, descriptions, region and side support. The production mapping and 46 corrective rules remain unchanged. The renderer controls morphs only through the runtime. Asset transport still uses the existing preload/IPC asset route and packaged resources.

The new `facs/ui-contract` facade reuses the existing draft/reducer and Expression authoring service. It supplies 31 AU ViewModels, Active AU, exact intensities, independent sides, real preview/camera snapshots, STATIC/DYNAMIC detail, system-copy/user editing and workspace restoration. Private references keep Three.js objects out of the UI contract. See [M14 contract](../facs/M14-FACS-UI-CONTRACT.md).

Persistence gaps were closed in the existing tables and routes: nullable side pairs for AU/phase-AU rows, explicit seconds, region, existing catalog tags and Expression asset-reference fields. The new migration preserves old scalar records and one-row-per-AU uniqueness. The existing Expression resolver retains independent side values. Main validates/rebuilds the payload; saving is transactional and cannot choose another library. System row mutation guards and knowledge-source read-only behavior remain intact.

The application shell retains unsaved sessions across page switches. Tests cover interrupted loading, restored system references, New Expression after a save, stale failed loads, saves completing after a newer draft, muted phase overrides, malformed camera state and invalid/unmapped AU values. No Canonical or frozen asset edit is included.

## Verification evidence

Temporary logs and screenshots are under `.tmp/facs-final`; the committed tests and smoke scripts reproduce them. No validation output was written to Windows Desktop.

| Check                                                                              | Result                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop tests, including real packaged knowledge bundle                            | 307 passed, 22 files; no skipped tests                                                                                                                                        |
| Database suite                                                                     | 513 passed, 12 existing optional skips; new native migration upgrade/idempotence/rollback test passed                                                                         |
| Database-entry-core outside the large legacy integration file                      | 521 passed; optional external-asset test separately enabled below                                                                                                             |
| Large legacy integration file, split by top-level test group                       | Database 128 + Character 110 + Action 210 + FACS/Expression 145 = all 593 passed                                                                                              |
| Canonical, external frozen-GLB compatibility and authoring persistence focused run | 43 passed, including the optional GLB test enabled with its source path                                                                                                       |
| New UI contract tests with real GLB and native SQLite                              | 14 passed (included in desktop total)                                                                                                                                         |
| IPC contract suite                                                                 | 21 passed                                                                                                                                                                     |
| Shared types / database / IPC / database-entry-core builds                         | Passed                                                                                                                                                                        |
| Typecheck for all five affected packages including desktop                         | Passed after rebuilding dependency declarations                                                                                                                               |
| Desktop build and packaged loader verification                                     | Passed; packaged knowledge state READY                                                                                                                                        |
| Packaged Electron runtime smoke                                                    | 376 samples; every weight matches the read-only production reference driver; all vertex positions finite and mesh bindings correct                                            |
| Runtime interaction/resource checks                                                | Five AU control sweeps, 1000 rapid changes without extra GLB reads, repeated reset, three preview reopen cycles and desktop restart passed; sample GPU resource counts stable |
| Packaged Contract/IPC smoke                                                        | STATIC and four-phase DYNAMIC roundtrip, fractional seconds, exact sides, system read-only/user copy, user delete, unsaved snapshot and restart restore passed                |
| Packaged App navigation smoke                                                      | Unsaved return, new draft after saved item and system copy after return passed; zero page errors                                                                              |

The runtime samples cover AU43/AU45/AU46, left/right/bilateral eye closure at 0/.25/.50/.60/.70/.75/.80/.90/1, all 46 correctives across five intensities, eyes with brows/cheeks/nose/mouth, asymmetric combinations and multiple AUs. Representative actual-render captures were visually inspected: Neutral, both closure directions, partial/full bilateral closure, eyebrow/cheek/nose/mouth combinations, asymmetric composition and Reset. No obvious new folding, penetration, side reversal or residual expression was observed in those views. Automated geometry/driver checks cover all samples; this is not a substitute for later human art acceptance.

### Failures investigated, not hidden

- **NEW FAILURE, fixed:** the old persistence-map assertion still marked independent sides as future-only. Updated it to test the new persisted fields. New lint findings, navigation restoration and draft side-mode issues were fixed and regression-tested.
- **Declaration build order, resolved:** typecheck initially read stale `ResolvedAU` declarations. Rebuilt the dependent libraries and reran all affected typechecks successfully.
- **Broad-suite runner timeout, resolved by partitioning:** the 593-test legacy integration file caused Vitest `onTaskUpdate` RPC timeout in a monolithic run, including a retry with two workers. Four non-overlapping top-level name groups ran all 593 tests successfully. The failed initial commands are retained as diagnostic evidence; they are not reported as passing runs.
- **PRE_EXISTING FAILURE:** full desktop lint still reports 13 errors in unchanged `project-handlers.ts` and `story-handlers.ts`. Broad database lint reports existing errors in unchanged historical tests (including `clients/native-sqlite.integration.test.ts`). Scoped lint has seven existing errors in unchanged lines of `expression-service.ts`/`expression-resolver-service.ts` (unnecessary assertions/conditions); those lines were checked against the start commit. There are no remaining new lint errors. These unrelated historical issues were not mixed into this commit. `lint-classification.json` records the scoped comparison.
- Independent code review identified navigation and muted-phase edge cases; they were fixed and tested. The reviewer subsequently stopped because its account usage limit was reached; remaining checks used the primary agent's diff review and the tests above.

## Reproduction

Run commands from the repository root. Set `TEMP` and `TMP` to the repository's `.tmp/facs-final` directory.

```text
pnpm --filter @hairuibo/shared-types --filter @hairuibo/database --filter @hairuibo/ipc-contracts --filter @hairuibo/database-entry-core build
pnpm --filter @hairuibo/shared-types --filter @hairuibo/database --filter @hairuibo/database-entry-core --filter @hairuibo/ipc-contracts --filter @hairuibo/desktop typecheck
pnpm --filter @hairuibo/database test
pnpm --filter @hairuibo/ipc-contracts test
pnpm --filter @hairuibo/database-entry-core test --maxWorkers=2 --exclude '**/database-entry-core.test.ts'
pnpm --filter @hairuibo/database-entry-core test src/__tests__/database-entry-core.test.ts --testNamePattern '^(Database)'
pnpm --filter @hairuibo/database-entry-core test src/__tests__/database-entry-core.test.ts --testNamePattern '^(Character)'
pnpm --filter @hairuibo/database-entry-core test src/__tests__/database-entry-core.test.ts --testNamePattern '^(Action)'
pnpm --filter @hairuibo/database-entry-core test src/__tests__/database-entry-core.test.ts --testNamePattern '^(FACS|Expression)'
pnpm --filter @hairuibo/desktop test
pnpm --filter @hairuibo/desktop build
node apps/desktop/scripts/package-desktop.cjs --sealed-pack <sealed PACK-v001 directory> --out .tmp/facs-final/package-final --skip-build
node apps/desktop/scripts/cf02-runtime-smoke.cjs .tmp/facs-final/package-final/Hairuibo.exe .tmp/facs-final/smoke-final <read-only CF01_runtime.mjs>
node apps/desktop/scripts/facs-workspace-navigation-smoke.cjs .tmp/facs-final/package-final/Hairuibo.exe .tmp/facs-final/navigation-final
```

Set `CF01_PRODUCTION_GLB` to the frozen source GLB to enable the Canonical external-asset test; set `HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR` to the packaged `resources/facs-knowledge/runtime-bundle` for the real-pack desktop unit test. These are validation inputs, not installed application dependencies.

## Asset protection

Original Production GLB, application resource copy and packaged copy all hash to `0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03`. Original Blend remains `88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623`. Runtime resources and Canonical source have no Git diff. Runtime loading remains relative to the installed application resources; Blend is not included in runtime.

Ignored `.tmp/cf02` and `.tmp/facs-final` evidence is `NON_BLOCKING_TEMP_ARTIFACT`. No deletion escalation was attempted and no temporary evidence enters the commit.

## Seal gates

```text
F01_SOFTWARE_FOUNDATION_READY=YES
CF01_PRODUCTION_HEAD_READY=YES
CANONICAL_DATA_READY=YES
CF02_RUNTIME_READY=YES
RUNTIME_SHAPE_KEY_COUNT=132
CANONICAL_AU_COUNT=31
MAPPED_AU_COUNT=31
UNMAPPED_AU_COUNT=0
CORRECTIVE_COUNT=46
RIGHT_EYE_RUNTIME_PASS=YES
LEFT_EYE_RUNTIME_PASS=YES
BILATERAL_EYE_RUNTIME_PASS=YES
LATERALITY_RUNTIME_PASS=YES
CORRECTIVE_AUTO_DRIVER_PASS=YES
CORRECTIVE_INTERPOLATION_PASS=YES
MULTI_AU_COMPOSITION_PASS=YES
ASYMMETRIC_AU_PASS=YES
BILATERAL_AU_PASS=YES
NEUTRAL_RESET_PASS=YES
RUNTIME_LIFECYCLE_PASS=YES
M14_FACS_UI_CONTRACT_READY=YES
AU_VIEWMODEL_READY=YES
ACTIVE_AU_CONTRACT_READY=YES
LATERALITY_CONTRACT_READY=YES
PREVIEW_CONTRACT_READY=YES
STATIC_EXPRESSION_CONTRACT_READY=YES
DYNAMIC_EXPRESSION_CONTRACT_READY=YES
DYNAMIC_PHASE_CONTRACT_READY=YES
EXPRESSION_DETAIL_CONTRACT_READY=YES
EXPRESSION_PERSISTENCE_CONTRACT_READY=YES
WORKSPACE_STATE_CONTRACT_READY=YES
SYSTEM_EXPRESSION_READONLY_PASS=YES
SYSTEM_EXPRESSION_USER_COPY_PASS=YES
USER_EXPRESSION_EDITABLE_PASS=YES
RUNTIME_UI_BOUNDARY_PASS=YES
AUTOMATED_TESTS_PASS=YES
DESKTOP_BUILD_PASS=YES
DESKTOP_SMOKE_PASS=YES
PRODUCTION_ASSET_SHA256_PASS=YES
PRODUCTION_ASSET_UNCHANGED=YES
BROKEN_RUNTIME_REFERENCES=0
FACS_3D_SPECIAL_SEALED=YES
CURRENT_BLOCKER=NONE
TEMP_ARTIFACT_STATUS=NON_BLOCKING_TEMP_ARTIFACT
```

The seal is for the supplied behavior/data contract. The final Open Design visual file was not supplied or inspected. M14 visual work and merge into `integration/m08` remain outside this task and require the user's later instruction.
