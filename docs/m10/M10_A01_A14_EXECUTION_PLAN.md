# M10 A01–A14 implementation plan

> For agentic workers: use superpowers:executing-plans task by task in this session. User selected continuous execution; do not pause at ordinary stage gates. Final independent whole-branch review.

Goal: bind the existing M09 public engine/archive to real portfolio production hierarchy with safe persistence and frozen interaction flow.

Architecture: pure portfolio-domain contracts, portfolio-production owner and public existing fact/Prompt services, Main single-session composition and typed Renderer. Separate revisioned business snapshot and work/division Workspace state; canonical Prompt owner reused, shared transaction callback for joint publications.

Tech: existing TypeScript/SQLite/React/Vitest/Electron/Playwright, no new external dependency.

Spec: `docs/m10/M10_IMPLEMENTATION_SPEC.md`; original accepted attachment is authoritative.

## Global constraints

- m09-final/M09-FINAL-SEALED=`60c6a4e9e6383fe2755058f3de5276f7d20b3710`; new branch integration/m10 starts there CLEAN.
- New source/tests <300lines, named imports, registered HairuiboError, no any/ts-ignore, Core root only, no new planners.
- Only append migrations. Business段 duration finite-positive and unbounded by model; GenerationSegment constrained by confirmed capability.
- No copied canonical Character/Story/Asset/Prompt text, no overwriting user edits/confirmed content/history.
- Current-worktree `.tmp/m10/` logs/temp/native/store/cache; preserve all historical tags and other worktree binaries.
- No m10-final/M10-FINAL-SEALED, no M11/ComfyUI/cloudGPU/stitching/M14.

## Review focus

- Same UUID-looking foreign parent in another project/work must never be resolved by unscoped lookup (A01/A11).
- Adjacent-node deletion/reorder cannot silently retarget a段 and its manual bindings (A02/A03).
- Two段 sharing a model Variant cannot steal each other's chosen old Version or clear userEdited/stale (A04/A13).
- A replan with a changed Core Shot layout cannot overwrite a manually confirmed Shot/order/result (A06/A07).
- Async canonical Prompt publication vs Portfolio CAS/session replacement must commit both owners or neither (A04/A09/A11).

## A01 — production binding contracts

Files: new `packages/portfolio-domain/{package.json,tsconfig.json,src/index.ts,src/production-contract.ts,src/binding-contract.ts,src/production-validation.ts,src/production-validation.test.ts}` and registered Portfolio error codes.
Interfaces: `PortfolioProductionState` aggregates works/divisions/nodes/segments/prompt/character/Shot/Generation/package/result reference bindings; `assertPortfolioProductionState(value, projectId)` validates shape, identity and parent graph; `createEmptyPortfolioProduction(projectId)`.

- [x] RED real new-root contract behavior: identity uniqueness, project/work/division/segment/Shot parents, ACT vs EPISODE, bounded Core IDs, unknown/secret fields, 30/300/600s段.
- [x] Implement pure ID/provenance-only types reusing existing Story/Act identity and Prompt configuration types; no DB/runtimeCore.
- [x] Focused+affected domain/error tests, typecheck/lint/format/diff, exact commit `feat(m10-a01): add portfolio production binding contracts`, CLEAN.

## A02 — work/divisions/段 persistence

Files: append database M10 migration/registry; new `portfolio-production/src/{production-repository,production-service,production-lifecycle-contributor}.ts`, native/public service tests.
Interfaces: `PortfolioProductionRepository.load(projectId)` / prepared revisioned save, scoped Story/Act resolver, create/delete/reorder nodes/segments. Work/Act descriptors reference existing facts.

- [x] RED film ACT/short EPISODE, node-bound create/delete/legal updates/order/load and real populated clone/backup/restore/import/relocate/delete/FK/integrity/rollback.
- [x] Implement one Project snapshot/CAS and existing lifecycle contributor, no historical DDL edit.
- [x] Gates; commit `feat(m10-a02): persist portfolio acts episodes and segments`, CLEAN.

## A03 — production workspace state

Files: portfolio-domain workspace DTO and production workspace mutations/validators/tests.
Interfaces: persisted U1/U2/U3 selection, open段, node/段 order, drafts/panels/scroll; TOP/BOTTOM video defaultBOTTOM. Selection validated against live graph.

- [x] RED view switches/leave-return/reopen/draft preservation/removed selection fallback; implement persisted workspace only, hover transient.
- [x] Gates; commit `feat(m10-a03): persist portfolio production workspace state`, CLEAN.

## A04 — canonical Prompt bindings

Files: production Prompt binding service/view/CAS helper and real Core/Prompt archive tests.
Interfaces: bind exact canonical Variant/Version; edit/compile via existing M09 public APIs; scoped adoption/history/status; canonical repo.beforeCommit owns joint transaction.

- [x] RED parallel models/oldVersion adoption/manualedit/stale/reload/two段 isolation/atomic CAS failure.
- [x] Preserve complete canonical archive, refs only in Portfolio; no text clone or new Prompt engine.
- [x] Gates; commit `feat(m10-a04): bind prompt variants to portfolio segments`, CLEAN.

## A05 — real Character links

Files: production character-binding operations/source views/asset helpers/tests.
Interfaces: scoped stable Character ID, role/usage, selected real asset IDs, provenance; real name/identity/portrait view; deleted source GAP.

- [x] RED add/remove/multiple/crossproject/onecharacter-multiple段/deleted GAP/reload, implement ID-only links.
- [x] Gates; commit `feat(m10-a05): bind characters to portfolio segments`, CLEAN.

## A06 — production Shot instances

Files: production Shot operations/validation/tests.
Interfaces: stable UUID Shot instance per段, explicit Core source Shot ID/import revision, order/allowed local edits/assets/Prompt refs/manual confirmations.

- [x] RED import/order/edit/delete/restore/assets/provenance and no writes to Core history/shot database facts.
- [x] Gates; commit `feat(m10-a06): add segment shot production bindings`, CLEAN.

## A07 — Director import/replan

Files: production Director import/revision service/tests, existing root M09 APIs only.
Interfaces: immutable existing WorkspaceDirectorResult artifact, import fingerprint and revision; per-Core Shot source mapping; duplicate import no-op; replan conflict/manual preservation.

- [x] RED61/90/300s段/multipleShots/duplicate import/replan/preserved confirmed content/immutable provenance.
- [x] Gates; commit `feat(m10-a07): bind director planning to portfolio production structure`, CLEAN.

## A08 — generation bindings

Files: production generation-binding service/tests.
Interfaces: existing createWorkspaceExecutionHandoff(capability) → UUID bindings with distinct Core segment IDs/modelVersion/mode/duration/order/Prompt/asset/capability provenance/state.

- [x] RED H3/nonH3/different limits/order/load/model switch samefacts/business duration invariant; no manual timing algorithm.
- [x] Gates; commit `feat(m10-a08): bind generation segments to shots`, CLEAN.

## A09 — package bindings

Files: production execution-binding service/tests.
Interfaces: existing buildWorkspaceExecutionPackage + canonical storage; precise generation/Version/target/capability linkage; immutable history/current adoption.

- [x] RED create/history/adopt/invalidVersion/invalidSegment/crossProject/reload/joint publication rollback/credentials forbidden.
- [x] Gates; commit `feat(m10-a09): bind execution packages to generation segments`, CLEAN.

## A10 — video result links

Files: production result operations/source resolver/tests.
Interfaces: result UUID →generation/package→actual scopedAsset/Version, success/failure/missing/duration/provenance/history/adopted; segment aggregate and video preference.

- [x] RED result history/adopt/failed-noasset/missingfileGAP/reload/defaultBOTTOM/TOP, no stitching or real generator.
- [x] Gates; commit `feat(m10-a10): add portfolio video result bindings`, CLEAN.

## A11 — Main/IPC/preload

Files: new IPC Portfolio DTO/channels, Main scoped factory/guard/handlers/source readers and preload methods; security/parity tests.
Interfaces: typed load/work/division/node/段/workspace/prompt/character/Shot/import/generation/package/result operations; shared ProjectSession only.

- [x] RED invalidUUID/boundedarchiveID/crossproject/work/parent/closed/readOnly/malformed/lateasync/session/CAS/sanitizederror/preload parity.
- [x] Gates; commit `feat(m10-a11): add portfolio production services ipc preload`, CLEAN.

## A12 — frozen production page connection

Files: focused `apps/desktop/src/renderer/portfolio/` U1/U2/U3/timeline/段 Prompt/Character/Shot/video views, typed store/api, existing App navigation.
Interfaces: canonical returned views and typed mutations only; existing shell, frozen linear/node+/delete/panel/card/TOP-BOTTOM interaction, movie幕/short集/段中文.

- [x] Consume resolved user handoff M10_OPEN_DESIGN_CONTRACT.md; add React production UI explicitly authorized by70dbe30d, reuse existingU1, no prototype runtime.
- [x] RED U2platform→work→ACT/EPISODE/overview, node12字/drag/add/edit/delete/noncrossing/data-preservation,+/quick段 switch, panels1:1.35:1, manualCharacterSync/card, videoBOTTOM/TOP/small16:9, save success/failure/retry, restore/Renderer noCore/Node/DB.
- [x] Gates; commit `feat(m10-a12): connect portfolio segment production workspace`, CLEAN.

## A13 — actual E2E/restore

Files: `scripts/m10/` isolated native seed/local testtransport/real production Electron driver/postcheck, Movie+ShortDrama E2E.
Interfaces: real Main/preload/Renderer, actual Story/Character/media/Prompt archive and production repository; error monitor; no live execution assertion.

- [x] RED full hierarchy/plus/edit/adopt/import/multiple generations/package/local result/leave-U1-U2-U3/restart restore and all manual data/order/duration invariants; H3+nonH3.
- [x] Gates; commit `test(m10-a13): add portfolio production end to end coverage`, CLEAN.

## A14 — final regression/report

Files: stage reports/ledger/plan, `docs/m10/M10_COMPLETION_REPORT.md`, runtime scripts if meaningful RED→GREEN owner fix needed.

- [x] Fresh focused/affected/full workspace5128/5128 failed0, Core1483/1483 and integration failed0, typecheck/build/lint0/0; migrations/lifecycle/IPC/Renderer verified.
- [x] Fresh actual Electron Movie/Short/ACT/EPISODE/timeline+/panels/Versions/stale/userEdited/Shot/generation/package/result/U1U2U3/restart/>30s/H3/nonH3; four DB FK0/integrityok/crossproject0/global0.
- [x] Independent final branch review and rechecks; five real findings RED→GREEN and cold type-reference cycle fixed; all34 old seals/private0/noM14/noM11/19historicalmigrations/no M02–M09 regression verified.
- [x] Full Prettier/diff PASS; A14 `38c4fe27212e1f91b11eb106dc07520cd03dc838`, observed CLEAN. Completion-report commit lists actual14SHAs; post-report CLEAN/ancestry/seal audit is the final delivery check. STOP, no finaltags.
