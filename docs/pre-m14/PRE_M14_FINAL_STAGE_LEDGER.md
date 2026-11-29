# Pre-M14 Final Stage Ledger

Branch `pre-m14-complete-remediation`, created from `pre-m14-g01-g02-core-interface-repair` at `eead9d9` (baseline: 104 tasks, 5574 tests passed). Fields per task: ORIGINAL_GAP, CURRENT_IMPLEMENTATION (what exists now), REQUIRED_IMPLEMENTATION (what was still needed), DEPENDENCIES, CHANGED_FILES (main ones), TESTS, STATUS, COMMIT, REMAINING_RISK. Commit hashes are on the branch; test counts are in `PRE_M14_FULL_REGRESSION_REPORT.md`.

| Task | Scope                                        | STATUS                          | COMMIT                          |
| ---- | -------------------------------------------- | ------------------------------- | ------------------------------- |
| P00  | Baseline and preservation                    | PASS                            | `eead9d9` (base)                |
| P01  | G-01 / G-02 close, G-01b                     | PASS_WITH_DOCUMENTED_LIMITATION | `1267a51`, `eead9d9`, `b801103` |
| P02  | G-03 provider / model / credential           | PASS                            | `a746e9c`                       |
| P03  | G-06 screenplay IPC                          | PASS_WITH_DOCUMENTED_LIMITATION | `562c70f`                       |
| P04  | G-07 ten libraries                           | PASS_WITH_DOCUMENTED_LIMITATION | `ee4f680`                       |
| P05  | G-08 character relationships                 | PASS_WITH_DOCUMENTED_LIMITATION | `a0baa21`                       |
| P06  | G-11 writing-desk alignment                  | PASS_WITH_DOCUMENTED_LIMITATION | `c2b7920`, `b1ff41f`, `8a0171e` |
| P07  | G-12 integrity                               | PASS                            | `36c6eef`                       |
| P08a | Local software settings (A)                  | BLOCKED_BY_USER_DECISION        | —                               |
| P08b | Provider / model settings (B)                | PASS                            | `a746e9c`                       |
| P08c | ComfyUI endpoint (C, G-04)                   | BLOCKED_BY_USER_DECISION        | —                               |
| P08d | Cloud settings (D, G-13)                     | BLOCKED_BY_USER_DECISION        | —                               |
| P09  | World Map R-6 / R-13, 3D contracts preserved | PASS                            | `36c6eef`                       |
| P10  | M09 → M13 chain preserved                    | PASS_WITH_DOCUMENTED_LIMITATION | full regression, `d0eb6c0`      |
| P11  | Interface classification                     | PASS                            | `d0eb6c0` and the atlas commits |
| P12  | Security and persistence hardening           | PASS                            | `b801103`, `a746e9c`, `d0eb6c0` |
| P13  | Interface completeness gate                  | PASS_WITH_DOCUMENTED_LIMITATION | atlas, handoff                  |
| P14  | Open Design handoff                          | PASS_WITH_DOCUMENTED_LIMITATION | documents of this folder        |

## P00 — Baseline and preservation

- ORIGINAL_GAP: start the continuous task from the verified G-01 / G-02 result without touching history, seals, `integration/m13` or the FACS line.
- CURRENT_IMPLEMENTATION: new worktree `D:\hairuibo-worktrees\hairuibo-pre-m14-complete`, branch `pre-m14-complete-remediation` from `eead9d9`; all temporary output under `.tmp/pre-m14-complete/`.
- DEPENDENCIES: none. TESTS: initial build of the workspace. RISK: none.

## P01 — G-01 / G-02 and G-01b

- ORIGINAL_GAP: legacy handlers rejected with a plain object (`[object Object]` in the Renderer), project creation took a Renderer path, legacy handlers trusted any `projectId` and any sender.
- CURRENT_IMPLEMENTATION: `legacy-ipc-boundary.ts` (object-shape check, `IpcRejectionError` transport, sender and open-Project guard); `ipc-rejection.ts` (every registered code has a specific Chinese message; raw SQLite / path / stack text never crosses); `createProjectWithDialog`, `listProjects`, `openProjectById`.
- CHANGED_FILES: `apps/desktop/src/main/ipc/legacy-ipc-boundary.ts`, `project-entry-handlers`, `packages/ipc-contracts/src/ipc-rejection.ts`, `project-entry.ts`.
- TESTS: `pre-m14-g01b-legacy-guard.native.test.ts`, G-01 / G-02 native suites, Electron smoke (real React error display, project create / reopen after restart).
- REMAINING_RISK: G-01c (sealed M09–M13 envelopes), G-02b (path-bearing lifecycle channels).

## P02 / P08b — G-03 provider, model, credential

- ORIGINAL_GAP: no way to store provider settings or an API key; credentials could only be read.
- CURRENT_IMPLEMENTATION: `AiProviderSettingsService` (single Prompt API, multiple video providers, models, default selection, https-only except loopback with `local`, connection fingerprint), `credential-vault.ts` (Electron `safeStorage` ciphertext files `<userData>/credentials/<uuid>.bin`, reference `hairuibo-safe-storage:<uuid>`), `provider-connection-tester.ts` (read-only `GET <base>/models`, bounded, never follows redirects), 18 `settings:*` channels, Preload methods.
- TESTS: unit tests of the service / vault / tester; `pre-m14-g03-provider-settings.native.test.ts`; Electron smoke: key encrypted, never in a response, sent only to the configured address, 65 files scanned for the key in clear.
- REMAINING_RISK: G-03a (no live vendor).

## P03 — G-06 screenplay IPC

- CURRENT_IMPLEMENTATION: 28 of 36 declared channels over `screenplay-engine` with the project-scoped registrar (sender → exact schema → open Project → project id → read-only), checksum-verified version restore, reference preservation on replace / restore (`referencesKept` / `referencesDropped`), honest `getAiWritingCapabilities`.
- TESTS: `pre-m14-g06-screenplay.native.test.ts` (documents, blocks, references, versions, import / export, guards); Electron smoke (document, blocks, checkpoint, edit, restore).
- REMAINING_RISK: G-06b, G-06c, G-06d.

## P04 — G-07 ten libraries

- CURRENT_IMPLEMENTATION: migration `pre_m14_g07_library_catalog` (global scope), `library-catalog-service.ts` (ten libraries, ≤ 3 category levels, fixed 镜头库 / 光影库 first-level seeds, protected system categories and official entries), generic validated entries, 12 `library:*` channels; Global → Project use through the existing `dbentry` snapshots.
- TESTS: `pre-m14-g07-library-catalog.native.test.ts`; Electron smoke (overview, category, entry, restart).
- REMAINING_RISK: G-07b, G-07c, DEC-02.

## P05 — G-08 character relationships

- CURRENT_IMPLEMENTATION: migration `pre_m14_g08_character_relation` (`t_char_relation`), `CharacterRelationService`, 4 channels, clone / import remap entry.
- TESTS: migration native test, `pre-m14-g08-character-relations.native.test.ts` (incl. clone and export → import), Electron smoke.
- REMAINING_RISK: G-08b.

## P06 — G-11 writing-desk alignment

- ORIGINAL_GAP: no documented field mapping; the 作品 flow (new, category lock, bound collection and 作品集 work, name sync), 故事内核, 体量与受众, 场景目的, Beat 标题 and the story-side 人物 fields had no persistence owner.
- CURRENT_IMPLEMENTATION: field table in `PRE_M14_OPEN_DESIGN_HANDOFF.md` §2. New: `StoryProfileService` (story profile, scene purpose, Beat title in the existing `metadata` JSON, other keys preserved), migration `pre_m14_g11_story_cast` + `StoryCastService` (故事定位 / 在故事中的目标 / 关联场次 derived), migration `pre_m14_g11_work_link` + `WorkLinkService` (category lock, collection binding, 作品集 work adoption, bidirectional name triggers), channels `story:profile-*`, `story:scene-purpose-*`, `story:beat-title-*`, `story:cast-*`, `work:*`; story, character and collection id remap on clone / import.
- CHANGED_FILES: `packages/story-engine/src/story-profile-service.ts`, `story-cast-service.ts`; `packages/portfolio-production/src/work-link-service.ts`, `production-service.ts` (`adoptStoryAsWork`); `packages/database/src/migrations/pre-m14-story-cast-migration.ts`, `pre-m14-work-link-migration.ts`; `packages/ipc-contracts/src/story-profile.ts`, `work.ts`; `apps/desktop/src/main/ipc/story-profile-handlers.ts`, `work-handlers.ts`; Preload.
- TESTS: `pre-m14-g11-story-profile`, `pre-m14-g11-story-cast`, `pre-m14-g11-work-link` native suites (each with guard, read-only and, where relevant, clone / export → import cases), two migration native suites (A fresh, B upgrade, C idempotent + rollback, D constraints, E triggers); Electron smoke (profile, cast, Beat title, 作品 lock and rename, restart).
- REMAINING_RISK: G-11b, G-11c; DEC-01 (tabs without an entity), DEC-03.

## P07 — G-12 integrity

- CURRENT_IMPLEMENTATION: `CharacterAIProposalService` answers a Chinese "not available" for request / apply / reject and writes nothing; no `applied: true` is ever returned for a change that did not happen.
- TESTS: `pre-m14-g12-character-ai-integrity.native.test.ts`; Electron smoke. REMAINING_RISK: none.

## P08a / P08c / P08d — remaining settings

- Local software settings (A): `settings.html` defines no data contract (DEC-06). ComfyUI endpoint (C, G-04): M12 is sealed session-only (DEC-04). Cloud settings (D, G-13): no service (DEC-05). No GPU rental, deployment or marketplace operation was created.

## P09 — World Map

- CURRENT_IMPLEMENTATION: R-6 (elevation mapping get / set / clear, heightmap-only), R-13 (background and reference images by Asset id) over `WorldMapAppService`; World Map errors use the common transport; 3D contracts and terrain source version protection untouched.
- TESTS: `pre-m14-world-map-image-elevation.native.test.ts`, the B16 / B18 suites, Electron smoke (terrain bind, normalize, pin after restart, elevation refusal). REMAINING_RISK: none; 3D engine is `FUTURE_ENGINE_ONLY`.

## P10 — M09 → M13 chain

- CURRENT_IMPLEMENTATION: unchanged code of M09–M13; their suites run in the full regression; the Electron smoke exercised `portfolio.LOAD` / `MUTATE` (`create-work` Short Drama) in the built app. No automatic adoption of generated video was introduced.
- REMAINING_RISK: G-12b (live flags stay `NOT_TESTED_LIVE` / `NOT_EXECUTED`), G-01c.

## P11 — Interface classification

- `PRE_M14_FINAL_INTERFACE_ATLAS.md` / `.csv`: 557 channels, each classified and given a disposition; nothing deleted or deprecated without proof of non-use.

## P12 — Security and persistence

- Every new channel: application-window sender, exact request schema (unknown fields refused), open-Project and project-id match, read-only refusal, bounded Chinese errors without paths or SQL. API key: write-only, OS-encrypted, never logged, never in a response, never in an export. Migrations are additive; rollback drops only the new objects.

## P13 — Completeness gate and P14 — handoff

- Operation status per page is in `PRE_M14_OPEN_DESIGN_HANDOFF.md` §1–§3; the remaining blocked operations are the ten decisions of the gap register §3.
