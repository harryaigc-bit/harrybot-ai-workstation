# M09 PRECHECK verification evidence

## H04 upstream closure — current acceptance

The 2026-10-08 upstream instruction is complete. Core base `f7bb221937cadec840190a58c100178b881c1b70` advances on its independent branch to `16361fb78faae4bfc268e6d0315b44544ecc9f1b`, with exact message `fix(core): expose model-neutral public planning path`. PRECHECK changes start at `9131202faeb1c06e48ee323731b5b4ba78ae2e8b`; this report, public fixture and fixture-location correction are committed together. All 18 final flags in the companion reports meet the requested values. H05–H08 remain stage-owned HIGH4; PREDEV HIGH0. STOP before A01 and await ChatGPT acceptance.

Final ZIP: `D:\hairuibo-worktrees\hairuibo-director-core-h04\.tmp\h04\hairuibo-director-core-v2.1.1.zip`; SHA256 `588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1`; 1684 ZIP entries, 1683 inventory assets. Metadata sourceCommit matches the committed source; sole package export `.`, 338 runtime exports and all six sealed dependency hashes match in independent extraction. Type declarations compile through the package root. No successful private Core import or host-owned planner is used.

| Proof                                                     | Observed result                                                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Original actual-public RED on unchanged2.1.0 ZIP          | 4 tests:3 controls PASS +1 failure; accepted61s became15/15/15/15/1 before target adapter; original fixture/assertion retained |
| New neutral public tests + repair/quality stage ownership | 16/16, fail/cancelled/skipped/todo0, EXIT0                                                                                     |
| Official full Core `npm test`                             | 1479/1479, fail/cancelled/skipped/todo0, EXIT0; 1091313.8433ms; all79 files, concurrency8                                      |
| Core typecheck/lint/build                                 | All EXIT0; AST lint321 authored files,0 errors                                                                                 |
| Knowledge and release scan                                | Six exact pins PASS; text1677, reviewed matches35, leaks0, EXIT0                                                               |
| Final isolated ZIP verifier                               | baseline11/11, poison11/11, observed reads242058 each, external reads0, roots7; missing6+tampered6+runtime1 reject, EXIT0      |
| Final extracted neutral root consumer                     | 2/2, fail/cancelled/skipped/todo0, EXIT0; 61134.4677ms; six modes and same61s result toH3+Seedance without new planning calls  |
| H01/H02/H03/H09 fresh rechecks                            | Full eight-package run3163/3163,0 failures/skips, EXIT0; Desktop typecheck/lint EXIT0                                          |

Reproduction commands in Core: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`, `node --import tsx scripts/check-knowledge-dependencies.ts .`, `node scripts/scan-release-text.mjs`, `node scripts/package-release.mjs .tmp/h04/hairuibo-director-core-v2.1.1.zip`, then `node scripts/verify-final-zip.mjs .tmp/h04/hairuibo-director-core-v2.1.1.zip`. Release inventory is generated before runtime verification and all inventoried bytes stay frozen while tests run.

PRECHECK full command: `pnpm --filter @hairuibo/database --filter @hairuibo/project-core --filter @hairuibo/asset-core --filter @hairuibo/character-core --filter @hairuibo/story-engine --filter @hairuibo/screenplay-engine --filter @hairuibo/location-core --filter @hairuibo/desktop test`. For external neutral reproduction, extract the exact final ZIP with the pinned SHA using the verified extractor; link the extracted package in a disposable consumer under `node_modules/@prompt-skills/h3-prompt-director`; copy tracked `fixtures/h04-neutral-public-path.test.mjs` and `fixtures/h04-inputs.mjs`, then run `node --test h04-neutral-public-path.test.mjs`. The fixture owns deterministic transport only; all planning/acceptance/target compilation runs through the real package root.

The independent reviewer found no remaining Critical/Important blockers. Meaningful intermediate failures are retained: the initial new public type file violated the existing nine-flat-file planning architecture and was moved to the Core orchestration layer; a quality-mode Professional request leaked unowned upstream fields, exposed by RED and fixed before GREEN; a full1479 run had1478 PASS plus the old330-export seal failure, corrected with an exact additive8-symbol whitelist and explicit rejection of internal helpers. A manifest edit during an earlier focused run caused integrity rejection; a fresh frozen inventory run replaced that superseded run. No failing test was disabled and no partial run is counted as full acceptance.

Native cross-owner support moved byte-identically into `apps/desktop/src/main/ipc/testing/`; only its two test consumers' imports change. Production B18 scanner, historical migrations, M08 tags and original Core2.1.0 tag/archive stay unchanged. Generated PromptVariant/target-platform JS/declarations match the sealed2.1.0 ZIP; the22 source maps differ only in their `sources` relative path, confirmed by JSON-key comparison.

Local logs are deliberately ignored by Git; the following byte counts/hashes bind the committed report to the observed runs. Core root: `D:/hairuibo-worktrees/hairuibo-director-core-h04`; PRECHECK root: `D:/hairuibo-worktrees/hairuibo-m09-precheck`.

| Root     | Local log                                                  |  Bytes | SHA256                                                             |
| -------- | ---------------------------------------------------------- | -----: | ------------------------------------------------------------------ |
| PRECHECK | `.tmp/m09/core-verification/h04-upstream-baseline-red.log` |   1863 | `664bc04025587d0c0287cc220477ce5999e258fb5c7efdbe08ac99f514a7dd7b` |
| Core     | `.tmp/h04/h04-quality-upstream-red.log`                    |  12872 | `4b58f80f72f905142ee61d5103bbba92f9b887c588cd3ebe9085694d8aa5fd3b` |
| Core     | `.tmp/h04/h04-final-green.log`                             |   1992 | `16f07b0a1a74b3c6d5c64d1e09bddd54a739534c7ee5b6fbfa391cc567d81895` |
| Core     | `.tmp/h04/core-public-seal-green.log`                      |    229 | `28aa60ecabeff78ba68dcf569734577b4ecff497403e6ec63ccd15c7bae189a8` |
| Core     | `.tmp/h04/core-full-tests-public-seal-red.log`             | 132803 | `3bf3a7a292f1f0514901377d861537a527416eec31117bd20dfead7628193b97` |
| Core     | `.tmp/h04/core-full-tests-final.log`                       | 121575 | `a5cd38a0f179394d02f568a4a32dba6cc5ffdfcbc435ff7c79a0f9791236fe20` |
| Core     | `.tmp/h04/core-typecheck-final.log`                        |     87 | `19103fda111a1f123d7cf0ad589fa3d850a84846812c423515a83ca260f728ef` |
| Core     | `.tmp/h04/core-lint-final.log`                             |    154 | `94255cfc8ef25200b6458eff8db39e1dab390ef63cd66b4e647718ab0d0ee644` |
| Core     | `.tmp/h04/core-build-final.log`                            |     77 | `27c0d72c90aa6dc488fa11328efaa659153802b3e56261d2d63441113781d38f` |
| Core     | `.tmp/h04/core-dependencies-final.log`                     |   2444 | `8d4dbdd7f39da89bd0fb38f7ec29bf2b51f886163f73d297084307b1f1ae1284` |
| Core     | `.tmp/h04/core-text-scan-final.log`                        |     55 | `b132d83046dcf371f0ec917e8085deb02a634f35a83d41f801edd9fee8163a29` |
| Core     | `.tmp/h04/core-final-metadata-green.log`                   |    422 | `0947748995b857d0544a7648bbbde6631203ed01f169171d4f45f22dfdcff736` |
| Core     | `.tmp/h04/core-package-final.log`                          |    373 | `0aa63ea7f562b6858b51c1fa1a03f5d91316862da817a612f291802170bca57f` |
| Core     | `.tmp/h04/core-zip-verification-final.log`                 |    573 | `16901d3fce4cef482f2a57b0b33ce015a40d5939f2aa6f30dd80d12dd9d51275` |
| Core     | `.tmp/h04/sealed-baseline-generated-artifacts.json`        |   6882 | `1d17925f9855f5f6deefe0e469f222efea74efbf5776faad3c18aee4e4534e25` |
| Core     | `.tmp/h04/sealed-baseline-source-map-differences.json`     |   2490 | `8ab9116c499d170e8e924d7516c4a1d52d2c28a5f277905bb9aa34d0a9ea5caf` |
| PRECHECK | `.tmp/m09/logs/h04-foundation-recheck-final.log`           |  49238 | `02c656f64373ae74196ea043aecd68e48e7fe97b994c9afd695e1d7bf1251ba8` |
| PRECHECK | `.tmp/m09/logs/h04-desktop-typecheck-final.log`            |     16 | `5a3973f79ed9becd5f23c4feff467513814de7ea381d75a4d2e339aa8b8edca9` |
| PRECHECK | `.tmp/m09/logs/h04-desktop-lint-final.log`                 |     15 | `06b37258dc3d2228da798b5c8323f9b9538c64bcdb1283c6f24d2f831edb896b` |
| PRECHECK | `.tmp/m09/logs/h04-final-root-package-audit.log`           |    180 | `c0334f0fe177b7e1e2a9476056b9529ce4bd1247bfa9e0fac6be0b6b3b8fef1f` |
| PRECHECK | `.tmp/m09/logs/h04-final-root-types.log`                   |      0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| PRECHECK | `.tmp/m09/logs/h04-upstream-root-final.log`                |    294 | `af40f9cde378cc99df368cba024e3e4354f24669db15dc58f1583ba75361e089` |

Final root `pnpm run format:check` PASS/EXIT0. Log `.tmp/m09/logs/h04-precheck-format-final.log`: 90 bytes, SHA256 `0b95efe7a1df96aa81440f70658e5c8169546d284587f7ba2e8d268fd1aaea15`. Independent final report review confirmed all18 flags, source/ZIP pins and stage-owned HIGH separation; its identified transcription error in the foundation log hash was corrected to the actual file hash shown in the table above.

## Historical PRECHECK evidence at9131202

The remaining record below is preserved as historical evidence, including the then-open H04 gap and the frozen2.1.0 audit. Current H04 disposition and readiness are defined by the completed upstream acceptance above and the companion reports.

This is the verification record for [M09_PRECHECK_REPORT.md](M09_PRECHECK_REPORT.md). All tests refer to the isolated `codex/m09-precheck-foundation` worktree. No A checkpoint or final module acceptance is claimed.

## Regression proof

The fixed files were saved, selected service/owner files were temporarily replaced with their exact `git show 9b5b0a1f242eae2d24ed529880a96aaf71c48970:<path>` contents, regression tests ran, then fixed bytes were restored in `finally`. Each run ended with `BASELINE_RED_EXIT=1; FIXED_SOURCE_RESTORED=YES`. The sealed branch/tag/source was never changed. Reproduce against a disposable checkout; do not interrupt source restoration.

| Gate | Sealed-baseline files exercised                         | Selected real regression outcome                                                                          | Local log              |
| ---- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| H01  | Duplicate + Import service                              | 2 selected / 2 failures: authored Asset rows lost                                                         | `h01-baseline-red.log` |
| H02  | Session service                                         | 6 selected / 6 failures: no actual-ledger migration/readonly/future-ledger protection or pending rollback | `h02-baseline-red.log` |
| H03  | Five domain contributors + actual main project handlers | 5 selected / 5 failures: cross-owner remapping and missing Script registration                            | `h03-baseline-red.log` |
| H09  | Backup + Export + Restore services                      | 14 selected / 10 failures: WAL, ignored validators, required contributor failure, nested restore staging  | `h09-baseline-red.log` |

The same selected tests pass inside the complete final Project/Desktop suites. `-t` excluded unrelated tests during the RED probes; exclusion is not a skipped acceptance test. The full final suites execute every test with zero skipped.

Additional review regressions use the real SQLite/filesystem boundary:

- `h09-migration-red.log`: three actual SQL collisions (`CREATE TABLE t_project`) were swallowed and all three lifecycle services published. After explicit runner-error rejection: lifecycle suite passes.
- `h09-asset-path-red.log`: a required payload accessed through a junction outside the project root incorrectly passed. Physical-path containment now rejects it.
- `h09-restore-boundary-red.log`: a trailing target separator placed staging inside the target; normalization fixes it. This initial log also contains an ESM spy harness error, not a second product failure. The harness was corrected with a scoped `node:fs` module mock; actual publication interruption now rolls back the old root.
- Early domain fixtures failed stricter required-file checks because they staged inventory only, or wrote plain text as `project.db`. They now copy the actual asset directory and export valid SQLite bytes; existing assertions and tests are retained.
- The existing Database native probe swallowed CommonJS imports of local TypeScript and skipped 12 tests despite an available binding. Static local imports now execute all 12; the busy-timeout check verifies scalar 5000 and always closes its connection.
- A test-only TypeScript index-access conversion briefly changed four SQL reference strings. Those SQL expressions were restored and final full Desktop tests pass; this was fixture editing, not a production SQL failure.

## Final commands and results

The eight affected packages are `@hairuibo/database`, `project-core`, `asset-core`, `character-core`, `story-engine`, `screenplay-engine`, `location-core`, `desktop` (each with the same `@hairuibo/` prefix). Commands use explicit repeated `--filter` arguments, not Turbo/shared caches. Final TEMP/TMP/TMPDIR point to this worktree `.tmp/m09/temp`; the native binary, dependencies and pnpm store are local to this worktree.

| Package        | Full final tests              |
| -------------- | ----------------------------- |
| Database       | 1300/1300                     |
| Project        | 243/243                       |
| Asset          | 231/231                       |
| Character      | 133/133                       |
| Story          | 261/261                       |
| Script         | 563/563                       |
| Location       | 103/103                       |
| Desktop        | 329/329                       |
| Accepted total | **3163, zero failures/skips** |

`pnpm <eight explicit filters> test` exited 0 with **3161/3161** before adding the final two restore boundary cases (`precheck-affected-final.log`). After that last source edit, `pnpm --filter @hairuibo/project-core test` exited 0 with **243/243** (`precheck-project-full-final.log`) and the complete Desktop suite exited 0 with **329/329** (`precheck-desktop-full-final.log`). Other package source behavior did not change after their full run. This aggregate is not described as one 3163-test runner output.

The oversized new test files were subsequently split into shared native fixtures and transfer/archive/validation/restore test files, all below 300 lines. `precheck-test-split-final.log` confirms complete Project **243/243** and Desktop **329/329**. After additionally separating the actual cross-owner service test file, `precheck-desktop-split-final.log` again confirms **329/329**. Final split-specific Project/Desktop typecheck/lint pass. Test counts and assertions are retained; two redundant unused imports found by the first split typecheck were removed before the final pass. H04 transport input definitions were also split into a sibling fixture; `h04-public-path-split-final.log` again reports **3 controls PASS + 1 expected RED**, zero skipped, exit 1.

`pnpm <eight explicit filters> typecheck` and `lint` exited 0 (`precheck-typecheck-final.log`, `precheck-lint-final.log`). Final Project/Database builds and Project/Database/Desktop lint/typecheck were repeated after the last edits. `pnpm exec tsc -b` also built the inherited shared/database/project/domain/IPC dependency references with no errors. `pnpm --filter @hairuibo/desktop build:main` exited 0 after the final restore change (`precheck-desktop-main-build-final.log`); 357 modules include the newly registered existing Script owner. This is a main bundle build, not Electron GUI or packaged runtime acceptance. Root `pnpm run format:check` is checked explicitly; inherited Git hook configuration remains unchanged.

## Frozen Core and unresolved gate

- Recomputed final ZIP SHA-256: `19ec4dd56ae26a7197c834def904150f5eae1e4cc2f0199d6d82ac69b2dc0b3a`.
- HEAD and final tag: `f7bb221937cadec840190a58c100178b881c1b70`; source worktree clean.
- Fresh official suite: **1459/1459**, zero failed/cancelled/skipped/todo, `978933.7235 ms`, 76 files; completed summary retained in `core-official-tests.log`. The original delegated process handle is no longer resumable; an exit code was not independently observed and is not invented.
- Packaged typecheck/build pass. Root consumer export/inventory/knowledge pin audit passes. Official ZIP verifier passes 11/11 baseline and 11/11 poison; zero external project reads and every missing/tampered dependency/runtime case rejects.
- Final external package-root fixture: **3 controls PASS + 1 H04 RED**, exit 1, zero skipped (`h04-public-path-final.log`). The actual `generatePrompt` result is valid but already H3-split into `[15,15,15,15,1]`. Its model request also contains the H3 layout before downstream target compilers.
- The committed [H04 fixture](fixtures/h04-public-path.test.mjs) contains deterministic public-API inputs and the unchanged failing gate assertion. It imports no Core private path/test helper. It is not a live provider or workstation planner.

See [H04_PUBLIC_PATH_REPORT.md](H04_PUBLIC_PATH_REPORT.md) for the rejected alternatives and smallest accepted upstream public neutral-planning interface needed. Official package tests passing does not close this integration gate. `PREDEV_HIGH_RISKS_REMAINING=1`; formal A01 remains stopped by the user's instruction.

## Local evidence identities

All logs below are under `.tmp/m09/logs/` and intentionally excluded from Git. Their byte counts/SHA-256 values are recorded below to bind this report to the actual local runs. The regression test source and H04 public fixture are committed.

| Log                                   |  Bytes | SHA-256                                                          |
| ------------------------------------- | -----: | ---------------------------------------------------------------- |
| h01-baseline-red.log                  |   6300 | 3f9bfb7a8842cfd3947b669bcbf8373495f5b94cda2958663fcd01f0d0f9dd2d |
| h02-baseline-red.log                  |  12923 | 1ca4d527923c1b3d165a01ed712fbcc5900c4007fa601baaca6bf4d2b773fa33 |
| h03-baseline-red.log                  |   8448 | 7dffb7edbbf68aa46338c8a33f2de54717586a98504ceba99aed475d1eb18d8e |
| h09-baseline-red.log                  |  14772 | 8ac9af5b50a3436d0ff34fdeaef626ac789eed554c023f59df7fc3bcdf8fa406 |
| h09-migration-red.log                 |   9635 | 5ac20131a5c5a20d093ce330a71eb8adfdde3be32b489dd9c77ba4a612d43b25 |
| h09-asset-path-red.log                |   2720 | f3f0ac4d0815afd0ddf908eff3eb21a727e561c7bb5019e41345068321d56475 |
| h09-restore-boundary-red.log          |   6978 | 0cd65b8dcbbded0f57262ea44b094f7d1fa1a3c23ccdc48b49d2ab62a9d86dc0 |
| precheck-affected-final.log           |  41521 | 6abf4011698fe74347ee93155d50aef61459c6d331c1b5bf85fae10d947b3192 |
| precheck-project-full-final.log       |   1951 | 4c698a59351208727a18e59baec55969826b4b692a4093f484d266c30a5b4b71 |
| precheck-desktop-full-final.log       |   3558 | 7ca9c35b680d1f728599bd70b22946f85f4bda72270d1494beb859349a6796d8 |
| precheck-typecheck-final.log          |    674 | 9580cb8dd1bd8bbf9cd66022cb69fd6d135e8f9369b9f22fcd62a4f454376a76 |
| precheck-typecheck-last.log           |     48 | a7770fb576ff6f4b9779562c4da4e806d214fa3a4b7d1cfe920ac24cff4e049b |
| precheck-lint-final.log               |    586 | 7ddedba2c23b1734bcfb481a5f3e50e35bac99b97c132a95125ec40e5311cec9 |
| precheck-lint-last.log                |     45 | 57ae227251fdb38adf208793a145ceea771d7f583143ee2ad962aa2116fad639 |
| precheck-type-build-last.log          |      0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| precheck-desktop-main-build-final.log |    444 | 6a35e28c91f01cf2dc518a7abd84bd44c1f1fc7155339d97da62b48249a8256f |
| core-package-audit.log                |    242 | 9463fbcecada7ebc722c1f7b4859c5241c4eb9d1b56f2f2bd3d4567c5b40c4b2 |
| core-typecheck.log                    |      0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| core-build.log                        |      0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| core-official-tests.log               | 119185 | c19397083793d179c58b4ffef37fcfd7297fd7e561175d89089e96941956aa8d |
| core-final-zip-smoke.log              |    573 | 2fd5abd88162e00e8d9000341254d6c0ae856cdbc26f1f2cb72115f8808d3888 |
| h04-public-path-final.log             |   1862 | b76a072a2eda34bc2d6da2a543a94758e02b00ff8e3f86386ae74cfe20a18ee9 |
| precheck-test-split-final.log         |   7554 | a57c95825d7de3ea0c8cc49cd68b80c1156afe7aec89df6efcea913b28f27c5b |
| precheck-desktop-split-final.log      |   3765 | a9a358c1523780cce02871729f00f59cea867ccc585ef3906fac4c3a22508a3a |
| precheck-typecheck-split-final.log    |     32 | 24f14cc7f25dd30e641f1fa8366486fd1e2411d111b5db231d19a8da992d34b6 |
| precheck-lint-split-final.log         |     30 | 45ec9f79d9c593da46de2b77a3540b4c6dfd88add810d97c84c49c6a97fd747a |
| h04-public-path-split-final.log       |   1864 | 7fa36ccda15d8830c08ea0a71c3e26d1a7543923a9773d2fc5f88e25ca8c06fb |
| precheck-format-check-final.log       |     90 | 0b95efe7a1df96aa81440f70658e5c8169546d284587f7ba2e8d268fd1aaea15 |
