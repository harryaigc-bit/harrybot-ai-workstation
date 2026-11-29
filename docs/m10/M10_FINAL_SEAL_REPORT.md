# M10 final seal report

All fresh pre-seal gates passed. This report is committed before creating the two annotated tags; their exact post-commit targets and final CLEAN result are verified afterward and recorded in `.tmp/m10/artifacts/seal-final-proof.json`. No functional source change was needed.

## Source and final commit identity

Formal worktree `D:/hairuibo-worktrees/hairuibo-m10`, branch `integration/m10`. Initial `git status --porcelain` was empty.

- M10_SOURCE_HEAD: `6969c02aaf705e5d604a4b7e0ab304a4d6cba658`.
- Committed M10 completion report belongs to `6969c02aaf705e5d604a4b7e0ab304a4d6cba658`, an ancestor of the source HEAD.
- `m09-final^{}` / `M09-FINAL-SEALED^{}`: `60c6a4e9e6383fe2755058f3de5276f7d20b3710`, an ancestor of the source HEAD.
- `m08-final^{}`: `9b5b0a1f242eae2d24ed529880a96aaf71c48970`.
- M10_FINAL_HEAD is the commit containing this finalized Seal Report. Resolve it after commit with `git log -1 --format=%H -- docs/m10/M10_FINAL_SEAL_REPORT.md`; `git rev-parse integration/m10` must equal it. Its literal SHA and tag objects/peeled targets are recorded after commit in `.tmp/m10/artifacts/seal-final-proof.json`, the annotated tag messages and final response. A commit cannot include its own literal hash in its contents.

This final-seal instruction supersedes the previous completion-stage instruction to stop before creating M10 tags. No functional source change or M11/M14 development is part of sealing.

## A01–A14 ancestry

| Stage | Commit                                     | Ancestor of source HEAD |
| ----- | ------------------------------------------ | ----------------------- |
| A01   | `f6b238f1a731c594f0a73e1229a5bfce5e354668` | YES                     |
| A02   | `f3e5761de549170fea1822ca15ecd71803847ccc` | YES                     |
| A03   | `e292648b023912bb0113f187f69ffa3f7bb7afd5` | YES                     |
| A04   | `7f2fdae37a2ee03faac9264d486e21b7c5591f72` | YES                     |
| A05   | `e45cf2463df3674ca553c1e011a602fd9614bbcd` | YES                     |
| A06   | `c4de9180dc3c60fcc019a1a8eb9b28c99b99390f` | YES                     |
| A07   | `cb2784ec069844085bfed5cc52b677cf1987d52e` | YES                     |
| A08   | `f5946417702365790e288bd6b3cf2bf956f1ce1f` | YES                     |
| A09   | `028e6b2171832919433cb5f17d388a3ee39c1100` | YES                     |
| A10   | `59397d40ff702e6c4e88e6964f227046138176f2` | YES                     |
| A11   | `38f5a18a8718447aa35b9271d1083114e2bd44fb` | YES                     |
| A12   | `11a8315c87b441e39c69016119b6459e79828504` | YES                     |
| A13   | `18a376679537ea37bf619a685e9b7a7d94d61138` | YES                     |
| A14   | `38c4fe27212e1f91b11eb106dc07520cd03dc838` | YES                     |

Each SHA was resolved from the instructed prefix and verified with `git merge-base --is-ancestor`. Initial evidence: `.tmp/m10/artifacts/seal-initial-state.json`. All14 must be rechecked against M10_FINAL_HEAD after the report commit.

## Frozen Core source and actual archives

Actual Core worktree `D:/hairuibo-worktrees/hairuibo-director-core-m09-pacing`; HEAD `2df804412b0e81545490d063aab87f96df449896`. `metadata/M09_CORE_DEPENDENCY.json`, direct package pins and actual archive bytes agree. No dependency was regenerated or repackaged from16361fb.

| Artifact       | Exact SHA256                                                       |
| -------------- | ------------------------------------------------------------------ |
| Final Core ZIP | `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d` |
| Final Core tgz | `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78` |

Both actual files were freshly hashed; `.tmp/m10/artifacts/seal-core-hashes.json`. The final scope audit rechecked archive bytes, metadata, direct Desktop/Prompt Engine/Prompt Domain pins and Prompt Workspace's Engine dependency. Public root only; private Core imports0.

## Fresh seal regression

| Gate                                              | This seal run                                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Workspace full test/typecheck/lint/build          | PASS:5128/5128 tests, failed0,88/88 tasks,cached0,exit0,13m45.7s; `seal-workspace-full.log`, `seal-workspace-proof.json` |
| Core full tests                                   | PASS:1483/1483, failed0,exit0,1414848.3179ms; `seal-core-full.log`, `seal-core-proof.json`                               |
| Core typecheck/lint/build                         | PASS, exit0; AST lint321 authored files/0 errors; `seal-core-typecheck.log`, `seal-core-lint.log`, `seal-core-build.log` |
| Workspace lint                                    | 0 errors / 0 warnings                                                                                                    |
| Full repository Prettier                          | PASS, exit0; `seal-prettier-full.log`, `seal-prettier-exit.json`                                                         |
| Electron smoke                                    | PASS, exit0; `seal-electron-runtime.log`, `seal-electron-runtime-proof.json`                                             |
| Native DB postcheck                               | PASS, exit0; `seal-native-check.log`, `seal-native-proof.json`                                                           |
| Archive/seal/migration/private import/scope audit | PASS, exit0; `seal-scope-audit.log`, `seal-scope-audit.json`                                                             |

All named logs are under `.tmp/m10/logs/`; JSON proofs are under `.tmp/m10/artifacts/`. The full workstation command was `pnpm --store-dir .tmp/m10/pnpm-store --package-import-method copy exec turbo test typecheck lint build --force --concurrency=2 --cache-dir=.tmp/m10/turbo-cache`. Native137 tests completed before Electron130, then the owned Node ABI137 binary was restored. No shared native binary was modified.

## Actual Electron, Open Design and DB

Built production Main/Preload/file:// React Renderer, own Electron33.4.11, isolated project `45f77416-3580-4f16-86c0-9c04c4af248a` / seed `run-RLOE3u`. Reused the committed production E2E driver against M10_SOURCE_HEAD; proof copies have the seal prefix and belong to this fresh run. Three window sizes1366×768/1440×900/1920×1080 passed geometry, scroll/panel/video constraints. The1440×900 screenshot was freshly visually inspected.

| Path                | Verified business segment | Shots / generation segments              | Capability                   |
| ------------------- | ------------------------: | ---------------------------------------- | ---------------------------- |
| Movie→ACT           |                      600s | 2 Shots / 8 H3 generation segments       | Declared H3 maximum8s        |
| Short Drama→EPISODE |                     1200s | 2 Shots / 3 Seedance generation segments | Declared Seedance maximum24s |

The actual smoke passed Timeline display scale/no fact change; Node add/edit/drag/delete/noncrossing/12Unicode; nonadjacent node edit/draft consumption; node-between `+` and quick selection; Prompt Variant/Version/immutable history/userEdited/stale; Character binding/empty optional field save/manual snapshot sync/manual choices; Shot import/per-Shot compilation; GenerationSegment; exact canonical ExecutionPackage/public Provider validation; actual VideoResult/AssetVersion/manual adoption; TOP/BOTTOM; U1 Database leave-return; full process exit/restart with complete business/Workspace/canonical Prompt JSON equality and no new planning request.

The browser recorded real320×180 WebM. The existing public Asset owner registered contained bytes/hash/exact duration, and the production preview decoded frames and advanced playback time. This is explicitly local test video/transport. Expected registered Main rejections from invalid-save/security checks remain sanitized. `pageErrors=0`, `consoleErrors=0`, `fatalErrors=0`.

Four Project/other Project/Global/AppRegistry databases: `foreign_key_check=0`, `integrity_check=ok`, `cross-project leak=0`, `Global pollution=0`. Complete persisted business revision50 and Prompt revision7 equal the runtime proof. Original authored Script/Scene/State/Asset facts remain unchanged; the explicit test Character library update and new recorded media are accounted for. Node ABI137 restored.

The authority is the accepted user-provided Open Design handoff, frozen in `M10_OPEN_DESIGN_CONTRACT.md`; no missing UI ZIP was represented as physically inspected. U2 platform→work→overview/幕集 and U3 production remain inside the existing shell. The declared upstream relationship-graph GAP remains explicit, while detailed Shot/player/visual redesign stays deferred. No prototype storage or badge.

## Migration, scope and sealed history

All19 old migration files are byte-identical to m09-final; historic builtin SQL remains unchanged after stripping only M10 additions. Five M10 migrations append new storage. Scope review/audit confirms no second Director planner, Prompt-to-Prompt translation, knowledge change, M11 execution platform/ComfyUI/cloudGPU/stitching or M14 redesign. All5128 workstation tests passed with no new M02–M09 regression. This seal adds only its report.

All34 pre-existing historical tag objects and peeled targets were checked against the original baseline snapshot. None moved, including M08/M09 final tags. Recheck again after creating the two new M10 tags. Exact snapshot:

| Historical tag     | Object                                     | Peeled commit                              |
| ------------------ | ------------------------------------------ | ------------------------------------------ |
| `A37-SEALED`       | `ea95dfe5d640448afa79ae12d01017fe11e4efdf` | `ea95dfe5d640448afa79ae12d01017fe11e4efdf` |
| `A38-SEALED`       | `fa12208f2001d543f0b575c2552fe9a03e82da53` | `fa12208f2001d543f0b575c2552fe9a03e82da53` |
| `B01-SEALED`       | `492cabb596a53ae48617ab9e6b475f093d5791b5` | `58bc5fc8366607a11ead6a561061a1c36af255a4` |
| `B02-SEALED`       | `76edb1696d00c1429182e6924fdd89f487b4e84b` | `69236a128a6468b0c41198a6e348f1b7f8a9603d` |
| `B03-SEALED`       | `7f4d5f37cca9e6b55b8039b067e7b530a613428c` | `68b0e107076ee10c1c635a57ff64d9cc7194b14f` |
| `B04-SEALED`       | `4543384ef60ec8df45301fe644e3d5234c9e52fb` | `4543384ef60ec8df45301fe644e3d5234c9e52fb` |
| `B05-SEALED`       | `740babd7a581e7ff36992f17e4cdadcb75b8cf17` | `740babd7a581e7ff36992f17e4cdadcb75b8cf17` |
| `B06-SEALED`       | `3794d420044b289a6414402a7be8ae4b9dff1e07` | `d150c939a4c0e5f2ebb3381fd690d4f821dba846` |
| `B07-SEALED`       | `d057f25c0a1dcc5cf8917cf4e5572848884d9ff7` | `726bd0fbf64a092a4590e3d794300d0d70432740` |
| `B08-SEALED`       | `c3819ac27093f96838787487c840d98fd675f642` | `991be3a3fe92e76eabdb60aea9d06d4ea49a47fa` |
| `B09-SEALED`       | `4c5e22b4cc75e38494866c398b7f14e43db5fda0` | `f46d577d011b55133ccf3b1f7f362efbbdeefbf4` |
| `B10-SEALED`       | `11f22e611d8c8542f1804f0b44bd5d2602705618` | `8555f5418b69f3e13214eca0b2809113c50d330d` |
| `B11-B18-SEALED`   | `1719b0393a341ef3574970a24fedf0dbbe7fabde` | `99306e95bb935f1e3b2c2dc3151420fc567865f0` |
| `B11-SEALED`       | `ea08e982d21e7ffac7324e7cb45b87147080b965` | `30f5b0539987a0203b0f90d9ce84c365cadbfaff` |
| `B12-SEALED`       | `0edd494771807658dd356299440dfd79a7eb7b48` | `d6b5405d3302cd8b0ea809a21f52083b7fd8fb7b` |
| `B13-SEALED`       | `30572abe264e97c21eca3dfe99c97c71b6706160` | `9d0547a7e8b876c415721be05fc47c60d32a5989` |
| `B14-SEALED`       | `4d9068f556c37a5802447bf746f5a37a035829aa` | `617df1cf5867ce28c6d613cd4933b34ad3cba010` |
| `B15-SEALED`       | `e1035f1791add4963c7aee11c1838bf8e88af530` | `b61d396ca6ac0aa0b80083bfb845474c9739b34a` |
| `B16-SEALED`       | `e7ffa8fb51f6bdea93de973b46ba15cef7530122` | `4caf8fe918d8f79184bd0ca7eacfb3319d30aea8` |
| `B17-SEALED`       | `072df726dc2899ef6f77c531bb7b92756aea50bf` | `7c28634e2f753dbaecf32c920d74cf29d92aae25` |
| `B18-SEALED`       | `e451034b5bd5846fa56de6f25b8e63f779fd1878` | `99306e95bb935f1e3b2c2dc3151420fc567865f0` |
| `M08-CLEAN-SEALED` | `0a95c40a57f0e607d781e6c0c9ed4a316017328e` | `9b5b0a1f242eae2d24ed529880a96aaf71c48970` |
| `M08-F-SEALED`     | `34537b5182f29ae66c5caaabf9b8ef54d8a9139b` | `918af129824a2e812577715b0c6e1a90713ea3bd` |
| `M09-FINAL-SEALED` | `6c0c79de7a416a560baa6892451336730cb9b94d` | `60c6a4e9e6383fe2755058f3de5276f7d20b3710` |
| `m00-final`        | `f39087a19050427ecbc9c5091e57f1c19cbca2bc` | `f39087a19050427ecbc9c5091e57f1c19cbca2bc` |
| `m01-final`        | `9aaea6262c041a2ffcf6cda04ee5be09ce024fe3` | `9aaea6262c041a2ffcf6cda04ee5be09ce024fe3` |
| `m02-final`        | `f42b8a38e5d471bd7abc654e780e2b6c62382df3` | `f42b8a38e5d471bd7abc654e780e2b6c62382df3` |
| `m03-final`        | `cf84758d9730808764f5697d4e74374cbb9c7344` | `cf84758d9730808764f5697d4e74374cbb9c7344` |
| `m04-final`        | `920b1ea3ac817747cbea16895b0b4e0fb0f1a66e` | `920b1ea3ac817747cbea16895b0b4e0fb0f1a66e` |
| `m05-final`        | `24fc1293aa71871c780c890173c526403b172ebb` | `4076a2fd05bdc04bd5b3d3645f6e2e339e550051` |
| `m06-final`        | `d569aa0efe1cb2b469f68edb67f3e2376ca5e25b` | `d569aa0efe1cb2b469f68edb67f3e2376ca5e25b` |
| `m07-final`        | `00a51513a11cbdef3903dfad07d5e0f40265ba9b` | `00a51513a11cbdef3903dfad07d5e0f40265ba9b` |
| `m08-final`        | `925f5bbdba27bb84dd497cbaa5f8d73c795ec797` | `9b5b0a1f242eae2d24ed529880a96aaf71c48970` |
| `m09-final`        | `3e48b3740442b3eb56837806336dc3022cc42576` | `60c6a4e9e6383fe2755058f3de5276f7d20b3710` |

## Live provider execution

`LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`. Real vendor execution was not performed; the local transport, package validation and recorded preview do not change that state to PASS.

## Seal publication order

1. Fresh Core1483/1483 and all other pre-seal gates passed; format/diff-check this completed report.
2. Commit only `docs/m10/M10_FINAL_SEAL_REPORT.md`, then get M10_FINAL_HEAD and verify CLEAN/source ancestry/report ownership.
3. Immediately check `M10-FINAL-SEALED` and `m10-final` are absent. Create annotated tags on M10_FINAL_HEAD, never overwrite an existing tag.
4. Verify both tag objects have type `tag`, both peeled targets equal M10_FINAL_HEAD, all14 stages/baselines are ancestors, all original historical tags are unchanged and git status is CLEAN.
5. Record exact final SHA/tag objects and actual acceptance flags in `.tmp/m10/artifacts/seal-final-proof.json`. STOP, do not enter M11; await ChatGPT final confirmation.

## Final flags

The following final acceptance values are enforced by the post-commit verification. Test/runtime/contract/audit values have fresh passing evidence above; CLEAN and both tag values must be checked on the report-containing M10_FINAL_HEAD before declaring sealing complete. Exact observed values and SHA are saved in `seal-final-proof.json`.

```text
FINAL_TEST_PASS=YES
FINAL_CORE_TEST_PASS=YES
FINAL_TYPECHECK_PASS=YES
FINAL_BUILD_PASS=YES
FINAL_LINT_ERRORS=0
FINAL_LINT_WARNINGS=0
FINAL_PRETTIER_PASS=YES
FINAL_ELECTRON_RUNTIME_PASS=YES
FINAL_DB_INTEGRITY_PASS=YES
OPEN_DESIGN_FINAL_PASS=YES
PRIVATE_CORE_IMPORTS=0
HISTORICAL_MIGRATIONS_CHANGED=NO
M09_SEALED_HISTORY_CHANGED=NO
M11_SCOPE_LEAK=NO
M14_SCOPE_LEAK=NO
NEW_M02_M09_REGRESSION=0
LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE
GIT_CLEAN=YES
M10_FINAL_SEALED=YES
M10_FINAL=YES
PORTFOLIO_U2_THREE_LEVEL_PASS=YES
TIMELINE_VISUAL_CONTRACT_PASS=YES
TIMELINE_NODE_INTERACTION_PASS=YES
PORTFOLIO_SEGMENT_UNLIMITED_PASS=YES
PORTFOLIO_SEGMENT_15S_WARNING=NO
SEGMENT_THREE_PANEL_PASS=YES
CHARACTER_CARD_CONTRACT_PASS=YES
VIDEO_AREA_PASS=YES
VIDEO_POSITION_SETTING_PASS=YES
WORKSPACE_STATE_SEPARATED=YES
RESTART_RESTORE_PASS=YES
PROTOTYPE_STORAGE_IN_PRODUCTION=NO
PROTOTYPE_BADGE_IN_PRODUCTION=NO
DUPLICATE_DIRECTOR_LOGIC=NO
PROMPT_TO_PROMPT_TRANSLATION=NO
```
