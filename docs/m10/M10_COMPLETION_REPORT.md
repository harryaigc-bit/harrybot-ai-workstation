# M10 completion report

M10 A01–A14 is complete and ready for ChatGPT final review. Implementation and verification ran in `D:/hairuibo-worktrees/hairuibo-m10`, branch `integration/m10`. Final delivery stops here; no `m10-final`/`M10-FINAL-SEALED` tag, M11 development or M14 redesign.

## Baseline, source and delivery identity

- `m09-final^{}` / `M09-FINAL-SEALED^{}`: `60c6a4e9e6383fe2755058f3de5276f7d20b3710`.
- `m08-final^{}`: `9b5b0a1f242eae2d24ed529880a96aaf71c48970`.
- Verified integration/m10 code HEAD / A14: `38c4fe27212e1f91b11eb106dc07520cd03dc838`, observed CLEAN immediately after the A14 commit.
- Delivery HEAD is the subsequent commit containing this completed report and the completed ledger/plan. Resolve it with `git log -1 --format=%H -- docs/m10/M10_COMPLETION_REPORT.md`; final `git rev-parse integration/m10` must equal that commit. Its literal SHA and post-commit CLEAN/ancestry/audit results are recorded in `.tmp/m10/artifacts/m10-final-delivery.json` and the final delivery response. This avoids confusing the verified code HEAD with the later documentation commit or trying to embed a commit's own hash inside its contents.
- PRECHECK checkpoint: `f29cd5bac29a33204f1271273b003dab6ca0f92d`; fresh baseline4962/4962 tests passed. PRECHECK initially observed CLEAN and initialized this isolated worktree at the exact M09 baseline.

| Stage | Commit                                     | Delivered boundary                                   |
| ----- | ------------------------------------------ | ---------------------------------------------------- |
| A01   | `f6b238f1a731c594f0a73e1229a5bfce5e354668` | Public Portfolio contracts                           |
| A02   | `f3e5761de549170fea1822ca15ecd71803847ccc` | Native hierarchy/timeline/node/segment persistence   |
| A03   | `e292648b023912bb0113f187f69ffa3f7bb7afd5` | Separate Workspace and edit draft restoration        |
| A04   | `7f2fdae37a2ee03faac9264d486e21b7c5591f72` | Canonical Prompt Variant/Version bindings            |
| A05   | `e45cf2463df3674ca553c1e011a602fd9614bbcd` | Character associations and manual Work snapshot sync |
| A06   | `c4de9180dc3c60fcc019a1a8eb9b28c99b99390f` | Segment Shot instances and immutable source links    |
| A07   | `cb2784ec069844085bfed5cc52b677cf1987d52e` | Accepted public Director Planning import             |
| A08   | `f5946417702365790e288bd6b3cf2bf956f1ce1f` | Capability-bound GenerationSegment bindings          |
| A09   | `028e6b2171832919433cb5f17d388a3ee39c1100` | Canonical GenerationExecutionPackage bindings        |
| A10   | `59397d40ff702e6c4e88e6964f227046138176f2` | Exact VideoResult/AssetVersion adoption              |
| A11   | `38f5a18a8718447aa35b9271d1083114e2bd44fb` | Scoped Main/IPC/Preload                              |
| A12   | `11a8315c87b441e39c69016119b6459e79828504` | Authorized frozen Open Design React U2/U3            |
| A13   | `18a376679537ea37bf619a685e9b7a7d94d61138` | Actual Electron and restart coverage                 |
| A14   | `38c4fe27212e1f91b11eb106dc07520cd03dc838` | Full regression, review repairs and final audit      |

All14 stage commits and both sealed baselines are ancestors of the delivery branch. Each stage followed focused/affected gates and its checkpoint; final full verification supersedes intermediate diagnostic runs.

## Core dependency

Core runtime source remains `2df804412b0e81545490d063aab87f96df449896` in its actual CLEAN worktree `D:/hairuibo-worktrees/hairuibo-director-core-m09-pacing`. Package root `@prompt-skills/h3-prompt-director`; no consumer imports its private files. No regeneration from16361fb.

| Artifact                                                       | Exact SHA256                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Final Core ZIP                                                 | `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d` |
| `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz` | `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78` |

`metadata/M09_CORE_DEPENDENCY.json` and the actual Desktop/Prompt Engine/Prompt Domain direct dependency pins match the same final archive. Prompt Workspace consumes the existing Engine. Root export/archive checks passed; metadata, vendor archive and knowledge system are unchanged from M09. The ZIP used for verification is a byte-identical isolated copy inside this worktree.

## Portfolio structure, Movie ACT and Short Drama EPISODE

Pure contracts are in `@hairuibo/portfolio-domain`; native services and public operations are in `@hairuibo/portfolio-production`. Existing Story/Act stable identities remain the narrative source. A Work identifies its actual Story and explicit MOVIE/SHORT_DRAMA kind; its Division identifies its actual Act and ACT/EPISODE business kind. No new Script, Scene, Character or narrative Shot fact owner.

Timeline owns finite-positive business duration and display scale. Active ordered boundary Nodes have stable UUIDs, maximum12 Unicode-character labels and noncrossing times. Adjacent nodes form business Portfolio Segments, distinct from Scene/Sequence/Shot/model generation/task identities. Add/edit/drag/delete and minimum-two-node validation retain archived segments and bindings rather than retargeting confirmed history. Midpoint `+` opens the corresponding segment management; quick buttons select the same stable segment.

Business duration has no model maximum and no15-second warning. Actual Movie segment600s, Short Drama segment1200s, plus tail extension/total1200s and1800s passed. Display scales0.6/1/1.6 alter the timeline view without changing business node facts. Public Director import also covers61/90/300-second input cases.

## Bindings and accepted Director Planning

| Binding                | Ownership and verified behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt Variant/Version | ID-only links to the single existing M09 canonical archive. Actual descriptor Variant IDs and immutable Version IDs, active/adopted distinction, configurations, model history, source provenance and explicit replacement confirmation. Manual edits/model recompilation append Versions; joint canonical/Portfolio publication rolls back on guard/CAS failure.                                                                                                                                     |
| Character              | Canonical Character/State/Asset source remains existing public services. WorkCharacterSnapshot is the authorized narrow versioned projection with name/identity/portrait references, not a second biography/library. Role/usage/state/assets/costume/props/relationships stay manual. Library changes never auto-sync; explicit sync appends the snapshot and preserves choices. Deletion/missing source shows GAP without erasing history. Empty optional state/relationship values clear correctly. |
| Shot                   | Segment-owned instance with stable business UUID, order, local label/notes/assets/manual confirmation and immutable source revision/Core Shot reference. Public import retains accepted Director provenance; repeat import is a no-op, replan appends without silently replacing manually confirmed Shots. Archive/restore retains identity.                                                                                                                                                          |
| GenerationSegment      | References the exact business Shot, canonical Prompt Version and existing public Core execution handoff. Opaque Core IDs remain separate from UUID business IDs. Capability version/model/task/timing are validated; unknown/unsourced legacy capability blocks READY execution. Same Core Shot ID from a different full Director IR is rejected.                                                                                                                                                     |
| ExecutionPackage       | ID link to the exact canonical M09 GenerationExecutionPackage, Version and persisted generation handoff; separate historical and adopted pointers. Main uses the public Provider resolver/capability validation and rejects mismatched or stale sources without publishing partial data.                                                                                                                                                                                                              |
| VideoResult            | Immutable scoped success/failure history. Success references exact existing Asset/AssetVersion/file/hash/duration; explicit adoption conflict checks. Failed results invent no asset. Missing/tampered media resolves MISSING/GAP while preserving historical success and adoption. TOP/BOTTOM preference belongs to existing AppRegistry, BOTTOM default.                                                                                                                                            |

Director Planning is imported from the existing public accepted result; no second Planner, renderer/Prompt translation or Core algorithm. Immutable Director artifacts retain the complete source IR/hash and revision. Per-Shot model compilation resolves that Shot's accepted revision, including when current canonical Director has advanced. Changing target model recompiles accepted IR through M09 public APIs; it does not regenerate Script/Scene Facts or edit Director Planning facts. H3-specific compilation remains inside the existing H3 adapter boundary. Model duration is resolved from the declared Capability Profile into Generation Segments, never business Portfolio Segments.

## Stale, userEdited and manual protection

Manual Prompt text, Shot edits/order/assets, Character association choices, adopted Prompt Versions/packages/results and their source histories survive replanning, model switches, segment archival, source changes and reload. New revisions or explicit stale/conflict/GAP states expose changes. Recompiling an unchanged old Director cannot wash away stale from later business fact changes. Actual runtime retained the `人工保留` userEdited Version, stale binding/history and adopted local video after node changes and restart.

Prepared joint publication uses the existing M09 repository transaction. Native tests cover final-guard rejection and genuine concurrent Portfolio CAS changes while awaiting Core: neither canonical Version/package nor business bindings partially commit. Successful node editing consumes only its exact acknowledged draft revision within the same business transaction; a newer draft rejects and preserves both owners. Editing a nonadjacent node selects a valid adjacent segment before restoring its draft.

## Persistence and Project lifecycle

Business rows live only in the Project DB. Navigation, work/division/segment/node selection, management state and viewport live in separately revisioned Workspace rows; edit drafts are separate from both. Business restores first, then valid Workspace selection/scroll with archived/deleted fallback. Failed save keeps entered data and permits correction/retry; read failure after an acknowledged write does not repeat the business mutation. Context transitions and draft/navigation queues preserve independent revisions through delayed responses and project/session changes.

Existing Project lifecycle is extended through its registered contributor, not a parallel clone/export owner. Native populated clone/import/backup/restore/rollback tests pass: live business/source IDs rekey with new Project identity, source/owned assets remain scoped, immutable canonical Director/Prompt/package origin archives remain unchanged, copied bindings expose required stale state, manual choices/history survive, and failed staging publishes nothing. Original M02–M09 lifecycle tests also pass in the full regression.

Five M10 migrations append production/workspace/character/director/generation storage. All19 pre-existing migration files are byte-identical; historical builtin SQL bodies remain identical after removing only added M10 imports/list entries. No historical migration rewrite.

## Main / IPC / Preload and Open Design connection

Main composes the existing single ProjectSession and source owners. Ten narrow typed Portfolio channels cover load/mutate/segment view/workspace/draft/preferences/media. Strict commands validate allowed fields, UUID parents, finite numbers, bounded opaque Core IDs and revisions. Session/project/work/division/segment/Shot/Version ownership, closed/read-only state, model/provider configuration and async publication witnesses are checked before/after awaits and within commit guards. Sanitized registered errors cross IPC; no Renderer-supplied credential/raw Core capability/path accepted. The media reader resolves contained exact AssetVersion IDs to bytes/MIME only.

Renderer uses typed Preload returned views; no runtime Core, Node/SQLite, direct database, prototype iframe/storage/postMessage bridge or alternative planning API. A14 moved14 unchanged transfer declarations to pure Domain to remove the Production→Story→IPC cycle; existing Production public exports remain intact and a cold build of22 reference nodes passed.

Open Design source authority is the resolved user handoff `70dbe30d-168b-4938-8ec3-acc574ca8077`, frozen verbatim in `M10_OPEN_DESIGN_CONTRACT.md`; no claim of physically reading a missing UI ZIP or discovering pre-existing production Renderer. Authorized new React U2/U3 reuses the existing U1 shell. Platform→Work list→Overview/幕集 navigation, Movie幕/Short Drama集, one U3 vertical scroll, timeline-only horizontal scrolling, three panels1:1.35:1, real Prompt binding entry, Character portrait/name/identity/add cards/manual sync and minimal Shot controls are connected. Video is16:9, approximately400px maximum, TOP/BOTTOM, with exact result status/selection/package references and actual media playback. Saving/saved/failure feedback is real.

Overview uses actual Story/Act and World Map. Missing upstream formal relationship-graph capability is explicitly shown as GAP; no invented graph. Detailed Shot asset design/player controls/visual redesign remain M14 deferred.

## Final Electron, Movie/Short Drama and DB evidence

Fresh final built Electron33.4.11 run: `.tmp/m10/logs/a14-electron-runtime-final.log`, exit0. Actual Main/Preload/file:// Renderer; sandbox boundary verified. Proof `.tmp/m10/artifacts/a14-electron-runtime-proof.json`, configuration `a14-runtime-config.json`, project `1d538468-ff6b-40fb-80b4-136509dbe222`, isolated seed `run-muQeAy`.

| Actual run            | Business segment | Shots | Generation segments | Capability                   | Result                                                                                                    |
| --------------------- | ---------------: | ----: | ------------------: | ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| Movie → ACT           |             600s |     2 |                   8 | H3 declared8s maximum        | Exact Prompt/Character/Director import, generation/package/Provider validation/adopted decoded video PASS |
| Short Drama → EPISODE |            1200s |     2 |                   3 | Seedance declared24s maximum | Same complete public binding and adopted decoded video flow PASS                                          |

Business segments remain600/1200s. Test transport is explicitly local, with4 recorded planning requests total; full restart creates no additional requests. Browser MediaRecorder produced real320×180 WebM, public Asset owner registered contained bytes/SHA256/exact duration, production video decoded frames and advanced playback time. This is LOCAL TEST VIDEO, never fabricated successful vendor generation.

Actual interactions include node12Unicode/add/edit/drag/delete/noncrossing/scale/plus/quick selection, nonadjacent editor context, draft consumption, empty Character field save, manual library sync/choices, real invalid-save input preservation/corrected save, stale/userEdited/adoptions, TOP/BOTTOM, U1 Database leave-return and complete process exit/restart. Full business/Workspace/canonical Prompt JSON matches after restart. Three Electron window sizes1366×768/1440×900/1920×1080 passed geometry/scroll/panel/video constraints; all3 A14 screenshots were visually inspected. Expected invalid-operation Main logs come from security/invalid-save tests; pageErrors0, consoleErrors0, fatalErrors0.

Native postcheck `a14-native-check.log`, exit0, proof `a14-native-proof.json`: four Project/other Project/Global/AppRegistry databases, foreign_key_check0, integrity_checkok, cross-project leak0, Global pollution0. Original authored Script/Scene/State/Asset facts remain; the explicitly exercised Character library name update and newly recorded media are accounted for. Persisted business revision50 and Prompt revision7 equal runtime proof; own Node ABI137 restored after Electron.

## Final regression, review and audit

| Gate                                     | Final fresh result / evidence                                                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace full test/typecheck/lint/build | 5128/5128 tests, failed0; 88/88 tasks, cached0, exit0,11m8.553s; `a14-workspace-final-complete.log`                                                                                                           |
| Workspace lint                           | 0 errors / 0 warnings                                                                                                                                                                                         |
| Core full                                | 1483/1483, failed0; `a14-core-full.log`                                                                                                                                                                       |
| Core typecheck/lint/build                | PASS; AST321 authored files/0 errors; `a14-core-typecheck.log`, `a14-core-lint.log`, `a14-core-build.log`                                                                                                     |
| Core package/ZIP/tgz                     | Package3/3 PASS, exact final hashes and metadata/pins; `a14-core-package.log`, `a14-final-audit-fresh.log`                                                                                                    |
| Cold project-reference build             | PASS; `a14-reference-cycle-green.log`                                                                                                                                                                         |
| Prettier                                 | Full repository PASS; `a14-prettier-complete.log`, completed report/plan/ledger checked again before documentation commit                                                                                     |
| Independent review                       | Five real findings repaired and rechecked; type-contract/reference correction also rechecked. No remaining actionable finding; `M10_FINAL_REVIEW_REPORT.md`                                                   |
| DB/runtime                               | All above actual checks PASS; final error counts0                                                                                                                                                             |
| Seals/migrations/imports/scope           | 34 original tag objects/peeled commits unchanged; old19 files and historic SQL unchanged; private Core imports0; no duplicated Planner/Prompt translation/prototype storage/M11/M14 scope or knowledge change |

Final full count exceeds PRECHECK4962 by166. Historical/intermediate failures remain in diagnostic logs and are not reported as final pass. Dependency recovery retained locked versions/final Core, reused719/downloaded0 packages; only the cyclic IPC workspace dependency was removed. The first A14 pointer locator failure was a driver selection precondition, fixed with real circular-node click before drag, not force-click or production code bypass. Source/test/script size audit below300 lines passed. Detailed gate counts and fixes are in `A14_FINAL_REGRESSION_REPORT.md`.

## M11 handoff, M14 deferral and known issues

M11 can consume the persisted immutable GenerationSegment, exact canonical GenerationExecutionPackage/Version, target/capability provenance, scoped assets and public Provider validation. M10 has no vendor SDK execution queue, ComfyUI/cloud-GPU runtime or final stitching/export implementation. Future execution must validate current capability/session/source and publish a real scoped AssetVersion before attaching a success result.

M14 retains full Shot asset UX, detailed player controls and final visual redesign. The explicit upstream relationship-graph GAP remains visible. No task-owned blocker or unresolved actionable code-review finding remains.

Vendor credentials are unavailable: `LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`. Local transport/video acceptance validates integration, persistence and decoding; it does not establish live vendor behavior.

## Final acceptance flags

Flags refer to the verified A14 code and final report delivery. A14's CLEAN state was observed; post-report CLEAN and all ancestry/tag checks are required again before the final response, with literal delivery SHA in the final-delivery artifact.

```text
M10_PRECHECK_PASS=YES
PORTFOLIO_CONTRACT_PASS=YES
MOVIE_ACT_PASS=YES
SHORT_DRAMA_EPISODE_PASS=YES
PORTFOLIO_SEGMENT_PASS=YES
SEGMENT_DURATION_UNLIMITED_PASS=YES
TIMELINE_BINDING_PASS=YES
WORKSPACE_RESTORE_PASS=YES
PROMPT_BINDING_PASS=YES
PROMPT_VERSION_HISTORY_PASS=YES
USER_EDIT_PROTECTION_PASS=YES
CHARACTER_BINDING_PASS=YES
SHOT_BINDING_PASS=YES
DIRECTOR_PLANNING_IMPORT_PASS=YES
GENERATION_SEGMENT_BINDING_PASS=YES
MODEL_CAPABILITY_DURATION_PASS=YES
EXECUTION_PACKAGE_BINDING_PASS=YES
VIDEO_RESULT_BINDING_PASS=YES
PROJECT_LIFECYCLE_PASS=YES
IPC_SECURITY_PASS=YES
PRELOAD_CONTRACT_PASS=YES
OPEN_DESIGN_UI_CONNECTION_PASS=YES
MOVIE_E2E_PASS=YES
SHORT_DRAMA_E2E_PASS=YES
RESTART_RESTORE_PASS=YES
FULL_TEST_PASS=YES
TYPECHECK_PASS=YES
BUILD_PASS=YES
WORKSPACE_LINT_ERRORS=0
WORKSPACE_LINT_WARNINGS=0
PRETTIER_PASS=YES
ELECTRON_RUNTIME_PASS=YES
HISTORICAL_MIGRATIONS_CHANGED=NO
M09_SEALED_HISTORY_CHANGED=NO
M14_SCOPE_LEAK=NO
NEW_M02_M09_REGRESSION=0
GIT_CLEAN=YES
M10_MODULE_COMPLETE=YES
M10_READY_FOR_FINAL_REVIEW=YES
PRIVATE_CORE_IMPORTS=0
DUPLICATE_DIRECTOR_LOGIC=NO
PROMPT_TO_PROMPT_TRANSLATION=NO
M11_SCOPE_LEAK=NO
LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE
```

Open Design §44 flags:

```text
PORTFOLIO_OPEN_DESIGN_CONTRACT_PASS=YES
PORTFOLIO_U2_THREE_LEVEL_PASS=YES
PORTFOLIO_OVERVIEW_PASS=YES
TIMELINE_VISUAL_CONTRACT_PASS=YES
TIMELINE_NODE_INTERACTION_PASS=YES
PORTFOLIO_SEGMENT_UNLIMITED_PASS=YES
PORTFOLIO_SEGMENT_15S_WARNING=NO
SEGMENT_THREE_PANEL_PASS=YES
PROMPT_PANEL_PASS=YES
CHARACTER_CARD_CONTRACT_PASS=YES
CHARACTER_MANUAL_SYNC_PASS=YES
SHOT_PANEL_MINIMAL_PASS=YES
VIDEO_AREA_PASS=YES
VIDEO_POSITION_SETTING_PASS=YES
BUSINESS_DATA_PROJECT_DB_PASS=YES
WORKSPACE_STATE_SEPARATED=YES
U1_SWITCH_RESTORE_PASS=YES
RESTART_RESTORE_PASS=YES
PROTOTYPE_STORAGE_IN_PRODUCTION=NO
PROTOTYPE_BADGE_IN_PRODUCTION=NO
M14_SCOPE_LEAK=NO
```

STOP after final CLEAN verification. Await ChatGPT acceptance; no final M10 seal or subsequent feature work.
