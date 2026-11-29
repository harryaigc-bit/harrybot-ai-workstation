# Pre-M14 Complete Remediation and Interface Finalization — Report

| Item            | Value                                                                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch          | `pre-m14-complete-remediation` (from `pre-m14-g01-g02-core-interface-repair` at `eead9d9`)                                                                                                                     |
| Worktree        | `D:\hairuibo-worktrees\hairuibo-pre-m14-complete`                                                                                                                                                              |
| Result          | **`PRE_M14_BACKEND_READY=NO`** for the whole approved scope, because ten product decisions are open (`PRE_M14_FINAL_API_GAP_REGISTER.md` §3); everything that is decided is implemented, tested and documented |
| Full regression | PASS: exit 0, 104 / 104 tasks, 0 cached, 5741 tests passed, 0 failed (baseline 5574, +167); see `PRE_M14_FULL_REGRESSION_REPORT.md`                                                                            |
| Temporary files | all under `.tmp/pre-m14-complete/` of the worktree (nothing on the Desktop)                                                                                                                                    |

## 1. What was done

The continuous task closed the audit gaps whose specification is settled and recorded the rest as exact decisions. Work in commit order:

| Commit    | Change                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `36c6eef` | G-12 character AI integrity (no false success); R-6 elevation mapping and R-13 2D images for the World Map; World Map errors use the common transport                     |
| `a746e9c` | G-03 provider, model and credential settings: single Prompt API, several video providers, OS-encrypted API key, read-only connection test                                 |
| `562c70f` | G-06 screenplay IPC: 28 channels with the project-scoped registrar, checksum-verified version restore, reference preservation                                             |
| `a0baa21` | G-08 canonical character relationships (table, service, 4 channels, clone / import remap)                                                                                 |
| `ee4f680` | G-07 ten libraries, category tree (≤ 3 levels), generic validated entries                                                                                                 |
| `b801103` | G-01b sender and open-Project guard in front of every legacy handler                                                                                                      |
| `d0eb6c0` | Runtime-evidence interface atlas and the complete Electron smoke (Movie + Short Drama project, restart)                                                                   |
| `c2b7920` | G-11 story profile (主题, 核心冲突, 目标时长, 目标集数, 目标观众), scene purpose; specific Chinese texts for four library error codes                                     |
| `b1ff41f` | G-11 story cast (故事定位, 在故事中的目标, 关联场次) and Beat titles                                                                                                      |
| `8a0171e` | G-11 作品 link: new 作品 without category, one-time category lock that creates and binds the same-named 角色库合集 and adds the 作品集 work, name sync in both directions |
| `5d7dfc6` | 作品 lock rollback / duplicate / adoption / isolation tests, final atlas classification of the unserved channels, verification scripts, test fix                          |

Documents: this report, `PRE_M14_FINAL_INTERFACE_ATLAS.md` (+ `.csv`), `PRE_M14_FINAL_API_GAP_REGISTER.md`, `PRE_M14_OPEN_DESIGN_HANDOFF.md`, `PRE_M14_FULL_REGRESSION_REPORT.md`, `PRE_M14_FINAL_STAGE_LEDGER.md`, and the updated `PRE_M14_REMAINING_API_GAPS.md`.

## 2. Findings worth knowing

1. **The approved writing-desk instruction needed a real backend.** The 作品 category lock with its bound collection and 作品集 work was described as "UI expression only" in the prototype; with the existing code only half of it existed (`create-work` always created a new story). It is now one transaction (`setWorkCategory`) plus two database triggers that keep the names equal, native-tested including clone and export → import.
2. **A regression-class defect was found by the package tests and fixed.** Four library error codes (G-07) fell back to the generic text; the repository's "every registered code has a specific Chinese message" test caught it when the touched packages were tested, and the messages were added.
3. **A sealed-contract limitation was found and documented, not changed (G-01c).** Prompt, Portfolio, Workflow and Execution handlers reject with an envelope object that Electron reduces to `[object Object]` (observed in the built app); a sealed test asserts their exact message. The current Renderer shows its own Chinese status for them. Changing the transport is a decision for the user.
4. **Honest AI surface.** Character AI and screenplay AI writing answer "not available" and never report success; `getAiWritingCapabilities` says so.

## 3. Verification performed

| Check                                                                          | Result                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Native suites with production migrations and real handlers                     | G-01b, G-03, G-06, G-07, G-08, G-11 (profile, cast, 作品 link), G-12, R-6 / R-13 — all in the regression below                                                                                                                                                                                                                                                                       |
| Migration suites (fresh, upgrade, idempotent, rollback, constraints, triggers) | G-07, G-08, G-11 cast, G-11 work link; sealed M05 / M06 down-migration tests unchanged and green                                                                                                                                                                                                                                                                                     |
| Built Electron app, two launches with a restart, Movie and Short Drama project | PASS: IPC error display, project create / reopen, provider settings against a local mock endpoint (no network), encrypted key, screenplay persistence and restore, character relations, library CRUD, story profile / cast / Beat title, 作品 lock and rename, asset import → terrain bind → normalize, elevation refusal, portfolio `create-work`, no page / console / fatal errors |
| Persisted-data verification after the app closed (Node ABI)                    | PASS: 36 production migrations in both projects, relation / script / cast / profile / link rows, registry rows, provider row, one credential ciphertext file, the API key found in none of 65 files                                                                                                                                                                                  |
| Interface atlas (runtime evidence)                                             | 557 channels; 549 served and exposed through Preload; 8 declared and not served (G-06b, G-06c)                                                                                                                                                                                                                                                                                       |
| Prettier                                                                       | whole repository passes (pre-commit hook on every commit)                                                                                                                                                                                                                                                                                                                            |
| Seal and branch audit                                                          | see §5                                                                                                                                                                                                                                                                                                                                                                               |

## 4. Requirement-by-requirement verification

Evidence is the production implementation plus the test that exercises it with production migrations and real services; a green build alone was not used as evidence. "Electron" means the built-app smoke (`scripts/pre-m14/complete-runtime-smoke.mjs`).

| Requirement                           | Production implementation                                                                                         | Test evidence                                                                                                                                                                                                | Status                                                                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| G-01 legacy IPC errors                | `legacy-ipc-boundary.ts`, `ipc-rejection.ts`                                                                      | G-01 native suites, `pre-m14-g01b-legacy-guard`, `ipc-rejection.test.ts` (every registered code has a specific Chinese message), Electron (real React error display)                                         | PASS_WITH_DOCUMENTED_LIMITATION (G-01c)                                                                              |
| G-01b sender / open-Project guard     | `configureLegacyIpcGuard`                                                                                         | `pre-m14-g01b-legacy-guard.native.test.ts`                                                                                                                                                                   | PASS                                                                                                                 |
| G-02 secure project entry             | `project-entry-handlers.ts`                                                                                       | `project-entry-handlers.native.test.ts`, Electron (Movie + Short Drama, close, reopen after restart)                                                                                                         | PASS_WITH_DOCUMENTED_LIMITATION (G-02b)                                                                              |
| G-03 provider / model / credential    | `ai-provider-settings-service.ts`, `credential-vault.ts`, `provider-connection-tester.ts`, `settings-handlers.ts` | service / vault / tester unit tests, `pre-m14-g03-provider-settings.native.test.ts`, Electron (`safeStorage`, local mock endpoint, key in none of 65 files)                                                  | PASS                                                                                                                 |
| G-04 ComfyUI endpoint                 | none (M12 sealed session-only)                                                                                    | —                                                                                                                                                                                                            | BLOCKED_BY_USER_DECISION (DEC-04)                                                                                    |
| G-05 asset import                     | `asset-file-handlers.ts`                                                                                          | earlier native suites, Electron (import → bind → normalize)                                                                                                                                                  | PASS                                                                                                                 |
| G-06 screenplay persistence and IPC   | `screenplay-handlers.ts` over `screenplay-engine`                                                                 | `pre-m14-g06-screenplay.native.test.ts`, Electron                                                                                                                                                            | PASS_WITH_DOCUMENTED_LIMITATION (autosave: not required by the approved UI; AI writing: blocked by product decision) |
| G-07 ten libraries, category tree     | `library-catalog-service.ts`, migration `pre_m14_g07_library_catalog`                                             | `pre-m14-g07-library-catalog.native.test.ts` (depth ≤ 3, move / delete rules, protected seeds), migration test, Electron                                                                                     | PASS_WITH_DOCUMENTED_LIMITATION (G-07b, G-07c)                                                                       |
| G-08 character relationships          | `character-relation-service.ts`, migration `pre_m14_g08_character_relation`                                       | native suite (direction: `fromCharacterId` → `toCharacterId`, per-character outgoing / incoming, no self relation, no duplicate label, cross-project refused, clone / export → import remap), migration test | PASS_WITH_DOCUMENTED_LIMITATION (G-08b)                                                                              |
| G-11 writing-desk profile and cast    | `story-profile-service.ts`, `story-cast-service.ts`, migration `pre_m14_g11_story_cast`                           | `pre-m14-g11-story-profile`, `pre-m14-g11-story-cast` native suites, migration test, Electron                                                                                                                | PASS_WITH_DOCUMENTED_LIMITATION (DEC-01 tabs without an entity)                                                      |
| G-11 Movie / Short Drama work linkage | `work-link-service.ts`, `adoptStoryAsWork`, migration `pre_m14_g11_work_link`                                     | `pre-m14-g11-work-link.native.test.ts`, `portfolio-production/tests/work-link.test.mjs`, migration test, Electron                                                                                            | PASS                                                                                                                 |
| G-12 character AI integrity           | `character-ai-proposal-service.ts`                                                                                | `pre-m14-g12-character-ai-integrity.native.test.ts`, Electron                                                                                                                                                | PASS                                                                                                                 |
| G-13 account / subscription / update  | none                                                                                                              | —                                                                                                                                                                                                            | BLOCKED_BY_USER_DECISION (DEC-05)                                                                                    |
| R-6, R-13                             | `world-map-app-service.ts`, `world-map-handlers.ts`                                                               | `pre-m14-world-map-image-elevation.native.test.ts`, Electron (elevation refusal)                                                                                                                             | PASS                                                                                                                 |
| Project management                    | path-free create / list / open / close / archive / health                                                         | Electron                                                                                                                                                                                                     | PASS_WITH_DOCUMENTED_LIMITATION (G-02b; DEC-10: which lifecycle operations the M14 project page exposes)             |
| Cloud / ComfyUI settings              | not created (no approved design or service)                                                                       | —                                                                                                                                                                                                            | BLOCKED_BY_USER_DECISION                                                                                             |
| World Map and Terrain compatibility   | untouched M-series code; terrain bind / normalize / pin                                                           | B16 / B18 suites, Pre-M14 native suites, Electron (pin `PINNED_CURRENT` after restart, `listWorldMaps`, `getWorldMapLimits`)                                                                                 | PASS                                                                                                                 |
| M09 – M13 integration preserved       | no change to their code                                                                                           | their suites in the full regression; Electron `portfolio.LOAD` / `MUTATE`                                                                                                                                    | PASS_WITH_DOCUMENTED_LIMITATION (live flags `NOT_TESTED_LIVE` / `NOT_EXECUTED`; G-01c)                               |

## 5. Critical data relationships

| Relationship                                 | How it is guaranteed                                                                                                                                                            | Verified by                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Work type immutability (Movie / Short Drama) | `setWorkCategory` refuses once a link row or a 作品集 work exists (`WORK_CATEGORY_LOCKED`); no command changes a work's kind; the portfolio contract has no update-kind command | native test (second choice, other category), `work-link.test.mjs` (repeat creates and changes nothing), Electron |
| Automatic character collection               | created with the work's name in the same transaction as the lock; an existing same-named collection is never adopted                                                            | native + service tests (name taken → nothing created)                                                            |
| Automatic 作品集 work                        | `adoptStoryAsWork` writes `works[{ id: storyId, kind }]` in the same transaction                                                                                                | native tests, Electron (`portfolio.LOAD`)                                                                        |
| Idempotency and rollback                     | one transaction; an injected failure on the last step leaves no collection, no 作品集 work, no link; the retry succeeds exactly once                                            | `work-link.test.mjs` (trigger-injected failure)                                                                  |
| Duplicate prevention                         | unique `story_id` and `collection_id` in `t_work_link`, `(story_id, character_id)` in `t_cast_member`, `(from, to, label)` in `t_char_relation`; `CAST_MEMBER_EXISTS`           | migration tests (constraints), native tests                                                                      |
| Story cast and Beat-title persistence        | `t_cast_member`; `metadata.title` of the beat                                                                                                                                   | native tests, clone / export → import, Electron restart                                                          |
| Category tree integrity                      | depth ≤ 3, protected system categories, move / delete rules                                                                                                                     | G-07 native test                                                                                                 |
| Relationship direction                       | directed rows; endpoints immutable                                                                                                                                              | G-08 native test                                                                                                 |
| Cross-project isolation                      | every request names the open Project; services filter by `project_id`; foreign story / character / scene ids answer not-found                                                   | all new native suites (project mismatch, unknown / foreign ids), `work-link.test.mjs`                            |
| Clone / export / import identity remapping   | story, character, collection ids remapped together (`STORY_REMAP_TABLES`, `CHARACTER_REMAP_TABLES`)                                                                             | clone and export → import cases in the relation, cast and work-link suites                                       |
| Existing-project upgrade                     | additive migrations only; each migration test runs all earlier migrations first, seeds data, then applies the new one and compares existing rows                                | migration tests B (upgrade) and C (rollback)                                                                     |

## 6. Completion flags

```text
PRE_M14_BACKEND_READY=NO                      # ten product decisions and two settings areas are open (gap register §3)
INTERFACES_READY=PARTIAL                      # every decided interface is served; see the page matrix
OPEN_DESIGN_HANDOFF_READY=PARTIAL             # delivered; pages marked READY in the handoff can be built now

PRE_M14_G01_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # G-01c sealed M09-M13 envelopes
PRE_M14_G02_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # G-02b path-bearing lifecycle channels
PRE_M14_G03_COMPLETE=YES
PRE_M14_G04_COMPLETE=BLOCKED_BY_USER_DECISION         # DEC-04
PRE_M14_G05_COMPLETE=YES
PRE_M14_G06_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # autosave not required; AI writing blocked by product decision
PRE_M14_G07_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # G-07b, G-07c
PRE_M14_G08_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # G-08b
PRE_M14_G11_COMPLETE=YES_WITH_DOCUMENTED_LIMITATION   # DEC-01, DEC-03
PRE_M14_G12_INTEGRITY_COMPLETE=YES
PRE_M14_G13_COMPLETE=BLOCKED_BY_USER_DECISION         # DEC-05

SCREENPLAY_INTERFACE_READY=YES                # 28 of 36 declared channels served; 8 classified
CHARACTER_RELATIONSHIP_INTERFACE_READY=YES
DATABASE_TEN_LIBRARIES_READY=YES
PROVIDER_SETTINGS_INTERFACE_READY=YES
CREDENTIAL_STORAGE_SECURE=YES
WRITING_DESK_INTERFACE_READY=PARTIAL          # 作品, 故事, 幕, Scene, Beat, 人物, 剧本, 版本: YES; seven tabs: DEC-01
PROJECT_MANAGEMENT_INTERFACE_READY=PARTIAL    # create / list / open / close / archive / health YES; DEC-10 for the rest
WORLD_MAP_2D_READY=YES
WORLD_MAP_3D_CONTRACT_READY=YES
TERRAIN_SOURCE_VERSION_PROTECTION_READY=YES
TERRAIN_BINDING_IPC_READY=YES
PORTFOLIO_MAP_BINDING_READY=YES
WORLD_MAP_UI_INTERFACE_READY=YES

M09_M13_INTEGRATION_PRESERVED=YES
IPC_PRELOAD_PARITY=YES                        # 549 served = 549 exposed; parity tests green
PROJECT_LIFECYCLE_PASS=YES
SECURITY_VALIDATION_PASS=YES
ELECTRON_RUNTIME_PASS=YES
FULL_REGRESSION_PASS=YES
HISTORICAL_SEALS_PRESERVED=YES
NEW_FUNCTIONAL_REGRESSION=NO
GIT_CLEAN=YES

3D_RENDERER_IMPLEMENTED=NO
3D_TERRAIN_EDITOR_IMPLEMENTED=NO
REAL_3D_GEOMETRY_CONVERSION=NOT_IMPLEMENTED
FACS_MAINLINE_INTEGRATED=NO
LIVE_COMFYUI_EXECUTION=NOT_TESTED_LIVE
LIVE_VENDOR_GENERATION=NOT_EXECUTED
LIVE_VIDEO_GENERATION=NOT_EXECUTED
```

## 7. Repository audit

| Check                                                     | Result                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code HEAD tested by the regression and the Electron smoke | `5d7dfc63d746cb8af86242899dc18cbc0c6e2224` (`5d7dfc6`); documentation commits follow it and change only `docs/`                                                                                                                                                                                             |
| Seal tags                                                 | 42 tags, none created or moved; the newest tag is dated 2026-10-11 (before this task). `M09-FINAL-SEALED` `6c0c79d`, `M10-FINAL-SEALED` `cef3c39`, `M11-FINAL-SEALED` `afcf2a3`, `M12-FINAL-SEALED` `74f5a61`, `M13-FINAL-SEALED` `3e77b7b` and the lower-case `m09-final` … `m13-final` tags are unchanged |
| `integration/m13`                                         | unchanged (tip `ab82902`, "docs(m13): final seal report", 2026-10-11); it is an ancestor of this branch; no merge into it                                                                                                                                                                                   |
| History                                                   | no commit rewritten; 20 commits on top of `integration/m13`, 11 of them in this task (plus the documentation commit)                                                                                                                                                                                        |
| Branches                                                  | no M14 branch; the independent 3D World Map / FACS lines are not merged (`FACS_MAINLINE_INTEGRATED=NO`)                                                                                                                                                                                                     |
| Final seal tags                                           | none created                                                                                                                                                                                                                                                                                                |
| M14                                                       | not started; no Renderer UI was added                                                                                                                                                                                                                                                                       |
| Working tree                                              | clean after the final documentation commit (`git status` empty)                                                                                                                                                                                                                                             |

## 8. Remaining blockers

The ten decisions of `PRE_M14_FINAL_API_GAP_REGISTER.md` §3 (DEC-01 … DEC-10), the two blocked settings areas (G-04, G-13), and the external dependency G-10 (FACS line, not merged by instruction). The smallest decision that unblocks most of M14: **DEC-01** (persist the remaining writing-desk tabs, recommended option: a generic story note entity plus the existing character timeline).
