# A14 — Final regression and independent review

Verification source: A13 checkpoint `18a376679537ea37bf619a685e9b7a7d94d61138` plus the reviewed A14 changes. Branch `integration/m10`, worktree `D:/hairuibo-worktrees/hairuibo-m10`; accepted baseline `m09-final=60c6a4e9e6383fe2755058f3de5276f7d20b3710`. No sealed baseline, Core source or knowledge archive was modified.

## Final code gates

The final forced command was `pnpm --store-dir .tmp/m10/pnpm-store --package-import-method copy exec turbo test typecheck lint build --force --concurrency=2 --cache-dir=.tmp/m10/turbo-cache`. Log `.tmp/m10/logs/a14-workspace-final-complete.log`: exit0, 88/88 tasks successful, cached0, 11m8.553s. All 5128 workstation tests passed, failed0; count evidence `.tmp/m10/artifacts/a14-workspace-test-counts.json`. This exceeds the fresh PRECHECK baseline4962 by166 tests. Final typecheck/build PASS; workspace lint0 errors/0 warnings. Expected negative-test handler logs are not lint or runtime failures.

| Package                                                     |                       Final tests |
| ----------------------------------------------------------- | --------------------------------: |
| Shared types / UI / Server / Error codes / Logger           |                39 / 1 / 5 / 7 / 9 |
| Prompt Domain / Blocking Preview / World Map                |                     14 / 43 / 349 |
| Portfolio Domain / IPC                                      |                           23 / 37 |
| Database / Database Entry                                   |                       1322 / 1095 |
| Project / Asset / Character / Location / Story / Screenplay | 243 / 231 / 133 / 103 / 261 / 563 |
| Prompt Engine / Prompt Workspace                            |                       69+35 / 9+9 |
| Portfolio Production / Desktop                              |                          83 / 445 |

Sealed Core at `2df804412b0e81545490d063aab87f96df449896` was independently rerun: `.tmp/m10/logs/a14-core-full.log`, 1483/1483, failed0. Core typecheck, AST lint321 authored files/0 errors, and build returned exit0 in `a14-core-typecheck.log`, `a14-core-lint.log`, `a14-core-build.log`. Core remains CLEAN. Archive/root-export checks passed3/3 in `a14-core-package.log`; the final workstation Prompt Engine suite also reran the package checks against the unchanged final archive.

## Review corrections

`M10_FINAL_REVIEW_REPORT.md` records the independent review and rechecks. Five real findings were repaired without rewriting earlier stage commits:

- Node edit consumes the exact acknowledged draft revision atomically with business publication; a newer draft rolls both back.
- Per-Shot compilation resolves the immutable Director revision by business Shot identity. Generation rejects a Version from another full Director IR even when the Core Shot ID is reused.
- Empty optional Character state/relationship fields save and clear correctly while preserving source and manual choices.
- Context transitions serialize; delayed earlier loads cannot overwrite the later selection or its Workspace revision.
- Editing a node outside the selected segment first resolves an active adjacent segment and loads its draft context.

Real React/Main tests passed16/16 in `a14-ui-review-green.log`; native Character/Shot lineage tests passed2/2 in `a14-review-green.log`. These tests are included again in the final full5128 run. The reviewer rechecked all five paths and reported no remaining actionable finding.

A cold reference build exposed Production → Story → IPC → Production. Fourteen existing shared declarations were moved unchanged into the pure Domain contract; Production still exports the same public types, and IPC no longer depends on Production. No new runtime owner or conversion algorithm was added. The reviewer compared all14 definitions and22 reference nodes. Cold `tsc --build packages/portfolio-production/tsconfig.json --force` returned exit0 in `a14-reference-cycle-green.log`; the final full gate subsequently passed. The only lockfile change removes three IPC workspace dependency lines, with no package version/Core archive changes.

Intermediate full runs and dependency setup errors are retained as historical diagnostic logs, not final passing evidence. Frozen-lock restoration reused719 packages, downloaded0, and returned exit0 in `a14-dependency-restore-final.log`. Own Node ABI137/Electron33.4.11 were restored before the final gates. All temporary databases/logs/artifacts are under this worktree.

## Runtime and final audit

Fresh A14 Electron log `a14-electron-runtime-final.log` returned exit0. The reused A13 driver ran against the final built Main/Preload/Renderer; this run's immutable copies are `a14-electron-runtime-proof.json`, `a14-runtime-config.json`, `a14-native-proof.json` under `.tmp/m10/artifacts/`. Project `1d538468-ff6b-40fb-80b4-136509dbe222`, own seed `run-muQeAy`: pageErrors0/consoleErrors0/fatalErrors0. Movie600s/twoShots/eightH3 generation segments under the declared8s capability; Short Drama1200s/twoShots/threeSeedance generation segments under24s capability. Business duration remains600/1200. All4 planning-fixture requests are labeled local; restart creates no further requests.

Actual checks passed: accepted Director import, immutable Prompt Versions/userEdited, per-Shot model compilation, Provider capability validation, exact canonical package and adopted local VideoResult, decoded320×180 WebM/advancing playback, node add/edit/drag/delete/noncrossing/12Unicode, display-only scale, nonadjacent node draft context, successful draft consumption, empty Character relationship save, explicit sync/manual choices, TOP/BOTTOM, genuine invalid-save input preservation and correction, stale/history retention, U1 Database return and complete Electron process restart/JSON equality. Three windows1366×768/1440×900/1920×1080 passed single-scroll/container/panel/video constraints; all three A14 screenshots were visually inspected.

The first A14 Electron attempt stopped when the driver right-clicked overlapping node text after the new nonadjacent edit left a different node selected. `a14-electron-locator-failure.log` preserves the diagnosis. The final driver explicitly selects the intended circular node before dragging; it uses real pointer actions, no force-click/DOM handler bypass, and returned exit0. This was a test precondition correction, not a production-code change or additional functional RED.

`a14-native-check.log` returned exit0: four databases, foreign_key_check0/integrity_checkok/cross-project leak0/Global pollution0; authored Script/Scene/Asset/State facts unchanged, with the explicit test Character name update/new media accounted for. Persisted business revision50 and canonical Prompt revision7 equal complete runtime JSON. Native Node ABI137 restored. LIVE_PROVIDER_EXECUTION remains `NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`; local test media and transport never imply vendor execution.

`a14-final-audit-fresh.log` returned exit0: all34 historical tag objects and peeled commits unchanged, baseline remains an ancestor, old19 migration files byte-identical and historical builtin SQL unchanged after removing only M10 additions. New migrations remain append-only. Private Core imports0, Renderer Node/SQLite/runtime-Core imports0, no prototype storage, duplicate Director planner, Prompt-to-Prompt translation, knowledge changes, M11/M14 scope or M10 final tags. New source/tests/scripts remain below300 lines. Core metadata and the actual dependency match source `2df804412b0e81545490d063aab87f96df449896`, ZIP SHA256 `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d`, tgz SHA256 `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78`.

Full repository `prettier --check .` returned exit0, all matched files use Prettier style, in `a14-prettier-complete.log`; `git diff --check` passed. The A14 checkpoint follows, then the completion report records all actual stage commit hashes and the final CLEAN state. No final M10 tag is created.
