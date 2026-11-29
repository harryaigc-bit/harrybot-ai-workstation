# Pre-M14 Writing Desk — Implementation Report (DEC-01 + G-11)

| Item             | Value                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Branch           | `pre-m14-writing-desk-professional` (from `pre-m14-complete-remediation` at `7e19812`)                                                     |
| Worktree         | `D:\hairuibo-worktrees\hairuibo-pre-m14-writing-desk`                                                                                      |
| Code HEAD tested | `9352349ab687e9f75ea023b3b06fd38c8ec4d4c3` (documentation commits after it change only `docs/`)                                            |
| Full regression  | PASS: exit 0, 104 / 104 tasks, 0 cached, 5757 tests passed, 0 failed (baseline 5741, +16); see `PRE_M14_WRITING_DESK_REGRESSION_REPORT.md` |
| Electron smoke   | PASS on the tested code (two launches, Movie + Short Drama, restart, read-only, 37 migrations verified afterwards)                         |
| Design document  | `PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md` (committed before the implementation, `6a91705`)                                             |
| Interface atlas  | `PRE_M14_WRITING_DESK_INTERFACE_ATLAS.md`                                                                                                  |

## 1. Baseline verification

The checkout, branch (`pre-m14-complete-remediation`), HEAD (`7e19812`), clean working tree and Git ancestry matched the reported baseline; no other Pre-M14 task or test process was running. A dedicated worktree and branch were created from that HEAD and dependencies were installed from the lockfile. All temporary output stayed under the worktree's gitignored `.tmp/`.

## 2. Final professional design decisions

The first-draft concept names were evaluated, not adopted as a schema (design §5):

| Reference concept                            | Decision                                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| WorldRule, Organization / Faction, WorldFact | consolidated into one `WorldEntry` (`RULE`, `FACTION`, `SETTING`) with typed character and location links                                |
| StoryEvent                                   | dedicated `Event` with typed links to scenes, beats, characters; chronological key authored, narrative order derived                     |
| CharacterStateChange                         | dedicated `ArcPoint` (dramatic transition) with optional links to event, scene, G-08 relation and library `CharacterState`               |
| StoryNote                                    | one generic typed `Note` (`RESEARCH`, `NOTE`, `COMMENT`, `CONTINUITY`, `ANALYSIS`) with one optional anchor and Asset Engine attachments |

Canon rules: `status` (`CANONICAL`, `DRAFT`, `SUPERSEDED`) and `origin` (`USER`, `IMPORTED`, `AI_SUGGESTION`). A model suggestion can only be created as a draft, promotion is an explicit author update that stamps `confirmed_at`, the Renderer can never set `origin`, and the database itself refuses an unconfirmed AI suggestion as canon. The 分析 tab is a computed overview, never stored.

## 3. Existing systems reused (nothing duplicated)

Story / Work (`StoryService`, `WorkLinkService`, the 作品 lock flow, unchanged and verified), Story Engine outline, Screenplay Engine (documents only as anchors / word count), Character Engine and `StoryCastService`, G-08 relations, Asset Engine (`t_asset_reference`, target type `STORY_NOTE`), Location Engine, Portfolio (untouched), the project-core clone / import remap, the project-scoped IPC registrar. The M05 character timeline was deliberately **not** reused for story events (project-wide, library-owned, no scene link). Sealed Director Core, M09 fact bridge and every M09–M13 package were not modified.

## 4. What was introduced

| Kind                                | Items                                                                                                                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration                           | `pre_m14_g11_writing_desk_domain`: `t_wd_world_entry`, `t_wd_world_link`, `t_wd_event`, `t_wd_event_link`, `t_wd_arc_point`, `t_wd_note`; three clean-up triggers (design §19)                           |
| Services (`@hairuibo/story-engine`) | `WritingWorldService`, `WritingEventService`, `WritingArcService`, `WritingNoteService`, `WritingOverviewService`, `WritingDeskContextService`, shared `writing-desk-common`                             |
| IPC                                 | `WRITING_CHANNELS`: 23 channels (world 6, event 6, arc 4, note 6, overview 1); handlers `writing-handlers.ts` through the project-scoped registrar                                                       |
| Preload                             | 23 methods (`listWritingWorld` … `getWritingOverview`), listed in the interface atlas                                                                                                                    |
| Error codes                         | 11 `STORY_E_091x` / `092x` codes with specific Chinese messages                                                                                                                                          |
| Lifecycle                           | remap entries for all six tables (`STORY_REMAP_TABLES`), `STORY_NOTE` in the Asset contributor target map                                                                                                |
| Director Core boundary              | `WritingDeskContextService.build` → `WritingDeskStoryContext` (`hairuibo-writing-desk-context/1`), provenance on every item, drafts / suggestions / notes only on request, SHA-256 fingerprint, `gaps[]` |

## 5. Ownership and Movie / Short Drama

Every Writing Desk row has `story_id` (the 作品) and `project_id`; every service call filters by both and every link target is checked to belong to the same Project and, for outline objects, to the same story. The 作品 category lock, bound collection, 作品集 work and name sync were verified against the production code and tests (`WorkLinkService`, `work-link.test.mjs`, `pre-m14-g11-work-link.native.test.ts`) and **not** reimplemented; Writing Desk entities attach to the same story id before or after the lock. A Movie and a Short Drama project were built with the same domain in native tests and in the Electron smoke; nothing crosses between them (cross-story and cross-project requests answer "故事不存在" / project mismatch).

## 6. Director Core context readiness

`WRITING_DESK_DIRECTOR_CONTEXT_CONTRACT_READY=YES` for the **contract and the read-only service**: tested for provenance classes, option gating, determinism, fingerprint sensitivity, no writes, cross-project refusal and equality of the content after clone / import. The adapter to the sealed Core input is documented (design §13) and deliberately not implemented (G-11d).

## 7. Tests added

| Suite                                                                                  |            Tests | What it proves                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------- | ---------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pre-m14-writing-desk-migration.native.test.ts` (production runner)                    |                4 | fresh, upgrade (existing data verbatim), idempotent + rollback, constraints (kinds, AI-not-canon CHECK, one link target, one anchor, uniques), cascades / fall-back to NULL                                                                                                                          |
| `pre-m14-writing-desk.native.test.ts` (real handlers, Movie + Short Drama, real Asset) |               11 | world / events / arc points / notes / overview, canon and origin rules, Director context, guards (foreign sender, other project, no project, read-only for all 18 write channels), soft-deleted outline objects, close / reopen, clone, export → import with identity remapping and attachment remap |
| existing sealed M05 / M06 down-migration tests                                         | unchanged, green | the trigger design (design §19) satisfies them                                                                                                                                                                                                                                                       |

A mutation check confirmed the lifecycle test has teeth: removing the `STORY_NOTE` target from the Asset contributor makes it fail.

## 8. Electron runtime evidence

The built desktop app was driven through Playwright with real Main, Preload, sandboxed Renderer, BrowserWindow sender and SQLite; only the native dialog result was injected. No AI endpoint was used. Scenario, ABI handling (`pnpm native:electron` → run → `pnpm native:node`) and the persisted-data verification are in `PRE_M14_WRITING_DESK_REGRESSION_REPORT.md` §4.

## 9. Regression

Forced full run on `9352349ab687e9f75ea023b3b06fd38c8ec4d4c3`: 104 / 104 tasks, 0 cached, exit 0, 5757 tests passed (+16 over the 5741 baseline), no package below its baseline. Per-package table in `PRE_M14_WRITING_DESK_REGRESSION_REPORT.md`.

## 10. Known limitations

G-11d … G-11h and the carried G-11b / G-11c (see `PRE_M14_FINAL_API_GAP_REGISTER.md`). Not part of this task: a UI, a Director Core adapter, workspace-state persistence (DEC-03), any model call.

## 11. Commits

| Commit                 | Change                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `6a91705`              | professional design document (before any implementation)                                                 |
| `7bf9fb0`              | migration, six services, 23 channels, Preload, handlers, remap, tests                                    |
| `9352349`              | Electron smoke scripts, interface atlas of 580 channels                                                  |
| (documentation commit) | design delivery notes, implementation report, regression report, atlas, gap register and handoff updates |

## 12. Historical seal verification

| Check             | Result                                                                                                                                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tested code HEAD  | `9352349ab687e9f75ea023b3b06fd38c8ec4d4c3`; documentation commits after it change only `docs/`                                                                                                                                                                                |
| Seal tags         | 42 tags, none created or moved; newest tag dated 2026-10-11. `M09-FINAL-SEALED` `6c0c79d`, `M10-FINAL-SEALED` `cef3c39`, `M11-FINAL-SEALED` `afcf2a3`, `M12-FINAL-SEALED` `74f5a61`, `M13-FINAL-SEALED` `3e77b7b` and the lower-case `m09-final` … `m13-final` tags unchanged |
| `integration/m13` | unchanged (tip `ab82902`); an ancestor of this branch; not merged into                                                                                                                                                                                                        |
| History           | no commit rewritten; `pre-m14-complete-remediation` and its ancestry are intact                                                                                                                                                                                               |
| Branches          | no M14 branch; the 3D World Map and FACS lines are not merged; no final seal tag created                                                                                                                                                                                      |
| Sealed packages   | no M09–M13 package, Director Core package or sealed test was modified (the sealed M05 / M06 down-migration tests pass unchanged)                                                                                                                                              |
| Working tree      | clean after the documentation commit                                                                                                                                                                                                                                          |

## 13. Flags

```text
DEC01_DESIGN_FINALIZED=YES
G11_WRITING_DESK_DOMAIN_READY=YES
WRITING_DESK_EIGHT_TAB_MAPPING_READY=YES
WRITING_DESK_WORLD_BUILDING_READY=YES
WRITING_DESK_STORY_EVENT_READY=YES
WRITING_DESK_CHARACTER_DEVELOPMENT_READY=YES
WRITING_DESK_NOTES_READY=YES
WRITING_DESK_DIRECTOR_CONTEXT_CONTRACT_READY=YES          # contract + read-only service; the Core adapter is documented, not implemented (G-11d)
WRITING_DESK_IPC_PRELOAD_READY=YES
WRITING_DESK_PROJECT_LIFECYCLE_PASS=YES
ELECTRON_RUNTIME_PASS=YES
FULL_REGRESSION_PASS=YES
HISTORICAL_SEALS_PRESERVED=YES
GIT_CLEAN=YES
```

Not claimed: a Writing Desk UI (M14), a Director Core adapter, UI workspace-state persistence (DEC-03), any model execution.
