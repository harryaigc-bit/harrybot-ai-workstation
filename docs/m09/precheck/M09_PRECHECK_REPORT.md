# M09 PRECHECK Report

**PRECHECK COMPLETE: H01/H02/H03/H04/H09 CLOSED; PREDEV HIGH=0; READY=YES. STOP BEFORE A01 / WAIT FOR CHATGPT ACCEPTANCE.** The new Core2.1.1 public neutral planning path, complete Core suite, final committed ZIP and independent root consumer pass. H05–H08 remain four stage-owned HIGH risks. No integration/m09 or A01–A14 work has started; this is not a M09 module-completion claim.

## Authorized baseline and worktrees

- User instruction: `C:/Users/MECHREVO/.codex/attachments/6c8ba6f0-8c52-4f74-a4e4-42034d0e5f64/已粘贴的文本.txt`, §3 requires all five predevelopment HIGH gates closed. The subsequent **M09 PRECHECK H04 upstream closure instruction** explicitly authorizes this additive Core repair, fixes workstation baseline `9131202` and Core base `f7bb221`, requires a new PRECHECK commit, and requires STOP after passing with no integration/m09 or A01.
- M08 base: `9b5b0a1f242eae2d24ed529880a96aaf71c48970`, `m08-final` / `M08-CLEAN-SEALED` / `integration/m08`; historical migrations and seals remain unchanged.
- PREP final: `1e902bce18af032f0dbde52a7b0ecc6be74843ce`, read from the closure worktree; original source evidence remains in audit snapshot `af5ad452efcfc2025332a818716dba2253045cee`.
- Isolated PRECHECK: `D:/hairuibo-worktrees/hairuibo-m09-precheck`, `codex/m09-precheck-foundation`, created from the exact M08 base. Plan commit `e07d49e` records P1–P4 and the user's A01–A14 checkpoints.
- Frozen Core: `f7bb221937cadec840190a58c100178b881c1b70`, internal FINAL 2.1.0, original tag and archive not changed.
- Temporary logs/fixtures/databases/extractions/cache/store: this worktree `.tmp/m09/`; output/package dist in this isolated worktree's existing project build directories. No other worktree/Desktop native binary or store was changed.

## Actual installation audit before A01

The baseline has 18 pnpm workspace projects. No existing `@prompt-skills/h3-prompt-director` dependency, PromptSkillEngine/PromptGenerationContext/GenerationExecutionPackage production consumer or Skill Registry was found. The renderer's actual `App.tsx` only exposes database and world-map navigation; an existing Prompt-page skeleton was not assumed. Technical compatibility ID is retained in the package audit; the display product name is Hairuibo Director Core.

M02's ProjectAISettingsService resolves configured model/provider enablement and credential **references**, not Director Core ProviderRegistry or video-target capability (`packages/project-core/src/project-ai-settings-service.ts:28`, `:370`). Existing credential handling remains host-owned and no keys were printed or persisted in ordinary project data.

To test inherited foundation fixes, dependencies were provisioned in this PRECHECK worktree with frozen lockfile, ignored setup scripts and a local `.tmp/m09/pnpm-store` (715 packages). The repository's native helper provisioned better-sqlite3 12.11.1 for this worktree only: Node v24.19.0 / ABI137; native SQLite smoke reports 3.53.2. Existing repository/settings/lock tests pass 47/47. A direct project-core eval initially could not resolve better-sqlite3 because it is an indirect dependency; the smoke was corrected to its owning database package. This was command setup, not a product regression.

Main Script lifecycle registration requires an existing workspace dependency that Desktop had omitted. Adding `@hairuibo/screenplay-engine: workspace:*`, its TypeScript reference and the three-line lockfile importer link is a PRECHECK H03 owner-registration repair, **not** A01 Core installation. No Core production dependency, Prompt package, DB table, IPC or UI was introduced.

## Historical frozen 2.1.0 actual package verification (not 2.1.1 acceptance)

- Actual ZIP: `D:/hairuibo-worktrees/hairuibo-director-core-m09-closure/.tmp/hairuibo-director-core-v2.1.0.zip`.
- Recomputed SHA-256: `19ec4dd56ae26a7197c834def904150f5eae1e4cc2f0199d6d82ac69b2dc0b3a`.
- Re-extracted `.tmp/m09/core-verification/hairuibo-director-core` is version 2.1.0, FINAL metadata, exact source commit and sole package-root ESM export. No prerelease/RC package was substituted.
- Fresh root consumer audit: 330 runtime exports exactly match manifest; ProviderRegistry/CapabilityRegistry/ProviderResolver/CapabilityValidator, profile, rich IR, Variant/Version, GenerationExecutionPackage and ExecutionAdapter public symbols exist. 1668 inventory byte/hash entries and all six knowledge ZIP identities/hashes verified.
- Packaged actual typecheck and fresh build pass using read-only existing Core developer tools; emitted build stays `.tmp/m09/core-build`. No private implementation import was used to supply the external integration proof.
- Fresh official full suite: **1459/1459 PASS**, zero failed/cancelled/skipped/todo, **978933.7235 ms**; final complete terminal summary in `.tmp/m09/logs/core-official-tests.log`. The delegated runner has exited; its process handle cannot be resumed, so no unobserved exit code is asserted. The prior 1459 reference is not reused.
- Fresh official ZIP-only verifier: baseline11/11 + poisoned environment11/11; 0 external project reads, seven attested roots, six missing + six tampered dependencies + one runtime tamper all fail closed; exact archive hash matches above.
- Core has no lint script: NOT_APPLICABLE; it is not labeled lint PASS. Official packaged unit tests retain their own implementation imports; external consumer runtime imports use only the package root and no test helper/private Core path.
- Live provider execution: NOT_EXECUTED_DETERMINISTIC_FIXTURE_ONLY. No Core production installation is claimed while A01 is gated.

## H01/H02/H03/H04/H09 disposition

### H01 — populated clone/import cascade

**CLOSED.** Root cause is deletion of Project before owner contributors can read/rekey cascaded child facts/settings. Fresh sealed-baseline service RED: **2/2 selected clone/import tests fail with missing authored Asset rows**. Minimal staging strategy retains old parent while creating the new one, preserves every settings column, runs all owner remaps/validators, rejects unhandled project-owned rows, then removes old parent and checks FKs. The same tests are GREEN in the final **243/243** project suite and actual registered cross-owner clone/import tests. Source facts/settings, authored text/metadata, payload and committed WAL facts are preserved; unregistered populated owners abort publication.

### H02 — actual DB ledger and read-only open

**CLOSED.** Manifest format is independent from `_migrations`. Fresh sealed-baseline session RED: **6/6 native tests fail**. Session now probes the actual ledger read-only before constructing a writable session, rejects unsupported future migrations, applies all pending migrations atomically, and rejects readOnly/autoMigrate=false without mutation when schema is missing. DatabaseClient's additive readonly option enforces real SQLite readonly and skips writable path creation/WAL mutation. Current ledger opens idempotently; actual SQL writes fail in readOnly mode; lastOpenedAt is not written. The same **6/6 native tests are GREEN**, within final project **243/243**; Database full suite **1300/1300**, zero skipped.

The inherited native-suite availability probe mistakenly swallowed failed CommonJS imports of local TypeScript modules and skipped 12 tests despite a valid native binding. Static local imports repair that harness while retaining the real binding probe. Its busy-timeout test now verifies the actual scalar value 5000, independent of SQLite's returned column label, and closes the handle in `finally`. No tests were removed or disabled; the final run executes all 1300.

### H03 — cross-owner IDs and Script registration

**CLOSED.** Fresh sealed-baseline owner/registration RED: **5/5 selected tests fail**, including absent Script registration and broken cross-owner links. One operation map allocates all registered owner IDs after cleanup and before owner rewriting. Each domain declares owned tables/FKs and typed live soft-reference fields; no global string replacement is performed. Historical snapshot/checksum/origin IDs stay immutable; live owner membership and explicitly typed references remap. Missing/duplicate table owners abort rather than guess. Actual main registers Script alongside existing Asset/Character/Story/Location owners.

Final Desktop **329/329** includes owner-order reversal, actual service clone/import with all five owners, actual main registration, Location spatial-area/cover-asset links, scene cast, Script story/scene/polymorphic/typed attrs references, immutable Script versions/recovery/provenance, per-table row counts, source preservation and FK checks. Blocking participant slot identifiers are generic preset slots, not Character IDs, and remain unchanged. All five domain suites pass. Prior contributor-level fixtures now copy real asset files into staging and export valid SQLite bytes, matching the actual archive service instead of accepting an incomplete stage or text pretending to be a database.

### H04 — validated neutral planning public output

**CLOSED / FINAL PUBLIC-ROOT PROOF PASSED.** The historical frozen 2.1.0 failure is retained: the actual package-root `generatePrompt` accepts a supplied 61-second segment but emits `[15,15,15,15,1]` before target compilation. `.tmp/m09/core-verification/h04-upstream-baseline-red.log` records 4 tests, 3 controls PASS + 1 RED. This assertion is neither inverted nor deleted; legacy H3 behavior remains compatible.

The authorized additive 2.1.1 implementation exports `generateDirectorPlan` and `PromptSkillEngine.generateDirectorPlan` at the same technical package root. It reuses existing four skill executors' planning phases, semantic parser, sealed knowledge, creative profile, token policy, source projection, neutral normalization, constraint/planning validation and bounded repair. It accepts a full immutable neutral result before selecting H3/Seedance adapters. `DirectorPlanningResult` carries `hairuibo-director-ir/2` with the complete `legacy` rich `/1` archive; downstream lowering reads that archived semantic source. It does not reconstruct authored facts from a bare `/2` DTO or bypass final validation by capturing model responses.

Workstation external neutral fixture is 75 lines (including blank lines), deterministic transport only, all successful Core imports from `@prompt-skills/h3-prompt-director`, private successful imports=0. `.tmp/m09/logs/h04-upstream-root-candidate.log` records **2/2 PASS, 0 failed/cancelled/skipped/todo**. It exercises six modes with an intact 61-second Shot/segment, subjects/references/source intent/profile/qualified knowledge, frozen result and unchanged host facts; compiles that same accepted result via H3 and Seedance without new planning calls; negative private-import probes fail with `ERR_PACKAGE_PATH_NOT_EXPORTED`. This proves the candidate, not the final committed ZIP.

Core regressions independently assert host capability caps of H3=10s -> `[10,10,10,10,10,10,1]`, Seedance=20s -> `[20,20,20,1]`, total61s, with zero extra planning/parser calls and no source mutation. They also cover legacy `generatePrompt` still emitting H3-capped prompt groups, MOVIE/SHORT_DRAMA/omitted profile, quick/director/professional/precision and quality/balanced/economy, real qualified decisions, constraint failures, bounded successful flat repair, source-scene IDs and professional stage ownership. These fixture profiles are not live vendor capability evidence.

Independent read-only Core boundary review found no remaining Critical/Important blockers. The neutral quality upstream-ownership regression has its own RED/GREEN evidence: RED `.tmp/h04/h04-quality-upstream-red.log` catches downstream unowned fields reaching the quality-stage request. The revised focused proof `.tmp/h04/h04-final-green.log` now passes **16/16, fail/cancelled/skipped/todo=0**, duration **79916.5179ms**; SHA-256 `16f07b0a1a74b3c6d5c64d1e09bddd54a739534c7ee5b6fbfa391cc567d81895`. The professional ownership check now uses quality token mode. **Focused command EXIT0; production source is committed at 16361fb78faae4bfc268e6d0315b44544ecc9f1b**; the prior focused `h04-reviewed-contracts.log` is not substituted for this later quality repair proof. **1479/1479 PASS; fail/cancelled/skipped/todo=0; duration 1091313.8433ms; observed EXIT0; .tmp/h04/core-full-tests-final.log SHA256 a5cd38a0f179394d02f568a4a32dba6cc5ffdfcbc435ff7c79a0f9791236fe20** and **final committed-ZIP external consumer 2/2, fail/cancelled/skipped/todo=0, observed EXIT0; .tmp/m09/logs/h04-upstream-root-final.log SHA256 af40f9cde378cc99df368cba024e3e4354f24669db15dc58f1583ba75361e089; root inventory/source audit PASS and root TypeScript consumer PASS** are independently confirmed. Detailed ownership and proof boundaries are in [H04_PUBLIC_PATH_REPORT.md](H04_PUBLIC_PATH_REPORT.md).

### H09 — WAL snapshot, validation and atomic publication

**CLOSED.** Fresh sealed-baseline backup/export/restore RED: **10 failures / 14 selected tests**, including lost WAL facts, ignored declared validators, warned-and-published contributor failure, and restore deleting its own staging. Online SQLite snapshots include committed WAL state; backup/export contributors read the frozen archived DB, not a later-mutated live DB. A supplied connection must resolve to the exact physical source database, even if another file contains the same Project UUID. Defined validateClone/Import/Backup/Export/Restore callbacks run and reject false/throw before publication; contributor failures cannot warn-and-publish.

Restore normalizes the requested target before creating sibling staging, closes its active shared session via main's existing owner, respects readOnly, validates before publication and uses reversible same-filesystem renames. A simulated publication error restores the original sentinel and removes staging; a target supplied with a trailing separator also succeeds. Restored storagePath and existing Registry path point to the real target. Unique export staging/output avoids same-clock races. Required manifest/payload failure aborts; real Asset validators reject missing files and junctions outside the project root.

Additional native RED reproduced all three services publishing despite an actual SQL migration collision (**3 failures**); each now rejects migration-runner errors before publication. An external-asset junction produced another RED and is now rejected. The trailing-target case produced a real staging-path RED; the initial publication-error spy could not mock a native ESM namespace, was corrected to a scoped module mock, then exercised the actual rollback. Final **33/33 lifecycle native tests**, project **243/243**, and Desktop **329/329** pass.

Compatibility policy: a caller's `includeAssets:false` cannot publish a purported complete archive if registered Asset inventory requires local ACTIVE payload/version files. It fails closed; projects with no required local asset files can still omit the directory. Nonfatal pre-existing health flags remain allowed when required files are present. Historical provenance is retained as origin data, without inventing replacement source IDs or rewriting checksums.

## Remaining stage-owned HIGH mapped to A checkpoints

All four remain HIGH until their actual stage acceptance, not downgraded. All five predevelopment gates are closed. A01 remains stopped by the user’s explicit instruction; await ChatGPT acceptance.

| ID  | Owner stage                                           | RED / acceptance and closure condition                                                                                                                                                                                                                         |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H05 | A02/A03/A06; A11 narrow read-only bridge if necessary | Real M08 selected facts/source IDs/revisions/null/unit/coordinate/relationship/Script/Location/asset invariance; explicit GAP/partial and required-gap rejection; query filtering before paging; no duplicated fact store.                                     |
| H06 | A05/A08/A09                                           | Exact target modelVersion and separately versioned capability provenance; planning provider independent; unknown≠supported, reserved/unsupported block; per-family mode/output/duration/reference/default/provider mismatch behavior. No fake cloud support.   |
| H07 | A05/A10/A11, real-runtime closure A14                 | Origin project/session/request token; switch/close/reopen/cancel/late result race cannot write another scope; immutable user edits, append-only Versions, single active, separate stale/default/selected/latest, guarded IPC parity/readOnly/source ownership. |
| H08 | A01/A07/A11, actual Electron closure A14              | Exact final dependency/runtime source+hash pin; root-only ESM in main, complete sealed knowledge assets; isolated Node/Electron native binaries and cache; actual packaged public generation/restore path. Node smoke alone is insufficient.                   |

## Commits and verification

Commit IDs are recorded after the verified code commits below. H01/H03/H09 share one atomic lifecycle repair because parent retention, operation-wide owner mapping and archive validators are mutually dependent; H02 is independently committed. Every accepted repair has meaningful RED -> GREEN, affected tests/typecheck/lint and own-file review. Focused RED selections exclude unrelated tests through `-t`; full acceptance suites contain **zero skipped tests**. No timeout/forceExit workaround is used. Precheck changes remain independent of sealed M08 and no integration branch is created before readiness.

| Commit                                     | Accepted scope                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `e07d49eb7585f32ed45101dee6195049594b488f` | PRECHECK gates and A01–A14 execution plan only                                                            |
| `df0602c3196b398da123c3ea294de11aa1cbe1a3` | H02 actual migration ledger, atomic pending migrations, protected readonly client/session, native harness |
| `35f25c9e0ee8bbf49566fa226ed4b006252df32e` | Atomic H01/H03/H09 populated lifecycle repair and native regressions                                      |
| `387de00d427f1c065b224481716138ab9fad4f74` | Retained tests split below 300 lines; external root-consumer input fixture retained                       |

New native fixtures/tests and external H04 fixtures were split to meet the 300-line limit in [DEVELOPMENT_RULES.md](../../DEVELOPMENT_RULES.md). The Project suite remains **243 tests** across 17 files; the Desktop suite remains **329 tests**. No assertions or cases were removed. Final Project/Desktop typecheck/lint and complete suites pass after restructuring. Pre-existing larger production files were kept within the authorized minimal repair scope.

Eight affected package suites pass: Database **1300**, Project **243**, Asset **231**, Character **133**, Story **261**, Script **563**, Location **103**, Desktop **329** = **3163 accepted tests**, zero failures/skips. The broad eight-package run passed 3161/3161 before two final restore boundary tests; Project and Desktop full suites were rerun after that change and passed 243/243 and 329/329. All eight package typecheck/lint commands pass; subsequent Project/Database TypeScript builds and Project/Database/Desktop lint/typecheck pass after the last edit. Desktop main build passes and includes Script lifecycle registration. Root `pnpm run format:check` is checked explicitly; inherited Git hook configuration remains unchanged.

An independent preliminary review identified the spatial-area soft reference, supplied-connection identity and required Asset payload gaps; those were corrected and covered by native tests. The reviewer could not perform a final post-fix review because its delegated turn hit a usage limit; parent diff inspection and fresh affected tests are recorded, not presented as an independent final approval. No merge, release or sealed-tag operation is performed. Evidence commands, selected failure counts and log checksums are recorded in [M09_PRECHECK_EVIDENCE.md](M09_PRECHECK_EVIDENCE.md).

## Accepted H04 patch provenance and final proof

- Workstation recorded baseline HEAD: `9131202` (this report and fixture move belong to the next independent PRECHECK commit; obtain its exact ID with `git log -1`).
- Core base: `f7bb221937cadec840190a58c100178b881c1b70`, frozen 2.1.0 original seal retained.
- Core patch version: `2.1.1`; final source commit: **16361fb78faae4bfc268e6d0315b44544ecc9f1b**; package metadata `sourceCommit`: **16361fb78faae4bfc268e6d0315b44544ecc9f1b**.
- Final ZIP path: **D:\hairuibo-worktrees\hairuibo-director-core-h04\.tmp\h04\hairuibo-director-core-v2.1.1.zip**; SHA-256: **588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1**; inventory fingerprint/count: **1684 ZIP entries; 1683 inventory assets; fingerprint 4bf40765911b70d856858e77ab94df2e152324e21539909cf1d64e64a2c58a23**.
- Full official Core suite: **1479/1479 PASS; fail/cancelled/skipped/todo=0; duration 1091313.8433ms; observed EXIT0; .tmp/h04/core-full-tests-final.log SHA256 a5cd38a0f179394d02f568a4a32dba6cc5ffdfcbc435ff7c79a0f9791236fe20**. Historical 1459 and partial/superseded runs are not new release acceptance.
- Typecheck / authored AST lint / build / six dependency pins / release text scan: **npm run typecheck, npm run lint (321 authored AST files, 0 errors), npm run build, six pinned knowledge dependencies and release-text scan all EXIT0; .tmp/h04/core-{typecheck,lint,build,dependencies,text-scan}-final.log**.
- Final ZIP-only legacy safety verifier and committed-ZIP external neutral consumer: **final ZIP verifier EXIT0; baseline 11/11, poison 11/11; observed reads 242058/242058; externalProjectReads=0; attested roots=7; missing6 + tampered6 + own-runtime1 all reject; .tmp/h04/core-zip-verification-final.log; final committed-ZIP external consumer 2/2, fail/cancelled/skipped/todo=0, observed EXIT0; .tmp/m09/logs/h04-upstream-root-final.log SHA256 af40f9cde378cc99df368cba024e3e4354f24669db15dc58f1583ba75361e089; root inventory/source audit PASS and root TypeScript consumer PASS**. Candidate consumer 2/2 does not fill these.
- Core manifest `canonicalIntegration.role` is marked as the legacy H3 route; `neutralPlanning` describes the new accepted path, and compatibility IR describes `/2` carrying the rich `/1` archive. **PASS; 338 runtime exports exactly match the final extracted manifest, every inventory byte/hash matches**.
- The tracked `dist` at Core base f7bb221 lagged its already shipped source/build. Rebuilding therefore changes unrelated PromptVariant/target-platform tracked outputs without changing their source. Parent compared `dist/prompt-variant/identity.js`, `dist/prompt-variant/types.d.ts`, `dist/target-platform/compiler-adapters.js`, and `dist/director-ir/public-integration.js` against the extracted formal 2.1.0 ZIP: equal SHA-256 bytes. Those outputs synchronize the already released baseline into Git, not a new H04 contract change. Full comparison covers **39** generated differences: **17** `.js`/`.d.ts` outputs match the formal 2.1.0 ZIP exactly; **22** `.map` outputs differ only in their `sources` relative path; mappings and all other keys are identical. Log `.tmp/h04/sealed-baseline-generated-artifacts.json`, SHA-256 `1d17925f9855f5f6deefe0e469f222efea74efbf5776faad3c18aee4e4534e25`. No PromptVariant/target-platform source contract was changed by this baseline synchronization.

## Fresh workstation foundation recheck after fixture boundary move

`.tmp/m09/logs/h04-foundation-recheck-final.log` freshly runs all eight affected packages: Database1300, Project243, Asset231, Script563, Character133, Location103, Story261, Desktop329 = **3163/3163 PASS, zero failures/skips**, observed **EXIT0**. Log SHA-256: `02c656f64373ae74196ea043aecd68e48e7fe97b994c9afd695e1d7bf1251ba8`. This is one new complete eight-package run, not the older 3161 plus selective reruns.

The native cross-owner fixture moved from `apps/desktop/src/main/ipc/project-cross-owner-native-fixture.ts` to `apps/desktop/src/main/ipc/testing/project-cross-owner-native-fixture.ts`. Direct comparison with `git show 9131202:<old path>` confirms byte equality; SHA-256 `562ebbbe5697503261cf4ac2a1020646f6277fe7ea90d5d0c0da718a98e3696e`. Only consumers' fixture import paths change. Production B18 boundary scanner is unchanged; test support belongs under `ipc/testing`, without scanner exemptions or deleted tests. Existing lint/typecheck boundary logs remain under `.tmp/m09/logs/h04-boundary-fixture-*.log`; **Desktop typecheck/lint EXIT0 in h04-desktop-{typecheck,lint}-final.log; root format:check PASS/EXIT0 in h04-precheck-format-final.log**.

External candidate root proof log SHA-256: `73ed8c9765e081c80f13ff2d8a31474068a50008d6e24f5c68e57925917e364b`. Live provider/Electron packaging is not executed by deterministic Node fixtures. A01 production Core installation, IPC, persistence and UI remain unstarted.

## Final required FLAGS

All required flags below are backed by the new full suite, final committed package and external root consumer.

```text
H04_ROOT_CAUSE_CONFIRMED=YES
H04_RED_TEST_CONFIRMED=YES
MODEL_NEUTRAL_PUBLIC_PLANNING_API=YES
H3_SPECIFIC_LOGIC_BEFORE_ADAPTER=NO
PRIVATE_CORE_IMPORTS=0
CORE_FULL_TEST_PASS=YES
CORE_TYPECHECK_PASS=YES
CORE_LINT_PASS=YES
CORE_BUILD_PASS=YES
CORE_PACKAGE_VERIFY_PASS=YES
H01_RECHECK=PASS
H02_RECHECK=PASS
H03_RECHECK=PASS
H09_RECHECK=PASS
H04_CLOSED=YES
BLOCKERS_COUNT=0
PREDEV_HIGH_RISKS_REMAINING=0
M09_READY_FOR_FORMAL_DEVELOPMENT=YES
```

Current stop boundaries are already fixed: `FORMAL_A01_STARTED=NO`, `INTEGRATION_M09_CREATED=NO`, `CORE_FROZEN_RELEASE_CHANGED=NO`, `STAGE_OWNED_HIGH_REMAINING=4`, `M09_MODULE_COMPLETE=NO`, live provider=`NOT_EXECUTED_DETERMINISTIC_FIXTURE_ONLY`. H04 is CLOSED; predevelopment HIGH=0 and readiness=YES. These flags authorize no A01 action in this task; the requested STOP remains.

STOP comes from the user's authorized PRECHECK boundary. Do not create integration/m09; do not begin A01; wait for ChatGPT acceptance. No M09 final tags, completion claim, M10 or M14 work is authorized here.

CORE_H04_BASE_HEAD=`f7bb221937cadec840190a58c100178b881c1b70`

CORE_H04_FINAL_HEAD=`16361fb78faae4bfc268e6d0315b44544ecc9f1b`

Core commit message: `fix(core): expose model-neutral public planning path`.
