# CR-08 — final evidence manifest (L2 / L3 finalization)

Executor: Claude Code · Worktree `D:/hairuibo-worktrees/hairuibo-cr08-l2-l3` · Branch `feature/cr08-l2-l3-finalization`

## 1. Scope and identity

| Item                                   | Value                                                                                                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate every artifact belongs to    | `baf94dbbd1c5c985e18dfd5875cb633cef82c38b` (`baf94db`) — one HEAD, no artifact of another commit                                                         |
| Working tree before / after validation | clean (0 entries) before the Electron sequence, before and after the full run (`electron/part2-summary.txt`, `full-test/summary.txt`)                    |
| Archive location                       | `docs/cr08/evidence/` (37 files, 960 KB)                                                                                                                 |
| Raw sources                            | the git-ignored `.tmp/cr08-l2l3/` (copies made right after each run), `.tmp/cr0{4,7,8}/`, `.tmp/cr06c-complete/`, `.tmp/cr08-l2l3-e2e/` of this worktree |
| Evidence commit                        | the child of `baf94db` that adds this directory; it changes no source file (`git diff --stat baf94db HEAD` lists only `docs/`)                           |

## 2. Rules followed

1. **Fresh evidence only.** Everything was produced on `baf94db`. Evidence of earlier candidates (`c0a3b13`, `e4d4d8e`) is not archived and not relied upon.
2. **The historical raw evidence of `c0a3b13` is unavailable.** The files cited by `CR08_FINAL_INTEGRATION_AUDIT.md` §6 (`.tmp/cr08/followup/final-e2e-2/`, `gates2/`, the live result files) no longer exist on disk: the original worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration` has no `.tmp/` directory at the time of this archival, and neither does any other worktree under `D:/hairuibo-worktrees/` except this one (the main checkout's `.tmp` holds only unrelated M08 files). They were **not** reconstructed and are **not** claimed as archived; the audit's recorded totals (6565 tests on `c0a3b13`) remain what they were — a statement in a document, not re-verifiable evidence.
3. **No result file is copied across suites** (the defect recorded in the audit §3.1, where `cr07-`, `cr04-` and `combined-N-result.json` were copies of the CR-06c result). Each `*-result.json.txt` below was copied by the sequence script from **its own suite's output directory right after that suite finished**, and is checked in §4: the step count equals the step count printed by its own log, all result hashes are pairwise different, and the five last-run files are byte-identical to the live file still on disk.
4. **File names.** `*.log` is git-ignored and raw `*.json` would be reformatted by the repository's `prettier --check .` hook, so logs and results carry a `.txt` suffix (`x.log` → `x.log.txt`, `x.json` → `x.json.txt`). **Contents are byte-identical to the originals; the SHA-256 below is the same for original and archived file** (verified when each file was copied and again when this manifest was generated).
5. **Not archived:** build output, caches, the per-run user-data/project directories, intermediate scripts, the 3 un-selected screenshots, the second Electron run's screenshots (same names, same steps), earlier gate logs.
6. `full-test/per-package-totals.txt` is **derived** (a text filter of `full-test/test.log.txt`); it is marked as such in its first line. The raw log is archived next to it.

## 3. Artifacts

Commit of every row: `baf94dbbd1c5c985e18dfd5875cb633cef82c38b`. "Exit" is the exit code recorded by the sequence script (`gates/part1-summary.txt`, `electron/part2-summary.txt`, `full-test/summary.txt`).

| Archived file (under `docs/cr08/evidence/`)        | Original path (git-ignored, in this worktree)                            | Command                                                                 | Exit | SHA-256                                                            | Bytes  |
| -------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ---- | ------------------------------------------------------------------ | ------ |
| `gates/part1-summary.txt`                          | `.tmp/cr08-l2l3/phaseB1/summary.txt`                                     | `bash .tmp/cr08-l2l3/phaseB1.sh`                                        | 0    | `a58dc7556a0e27aa9592cb900ea095f62f24d236cfbe4eb63f4efb8c67dda419` | 340    |
| `gates/turbo-typecheck-lint-build.log.txt`         | `.tmp/cr08-l2l3/phaseB1/turbo-typecheck-lint-build.log`                  | `pnpm turbo typecheck lint build --force --continue`                    | 0    | `321e3f4c50fc7ffec9fbbb0cad0725da5ce9e5b9730d100e7727f39bcd397091` | 14931  |
| `gates/prettier-check.log.txt`                     | `.tmp/cr08-l2l3/phaseB1/prettier-check.log`                              | `pnpm exec prettier --check .`                                          | 0    | `17aa973d3f004560237d9a95171210b0671deff23d61628eecf7322ff5938f20` | 66     |
| `gates/focused-world-map-core.log.txt`             | `.tmp/cr08-l2l3/phaseB1/world-map-core.log`                              | `pnpm --filter @hairuibo/world-map-core exec vitest run`                | 0    | `ace56177033a544a92f1f4a484246cae25cbc910aa4233a78a4c30d3c67c8378` | 1742   |
| `gates/focused-shared-types.log.txt`               | `.tmp/cr08-l2l3/phaseB1/shared-types.log`                                | `pnpm --filter @hairuibo/shared-types exec vitest run`                  | 0    | `090dc68bf6a94483ea4940ab23186f3c07724ad1a1fcce4f50e78ce543a38841` | 828    |
| `gates/focused-ipc-contracts.log.txt`              | `.tmp/cr08-l2l3/phaseB1/ipc-contracts.log`                               | `pnpm --filter @hairuibo/ipc-contracts exec vitest run`                 | 0    | `da6e9b3c19983127ca625491426305e2bed2de70319d5752b3bf5588bf72aedc` | 1092   |
| `gates/focused-database-world-map.log.txt`         | `.tmp/cr08-l2l3/phaseB1/database-world-map.log`                          | `pnpm --filter @hairuibo/database exec vitest run world-map`            | 0    | `61eb138924057e05715ef5c65b97b818faa2a1cfc21cdfc524b75481ee89bcab` | 2701   |
| `gates/focused-desktop-world-map.log.txt`          | `.tmp/cr08-l2l3/phaseB1/desktop-world-map.log`                           | `pnpm --filter @hairuibo/desktop exec vitest run world-map`             | 0    | `26965d74d1f584f1836c8aee394d1c7afd67ffb0e4b4911d1f73de9c99e7b8e4` | 13492  |
| `full-test/summary.txt`                            | `.tmp/cr08-l2l3/full/summary.txt`                                        | `bash (native:node; turbo test)`                                        | 0    | `35b9470322b0aed1424c0ba6aa68ff749123b32810ee66d42e9fd6d9ae963d66` | 131    |
| `full-test/test.log.txt`                           | `.tmp/cr08-l2l3/full/test.log`                                           | `pnpm turbo test --force --continue --concurrency=1`                    | 0    | `804dd366679088b336654b626ceeb36073b7421fd4550c8e8ee0634dccc1e64b` | 132398 |
| `full-test/per-package-totals.txt`                 | `.tmp/cr08-l2l3/full/per-package-totals.txt`                             | `(derived from test.log)`                                               | 0    | `3c6a8dbd33498291246f8dc2e88cde7bb83140779740b1f4f905d1cb146e1b85` | 3862   |
| `electron/part2-summary.txt`                       | `.tmp/cr08-l2l3/phaseB2/summary.txt`                                     | `bash .tmp/cr08-l2l3/phaseB2.sh`                                        | 0    | `fb3469f1dcb2086f1aeaec792b91c4d8986fd3a08b58ff4823e3361c85a169eb` | 1002   |
| `electron/native-electron.log.txt`                 | `.tmp/cr08-l2l3/phaseB2/native-electron.log`                             | `pnpm native:electron`                                                  | 0    | `877d7a6ff0adcf9ac54383a72a17a2acbef93ca0a116f7ac84050afd9e21b769` | 456    |
| `electron/cr06c-bundle-audit.log.txt`              | `.tmp/cr08-l2l3/phaseB2/cr06c-bundle-audit.log`                          | `node apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs`           | 0    | `8fe70962dbc0afeb770252301ca1eb453c80a97a1fa550d4acf03b80d563554a` | 1441   |
| `electron/cr06c-e2e-1.log.txt`                     | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-1.log`                                 | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `6f6170ac3468eee829a411cb5f03ead1ed646d6d76c0a48ac4f1a29649187407` | 3066   |
| `electron/cr06c-e2e-1-result.json.txt`             | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-1-result.json`                         | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `fbd5fe89fc45bee484fca116dbbe90859590aba1b48073d6b8de21f66b047b59` | 18415  |
| `electron/cr06c-e2e-2.log.txt`                     | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-2.log`                                 | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `6f6170ac3468eee829a411cb5f03ead1ed646d6d76c0a48ac4f1a29649187407` | 3066   |
| `electron/cr06c-e2e-2-result.json.txt`             | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-2-result.json`                         | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `30dc914ed50b891858d4b2cb91420517906e3a77d7a9d57b6a11945d229c8f36` | 18415  |
| `electron/cr06c-e2e-3.log.txt`                     | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-3.log`                                 | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `6f6170ac3468eee829a411cb5f03ead1ed646d6d76c0a48ac4f1a29649187407` | 3066   |
| `electron/cr06c-e2e-3-result.json.txt`             | `.tmp/cr08-l2l3/phaseB2/cr06c-e2e-3-result.json`                         | `node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY` | 0    | `2305e0845aeea0995c452eeffbc5c76b22c71b446a64927385e378e2aa24d529` | 18415  |
| `electron/cr07-e2e.log.txt`                        | `.tmp/cr08-l2l3/phaseB2/cr07-e2e.log`                                    | `node apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs`                 | 0    | `9057dd0cd8f57ce40ba10d96dd84afcec5e18765f2cec576144f630fca9b93b6` | 2669   |
| `electron/cr07-e2e-result.json.txt`                | `.tmp/cr08-l2l3/phaseB2/cr07-e2e-result.json`                            | `node apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs`                 | 0    | `db991d1b2f050aac3e2b9aeee77f0299f53f251cab4b863eff5e557bba31b504` | 14539  |
| `electron/cr04-e2e.log.txt`                        | `.tmp/cr08-l2l3/phaseB2/cr04-e2e.log`                                    | `node apps/desktop/tests/world-map-3d/cr04-app-e2e.mjs`                 | 0    | `f824805677e7d56b2c44b4490728e2a7b349cab1e22c25cfcdaa3acaf32af442` | 1986   |
| `electron/cr04-e2e-result.json.txt`                | `.tmp/cr08-l2l3/phaseB2/cr04-e2e-result.json`                            | `node apps/desktop/tests/world-map-3d/cr04-app-e2e.mjs`                 | 0    | `07ce8c6fab125f859fba0ef1dcdc9fb65b636e9987461ea278144f422fc71fc6` | 5680   |
| `electron/combined-e2e-1.log.txt`                  | `.tmp/cr08-l2l3/phaseB2/combined-e2e-1.log`                              | `node apps/desktop/tests/world-map-3d/cr08-combined-e2e.mjs`            | 0    | `21d90dc0aa013c4fba8a2a889d73a8e89cf91ec390b3a0ac48a46664507cb877` | 2863   |
| `electron/combined-e2e-1-result.json.txt`          | `.tmp/cr08-l2l3/phaseB2/combined-e2e-1-result.json`                      | `node apps/desktop/tests/world-map-3d/cr08-combined-e2e.mjs`            | 0    | `f4122587fae96dec4f7c5162dcae6a27ff957c0ebb4dbc32821323db6243f3e4` | 8158   |
| `electron/l2l3-e2e-1.log.txt`                      | `.tmp/cr08-l2l3/phaseB2/l2l3-e2e-1.log`                                  | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `06da7d1e28337af8f7cef4965d02bd2e014514bc2547b412fc90cd63ab759d29` | 3169   |
| `electron/l2l3-e2e-1-result.json.txt`              | `.tmp/cr08-l2l3/phaseB2/l2l3-e2e-1-result.json`                          | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `419dbeb724bc41bc638ccf5919397aa46a2ec5d4dcd434ced729b555c081e61d` | 7988   |
| `electron/l2l3-e2e-2.log.txt`                      | `.tmp/cr08-l2l3/phaseB2/l2l3-e2e-2.log`                                  | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `06da7d1e28337af8f7cef4965d02bd2e014514bc2547b412fc90cd63ab759d29` | 3169   |
| `electron/l2l3-e2e-2-result.json.txt`              | `.tmp/cr08-l2l3/phaseB2/l2l3-e2e-2-result.json`                          | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `e28c9d93f9a268fb6b14738f0a5939fa53947e71267ce56da7600f17c844b4cd` | 7988   |
| `screenshots/01-l2-export-refused-banner.png`      | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/01-l2-export-refused-banner.png`      | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `0683cc8b59ae4c5bfec56c0ac5914e07471810f63e621c912ddfcb04bbcacdf2` | 42200  |
| `screenshots/02-l2-forged-plan-dialog.png`         | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/02-l2-forged-plan-dialog.png`         | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `04c20d8d715c58a12f615988f8c873e91fd584bb7f4790be3d0c61c28a9eb0c6` | 114863 |
| `screenshots/03-l3-backup-unsaved-with-result.png` | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/03-l3-backup-unsaved-with-result.png` | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `e79b2407a216e90d9ff19c6a5d58a81d50603b23df29bd60cd7f8a0fd8c03dc8` | 145899 |
| `screenshots/04-l3-overwrite-blocked-plan.png`     | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/04-l3-overwrite-blocked-plan.png`     | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `22fdd4c3ab4b7a36a3f6a9df38148810628b15778c3f8e6d10356955defa458c` | 101117 |
| `screenshots/06-l3-backup-after-navigation.png`    | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/06-l3-backup-after-navigation.png`    | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `89105218a6502a520e5c44072f4278398486f7c997607f590faf96feb027c89a` | 72045  |
| `screenshots/08-l3-backup-failed.png`              | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/08-l3-backup-failed.png`              | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `3a63a56cc51c864e5c8ecf7c82327030d283289c031fad874676fd562c8aae98` | 92767  |
| `screenshots/09-l3-backup-saved.png`               | `.tmp/cr08-l2l3/phaseB2/l2l3-run-1/09-l3-backup-saved.png`               | `node apps/desktop/tests/world-map-3d/cr08-l2l3-e2e.mjs`                | 0    | `f44bda7a53e08720ea8d6b6086d8f31445b9690594a994806bb878eaf5a629dc` | 44892  |

## 4. Content checks of the result files (each against its own log)

| Result file                      | Status | Steps in file | Steps in own log | UI actions | Console errors / page errors | First step                                                             |
| -------------------------------- | ------ | ------------- | ---------------- | ---------- | ---------------------------- | ---------------------------------------------------------------------- |
| `cr06c-e2e-1-result.json.txt`    | PASS   | 29            | 29               | -          | 0 / 0                        | actual app window, sandboxed Preload, no raw IPC / Node                |
| `cr06c-e2e-2-result.json.txt`    | PASS   | 29            | 29               | -          | 0 / 0                        | actual app window, sandboxed Preload, no raw IPC / Node                |
| `cr06c-e2e-3-result.json.txt`    | PASS   | 29            | 29               | -          | 0 / 0                        | actual app window, sandboxed Preload, no raw IPC / Node                |
| `cr07-e2e-result.json.txt`       | PASS   | 20            | 20               | 150        | 0 / 0                        | SETUP: 2 projects, 2 maps in the main project (one with a 2-version te |
| `cr04-e2e-result.json.txt`       | PASS   | 13            | 13               | 62         | 0 / 0                        | SETUP: five projects (source S, destination D, empty E, legacy target  |
| `combined-e2e-1-result.json.txt` | PASS   | 16            | 16               | 88         | 0 / 0                        | SETUP: five projects (source S, destination D, empty E, legacy L, conf |
| `l2l3-e2e-1-result.json.txt`     | PASS   | 19            | 19               | 80         | 0 / 0                        | SETUP: four projects (source S, destination D, forged-package E, legac |
| `l2l3-e2e-2-result.json.txt`     | PASS   | 19            | 19               | 80         | 0 / 0                        | SETUP: four projects (source S, destination D, forged-package E, legac |

All 8 result hashes are pairwise different; no result file equals another suite's. Baselines known from earlier tasks (CR-06c 29 steps; CR-07 20 steps / 150 UI actions; CR-04 13 / 62; combined 16 / 88) are matched; the L2/L3 driver has 19 steps / 80 UI actions in both runs.

## 5. Screenshots (selected: 7 of 10; each opened and compared with the step it documents)

All are element-level captures (the dialog or panel itself, scrolled into view) from run 1 of the L2/L3 driver (`electron/l2l3-e2e-1.log.txt`, exit 0).

| File                                               | What it shows                                                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `screenshots/01-l2-export-refused-banner.png`      | L2-01 — the refusal banner: model `pyramid.gltf`, companions `geometry.bin`, `color.png`, the way out (single-file `.glb`, `data:` URIs, or export without asset files)  |
| `screenshots/02-l2-forged-plan-dialog.png`         | L2-05 — import plan of the forged package: "Not fully self-contained", the contradicted claim, the two missing companion files; Import and Cancel offered                |
| `screenshots/03-l3-backup-unsaved-with-result.png` | L3-02 — right after the overwrite: result dialog pointing at the backup, the backup panel "NOT been saved" with 5 objects / 2 terrain versions, Save and Discard buttons |
| `screenshots/04-l3-overwrite-blocked-plan.png`     | L3-03 — a second overwrite is disabled with the explanation while the backup is unsaved                                                                                  |
| `screenshots/06-l3-backup-after-navigation.png`    | L3-03b — after leaving the World Map page, visiting another project and returning: the same unsaved backup                                                               |
| `screenshots/08-l3-backup-failed.png`              | L3-05 — failed save: reason (unwritable location) and "The backup has NOT been saved", "Try saving again…"                                                               |
| `screenshots/09-l3-backup-saved.png`               | L3-06 — only now "Backup saved as saved-backup.hairuibo-map.json"; no warning, "Dismiss"                                                                                 |

Not selected (same runs, available only in the ignored `.tmp`): `05-l3-other-project-no-backup.png` (another project: no backup panel), `07-l3-backup-cancelled.png`, `10-l3-backup-before-discard.png`.

## 6. Totals recorded by the artifacts

| Check                                                                                               | Result                                                                                                  |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm turbo typecheck lint build --force --continue`                                                | exit 0, 78 / 78 tasks, 0 cached, 128 s (`gates/turbo-typecheck-lint-build.log.txt`)                     |
| `pnpm exec prettier --check .`                                                                      | exit 0                                                                                                  |
| Focused: world-map-core / shared-types / ipc-contracts / database `world-map` / desktop `world-map` | 426 / 58 / 62 / 457 / 821 tests passed, 0 failed                                                        |
| `pnpm turbo test --force --continue --concurrency=1`                                                | exit 0, 52 / 52 tasks, 0 cached, 941 s                                                                  |
| Full-run totals (`full-test/per-package-totals.txt`)                                                | vitest 6426 passed (23 packages), node:test 212 passed; **6638 passed, 0 failed, 0 skipped**            |
| Real Electron (`electron/part2-summary.txt`)                                                        | native ABI switch, CR-06c bundle audit, CR-06c E2E ×3, CR-07, CR-04, combined ×1, L2/L3 ×2 — all exit 0 |

## 7. Honest gaps

- Only the **last** run of each Electron suite is still byte-comparable with a live file; for CR-06c runs 1–2 and L2/L3 run 1 the copy made right after the run is the only record (its step count and the run's own log agree).
- No OS idle/physical-input poller was running during this sequence (the windows are visible; every run passed, so a disturbance would have to have been invisible to all assertions).
- The audit's `c0a3b13` evidence cannot be re-verified (§2.2).
