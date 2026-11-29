# M11 Final Seal Report

The user deliberately submitted the exact **M11 Final Seal** instruction for execution after the independent audit. This authorizes the documentation-only seal commit and the two new annotated tags `M11-FINAL-SEALED` and `m11-final` at that commit. It supersedes the earlier development/handoff prohibition on creating M11 final tags. Original sealed history, A12 no-authorization witnesses and the independent audit remain immutable.

All 15 original independent audit gates are **PASS**, critical blockers **0**. Fresh sealing-time evidence reconciliation exits **0**: exact expected branch/HEAD, clean worktree, 13 linear checkpoints, 36 historical tag objects, all 285 original indexed witnesses, original process logs, and five physical directory packages plus their five independently inspected copies agree. The reconciliation checked 734 file witnesses, including repeated comparisons to package checksums. These are evidence-reader and Git checks; **the workspace/Core regressions and Electron scenarios were not rerun during sealing**.

## Git baseline and terminal receipt

- Worktree: `D:/hairuibo-worktrees/hairuibo-m11`; branch: `integration/m11`.
- Audited and required pre-seal HEAD: `8e9e065b7382397819399e55d456001e8bf94f15`.
- Sealed M10 baseline: `45f129bb7fbb993a2f934d74db59713ac4910bd2`; both `m10-final^{}` and `M10-FINAL-SEALED^{}` resolve to it and it remains an ancestor.
- M10 tag objects: `m10-final=a98b1e9e4ff3ad233719ec5bc475a57bfe4726de`; `M10-FINAL-SEALED=cef3c393fa574d245e9dd091a700398431f02bff`.
- Both requested M11 final tags are absent at pre-seal verification. Neither may be moved, overwritten or deleted; any pre-existing requested release tag requires stopping.
- M09, M10 and pinned Core worktrees are clean. No merge, push, archive repack or M12 work is part of sealing.

**M11_FINAL_HEAD** is the documentation-only commit containing this report, directly following the audited A12 commit. Its own SHA cannot be embedded in its committed content without changing that SHA. The exact resulting HEAD, this report's SHA256, both annotated tag object IDs, their peeled commits and final clean status are captured after commit/tag creation in [.tmp/m11/final-seal/final-seal-evidence.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/final-seal-evidence.json) and returned to the user. The authoritative final receipt must show `mode=final`, `pass=true`, both tag types `tag`, both peeled commits equal `finalHead`, 38 total tags with the original 36 objects identical, and no production/test/migration changes since the audited HEAD. This report and either tag resolve the same sealed commit; no additional commit is made after tagging.

Actual checkpoint ancestry was rechecked against [docs/m11/M11_STAGE_LEDGER.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_STAGE_LEDGER.md), the independent audit's checkpoint index and the preserved A12 handoff receipt. Every parent equals the previous checkpoint, starting at M10; every checkpoint is an ancestor of the tag target.

| Checkpoint | Commit                                     |
| ---------- | ------------------------------------------ |
| A00        | `7687506fe11e0df39046cff35d0eecb85d382aa9` |
| A01        | `1bc5c69801155350d4c5e29e32d857ee2d8b2531` |
| A02        | `48b6f4bfc2010a3c04153523fdcd7558bcda28de` |
| A03        | `6901747cb05b05d2e41b16fb40bae10c250dab29` |
| A04        | `447f7e031155cee6fa9c1633931c155318858330` |
| A05        | `0a80acb5edef74ac52e1834972844597dca550fa` |
| A06        | `e3750a56c1758939dc0bc3089279da7e56e9be54` |
| A07        | `5355edfaba36863b1fa6105599e3894c784fa48a` |
| A08        | `698f0aeab7f2b287507353460e8b17afbe0f5ea6` |
| A09        | `35cf7e00199403456d37e5fc117da73a28df7b4a` |
| A10        | `bf900e33f73a18847cdcdc506641e57ddf333308` |
| A11        | `da2b701c250da07e81676c04c790b6741114ee91` |
| A12        | `8e9e065b7382397819399e55d456001e8bf94f15` |

## Independent audit and documents read

Original audit: [.tmp/m11/final-independent-audit/M11_INDEPENDENT_FINAL_AUDIT.md](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-independent-audit/M11_INDEPENDENT_FINAL_AUDIT.md), SHA256 `88f50144ed448213d2035ebe68ef9366e3a536e30deedc4aa2d5b41c7c9597c1`. Its `final-verdict.json` SHA256 is `1e14ebdb5c7bfd299cfae3e87073414bef77f38235078efed03b2efdb1501cb9`. Every audit output digest in `final-state-recheck.json` was freshly compared, rather than substituting report text for raw evidence.

| Independent audit gate           | Verdict |
| -------------------------------- | ------- |
| GIT_RECHECK                      | PASS    |
| REGRESSION_LOG_RECHECK           | PASS    |
| CORE_RECHECK                     | PASS    |
| PACKAGE_HASH_RECHECK             | PASS    |
| T2V_CONTENT_RECHECK              | PASS    |
| I2V_CONTENT_RECHECK              | PASS    |
| TEMPLATE_MAPPING_RECHECK         | PASS    |
| SOURCE_SCOPE_RECHECK             | PASS    |
| MODEL_OVERRIDE_ISOLATION_RECHECK | PASS    |
| ELECTRON_EVIDENCE_RECHECK        | PASS    |
| CHINESE_UI_RECHECK               | PASS    |
| DB_SECURITY_RECHECK              | PASS    |
| HISTORICAL_PRESERVATION_RECHECK  | PASS    |
| CRITICAL_BLOCKERS                | PASS    |
| M11_READY_FOR_FINAL_SEAL_REQUEST | PASS    |

`CRITICAL_BLOCKERS=PASS` means zero critical blockers. Audit readiness is for the restricted local export release; it does not promote target execution or design approval to verified status.

The following documents were read completely before documentation corrections; their original A12 hashes are retained here. The original independent audit is not edited.

| Read document at audited A12 HEAD                                                                                         | Original SHA256                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [docs/m11/M11_COMPLETION_REPORT.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_COMPLETION_REPORT.md)                 | `f35b0aff58d318672fc98ac03d8c72ba127ff781c50fd5fd47702dc21b033e23` |
| [docs/m11/M11_FINAL_REGRESSION_REPORT.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_FINAL_REGRESSION_REPORT.md)     | `22ee3f2eb822efa6c17c9d473b52cca397cf6407b9157198859c1517a255709f` |
| [docs/m11/M11_EXPORT_PACKAGE_CONTRACT.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_EXPORT_PACKAGE_CONTRACT.md)     | `df5b0e5ffa5c5ebccc3be4f5cd4aa2c60e36eb13789402acdbd087dcdeac0f0c` |
| [docs/m11/M11_OPEN_DESIGN_UI_ACCEPTANCE.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_OPEN_DESIGN_UI_ACCEPTANCE.md) | `7702b71350e515a68b8931bdb814c4a325aa51abe6ec5a2cc1133e8c48b3b4c5` |
| [docs/m11/M11_STAGE_LEDGER.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_STAGE_LEDGER.md)                           | `d5ae5a61430caa79e50433d463e766f460721af605a68366bd930d018670042e` |

## Recorded regression and runtime results

The new sealing-time reader re-parses the original complete process log, all 26 test rows and the original machine-readable results. All 26 rows agree and sum to **5216/5216**. Actual force/command markers prove **24 packages × four tasks = 96/96 forced tasks**, **0 cached**, exit **0**, elapsed **24m55.838s**. Workspace test/typecheck/build/lint commands each have 24 actual command witnesses. Lint has **0 errors / 0 warnings**; original formatting exits 0. Retained Vite build advisories are not misrepresented as zero warnings across every tool.

Pinned Core's original logs prove **1483/1483**, failed/cancelled/skipped/todo **0**, exit **0**, actual typecheck `tsc -p tsconfig.check.json` exit 0, AST lint **321 authored files / 0 errors**, exit 0. Original full workspace and Core launch commands are documented in [docs/m11/M11_FINAL_REGRESSION_REPORT.md](D:/hairuibo-worktrees/hairuibo-m11/docs/m11/M11_FINAL_REGRESSION_REPORT.md); they were **not executed again** for sealing. Complete outer-launch argv is not echoed in every original process log; raw task commands, force markers, counts and exit witnesses remain available.

Original A10 Electron evidence proves **13 scenarios**, **8 genuine native Windows dialogs**, **5 physical directory packages**, exit **0**, page/console/fatal errors **0/0/0**. The actual native JSON file picker precedes analysis. Mapping version 2 is saved and reused; actual close/relaunch restores mapping/template selection and records. No new post-relaunch export was demonstrated. A11 proves six actual views / 24 screenshots at 1024×768, 1280×800 and 1600×1000; six representative screenshots across both production types were manually inspected in the independent audit, not all 24. Simplified Chinese labels `导出幕`, `导出集`, `导出段`, `导入外部工作流`, truthful readiness reasons and one primary export action are evidenced. No UI string is changed by sealing. Formal design approval and pixel-perfect equivalence are not claimed.

The preserved first failed regression remains exit **1**, with Database Entry **1094 passed / 1 failed**. The corrected assertion verifies actual Project-versus-Global ownership and FK integrity; it does not weaken scope, ownership or FK requirements. The later original complete pass supersedes it. No test is rewritten for sealing.

| Raw process evidence                                                                                                            | Bytes  | SHA256                                                             |
| ------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------ |
| [.tmp/m11/logs/a11-workspace-final.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a11-workspace-final.log)               | 134853 | `6b1c88257f7f23323621efad44a3556beb71af8f7a5f83385655360b72287f5c` |
| [.tmp/m11/logs/a11-core-tests.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a11-core-tests.log)                         | 122130 | `3fc32baed1008a849f7bf6345b1d2fff928b1357d9a9439bb0c0eec02d94ad41` |
| [.tmp/m11/logs/a11-core-types.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a11-core-types.log)                         | 87     | `19103fda111a1f123d7cf0ad589fa3d850a84846812c423515a83ca260f728ef` |
| [.tmp/m11/logs/a11-core-lint.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a11-core-lint.log)                           | 70     | `fddb209177d59035b7576bc9283d9638e5bbdad7f6d375fde6de2e192948e01d` |
| [.tmp/m11/logs/a10-electron-final.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a10-electron-final.log)                 | 1775   | `bff857dbf63cccdce590488c20ed236ea83e71599289f2eca814ae8c6f065195` |
| [.tmp/m11/logs/a11-workspace-first-failed.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/logs/a11-workspace-first-failed.log) | 99999  | `4fffffa6b95b92373dac30c77d1125a7d8a5d5e29982f21afe95283ee6a2a848` |

All original successful process exit witnesses read `0`; the first failed witness reads `1`. Full rows, exact line references, exit paths and digests: [.tmp/m11/final-seal/regression-recheck.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/regression-recheck.json). Original machine results: [.tmp/m11/artifacts/a11-regression-results.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-regression-results.json) (SHA256 `c715ae9a4b2210824c7deb903ebb755b19ed1f8ef0a220d59c03caa2e10e1b6c`). Original runtime proof: [.tmp/m11/artifacts/a10-runtime-proof.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a10-runtime-proof.json) (SHA256 `6270e8ee00900b64a3809022328450d21ca2db27b862347f91b56db447743b50`).

## Physical directory packages and source references

These are **directory packages, not ZIP files**. Original root: `.tmp/m11/electron-runtime/run-2lzcOR/exports/工作流-<exportId>`; independently inspected copy root: `.tmp/m11/electron-runtime/run-2lzcOR/clean-inspection/<exportId>`. Both roots are under this worktree. Each directory's actual membership, bytes, sizes and SHA256 were re-read against `checksums.json` and the original independent audit. Across five directories there are **111 files per set**, including 106 payload entries and five separately hashed checksum files; no unexpected files were found. The hash pairs match the documented examples and persisted-record audit. Exact absolute paths, per-file hashes and unit source references are in the seal receipts.

| Export ID / scope / mode                                        | Files / skipped segments | manifest.json SHA256                                               | checksums.json SHA256                                              |
| --------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 5e0274b2-a5de-48ed-abbf-9f5e7df0bf08 / MOVIE DIVISION t2v       | 22 / 1                   | `de4363a89b095edef09d040df181040b77be38d5debba35605ee19fbba370ec5` | `c591b1a1611d5337fca361a2ce9bbf33516d434f47d2b24fdc7fc81a73fd956c` |
| 55f855e5-7bfa-492c-9b49-dda1bc329800 / MOVIE SEGMENT t2v        | 22 / 0                   | `862ddaeb9acd382960f4bf3a31cbdf6a31f199278a668dcd37f9af546c05a05f` | `d716cb0ec290edc497ac132bd9b029c0c6ae13b0727ea6eabd0be64899cea46a` |
| 57c27150-d36d-45bb-a0a0-dfd4fb91746c / SHORT_DRAMA DIVISION t2v | 22 / 1                   | `13eca15fb575f9fc6dccb7d6acb55a5c9307f2139efd34814ba303e8141c2c14` | `e5c169aeb243937995afe830e5d7e676831107ddce5566898aef14224747fe62` |
| d2472895-b5a1-4216-b295-1d5a76be58a6 / SHORT_DRAMA SEGMENT t2v  | 22 / 0                   | `3be07b04f2105d6e9593d0ace700e5ab24903bc139fee1d3737ad506997b32a4` | `89568a2225400d54b261ead7df4e4e05e5fd2e693c6873aa409b839c974e5c6e` |
| 6eb81a86-c1d9-4478-b29e-6f21ed380aca / MOVIE DIVISION i2v       | 23 / 0                   | `c030d91bb290da0a8adaa60d03a0d884964ba21d026e0f5ea033d9cb470f5fe6` | `0016e621f88ed7cb81cfa333e9082e6cfce352792e6adce644cfbf70d4631c7b` |

The **i2v full-Act example skips exactly zero business segments**. The two t2v full-scope examples each skip exactly one unfinished interval with an explicit reason; each individual example skips zero. Actual manifests, segment files and source facts agree. The earlier package-contract generalization was corrected narrowly.

Detailed t2v example `5e0274b2-a5de-48ed-abbf-9f5e7df0bf08` references canonical Prompt Version `pver_e5e00f62bc2ea15841c63bc5c1a2b0f2`, Prompt SHA256 `2ac4a18fead6e023103e2ae8978fc892c28cf7f36be4427f87bfa3cedf1aa8cb`. Detailed i2v example `6eb81a86-c1d9-4478-b29e-6f21ed380aca` references canonical Prompt Version `pver_37751f504f36dd5fabe77790ba44ad81`, Prompt SHA256 `203ff2a6f335c1c1ebe7155ad245b9e6e3dbde7d2b2756b3219a057b2b632f86`. Each example preserves the five generation units in order 0–4, exact adoption, ExecutionPackage IDs, Prompt bytes and model parameters. Original canonical SQLite reconciliation is in [.tmp/m11/final-independent-audit/canonical-content-recheck.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-independent-audit/canonical-content-recheck.json); its hash and source DB witnesses are unchanged.

i2v AssetVersion `d795cde0-d80d-426d-ae22-73abf2de681a` is the actual authored **68-byte, 1×1 PNG test asset**, SHA256 `05dd14c33aa05daa4e84c3e3da9e5968db8d4883fc376568152afbb15128afb3`, matching source bytes, AssetVersion and copied payload. Every emitted LoadImage references exactly `hairuibo/<exportId>/images/<assetVersionId>-<sha256>.png`, corresponding to its actual `inputs/images/` file and Chinese README staging to `ComfyUI/input/hairuibo/<exportId>/`. No absolute source paths, required unresolved assets, unexpected files or credential leakage were found by the original security audit; the exact checked bytes remain unchanged.

These examples use `minimax_h3` / `h3`, five 12.2s adopted units from a **61s Shot**, audited **24fps / 294 frames / 12.25s aligned duration**, and linked resolution provenance. The **600s business interval is metadata, not 600s of generated-video coverage**. Public Core planning and labeled `test_override` capability inputs are authored integration fixtures; they do not prove live vendor capability, production image quality or generated output.

## Ownership, security, migrations and archives

Movie uses real canonical Work/Act; Short Drama uses real Work/Episode. Business interval enumeration/readiness is complete. An unfinished individual selection blocks, full scope records explicit unfinished omissions, and completed incompatible content blocks. Export-time model overrides do not mutate Portfolio, Prompt Version, GenerationExecutionPackage or source assets. The workflow modules consume M09/M10 public owners; no duplicate Prompt, Portfolio, Character, Asset, Director Planning or ExecutionPackage fact owner was introduced. The sole upstream API addition is the audited read-only Prompt repository `readRevision(projectId)`; existing load/save bodies are unchanged.

Project-scoped persistence, typed IPC, actual ProjectSession ownership, sanitized Chinese errors and absence of renderer raw Node/SQLite are covered by the unchanged source audit and tests. Actual native integrity/FK and clone/import/live WAL backup/restore evidence is retained. Independent audit's three Project DBs plus Registry/Global show integrity `ok`, FK errors 0, unchanged original Portfolio/Prompt SQL, completed records 2/2/1 and saved template v2. Registry/Global have zero Workflow tables. Sealing does not mutate those DBs or original evidence.

All **48 historical migration definitions** are preserved: Registry **3→3**, Global **15→15**, Project **30→31** with only additive `m11_a07_workflow`. All 23 directly compared historical migration files match their original SHA256; builtin registration is only additive. The unchanged migration audit proves definition equality. No migration/code/test changes are permitted in the seal commit.

Pinned Core source commit: `2df804412b0e81545490d063aab87f96df449896`; current Core worktree is clean. TGZ `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz` SHA256 `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78`. Existing ZIP `.tmp/m09/artifacts/hairuibo-director-core-v2.1.1-m09-execution-final.zip` SHA256 `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d`. Both were rehashed; archive metadata matches M10. `pnpm-lock.yaml` SHA256 `e7ed0c72ddb47afcf7dddc945a92f537aea6f3411745e99e6633be4a986fc6f1`; both YAML dependency package/snapshot sections remain unchanged, with only intentional workspace importer/link additions.

The following 36 historical objects match **both** original baseline witnesses; final tag verification permits only the two explicitly authorized new M11 tags in addition.

| Historical ref             | Unchanged object ID                        | Peeled commit                              |
| -------------------------- | ------------------------------------------ | ------------------------------------------ |
| refs/tags/A37-SEALED       | `ea95dfe5d640448afa79ae12d01017fe11e4efdf` | lightweight                                |
| refs/tags/A38-SEALED       | `fa12208f2001d543f0b575c2552fe9a03e82da53` | lightweight                                |
| refs/tags/B01-SEALED       | `492cabb596a53ae48617ab9e6b475f093d5791b5` | `58bc5fc8366607a11ead6a561061a1c36af255a4` |
| refs/tags/B02-SEALED       | `76edb1696d00c1429182e6924fdd89f487b4e84b` | `69236a128a6468b0c41198a6e348f1b7f8a9603d` |
| refs/tags/B03-SEALED       | `7f4d5f37cca9e6b55b8039b067e7b530a613428c` | `68b0e107076ee10c1c635a57ff64d9cc7194b14f` |
| refs/tags/B04-SEALED       | `4543384ef60ec8df45301fe644e3d5234c9e52fb` | lightweight                                |
| refs/tags/B05-SEALED       | `740babd7a581e7ff36992f17e4cdadcb75b8cf17` | lightweight                                |
| refs/tags/B06-SEALED       | `3794d420044b289a6414402a7be8ae4b9dff1e07` | `d150c939a4c0e5f2ebb3381fd690d4f821dba846` |
| refs/tags/B07-SEALED       | `d057f25c0a1dcc5cf8917cf4e5572848884d9ff7` | `726bd0fbf64a092a4590e3d794300d0d70432740` |
| refs/tags/B08-SEALED       | `c3819ac27093f96838787487c840d98fd675f642` | `991be3a3fe92e76eabdb60aea9d06d4ea49a47fa` |
| refs/tags/B09-SEALED       | `4c5e22b4cc75e38494866c398b7f14e43db5fda0` | `f46d577d011b55133ccf3b1f7f362efbbdeefbf4` |
| refs/tags/B10-SEALED       | `11f22e611d8c8542f1804f0b44bd5d2602705618` | `8555f5418b69f3e13214eca0b2809113c50d330d` |
| refs/tags/B11-B18-SEALED   | `1719b0393a341ef3574970a24fedf0dbbe7fabde` | `99306e95bb935f1e3b2c2dc3151420fc567865f0` |
| refs/tags/B11-SEALED       | `ea08e982d21e7ffac7324e7cb45b87147080b965` | `30f5b0539987a0203b0f90d9ce84c365cadbfaff` |
| refs/tags/B12-SEALED       | `0edd494771807658dd356299440dfd79a7eb7b48` | `d6b5405d3302cd8b0ea809a21f52083b7fd8fb7b` |
| refs/tags/B13-SEALED       | `30572abe264e97c21eca3dfe99c97c71b6706160` | `9d0547a7e8b876c415721be05fc47c60d32a5989` |
| refs/tags/B14-SEALED       | `4d9068f556c37a5802447bf746f5a37a035829aa` | `617df1cf5867ce28c6d613cd4933b34ad3cba010` |
| refs/tags/B15-SEALED       | `e1035f1791add4963c7aee11c1838bf8e88af530` | `b61d396ca6ac0aa0b80083bfb845474c9739b34a` |
| refs/tags/B16-SEALED       | `e7ffa8fb51f6bdea93de973b46ba15cef7530122` | `4caf8fe918d8f79184bd0ca7eacfb3319d30aea8` |
| refs/tags/B17-SEALED       | `072df726dc2899ef6f77c531bb7b92756aea50bf` | `7c28634e2f753dbaecf32c920d74cf29d92aae25` |
| refs/tags/B18-SEALED       | `e451034b5bd5846fa56de6f25b8e63f779fd1878` | `99306e95bb935f1e3b2c2dc3151420fc567865f0` |
| refs/tags/M08-CLEAN-SEALED | `0a95c40a57f0e607d781e6c0c9ed4a316017328e` | `9b5b0a1f242eae2d24ed529880a96aaf71c48970` |
| refs/tags/M08-F-SEALED     | `34537b5182f29ae66c5caaabf9b8ef54d8a9139b` | `918af129824a2e812577715b0c6e1a90713ea3bd` |
| refs/tags/M09-FINAL-SEALED | `6c0c79de7a416a560baa6892451336730cb9b94d` | `60c6a4e9e6383fe2755058f3de5276f7d20b3710` |
| refs/tags/M10-FINAL-SEALED | `cef3c393fa574d245e9dd091a700398431f02bff` | `45f129bb7fbb993a2f934d74db59713ac4910bd2` |
| refs/tags/m00-final        | `f39087a19050427ecbc9c5091e57f1c19cbca2bc` | lightweight                                |
| refs/tags/m01-final        | `9aaea6262c041a2ffcf6cda04ee5be09ce024fe3` | lightweight                                |
| refs/tags/m02-final        | `f42b8a38e5d471bd7abc654e780e2b6c62382df3` | lightweight                                |
| refs/tags/m03-final        | `cf84758d9730808764f5697d4e74374cbb9c7344` | lightweight                                |
| refs/tags/m04-final        | `920b1ea3ac817747cbea16895b0b4e0fb0f1a66e` | lightweight                                |
| refs/tags/m05-final        | `24fc1293aa71871c780c890173c526403b172ebb` | `4076a2fd05bdc04bd5b3d3645f6e2e339e550051` |
| refs/tags/m06-final        | `d569aa0efe1cb2b469f68edb67f3e2376ca5e25b` | lightweight                                |
| refs/tags/m07-final        | `00a51513a11cbdef3903dfad07d5e0f40265ba9b` | lightweight                                |
| refs/tags/m08-final        | `925f5bbdba27bb84dd497cbaa5f8d73c795ec797` | `9b5b0a1f242eae2d24ed529880a96aaf71c48970` |
| refs/tags/m09-final        | `3e48b3740442b3eb56837806336dc3022cc42576` | `60c6a4e9e6383fe2755058f3de5276f7d20b3710` |
| refs/tags/m10-final        | `a98b1e9e4ff3ad233719ec5bc475a57bfe4726de` | `45f129bb7fbb993a2f934d74db59713ac4910bd2` |

## Final release scope and limitations

Supported release scope is **only local directory exports for MiniMax H3 t2v/i2v using the exact audited ComfyUI UI-format workflows and approved, hash-bound mappings**, subject to actual canonical source, capability, parameter and asset readiness checks. Import recognition or manually changed capability flags cannot grant export authority. Audited template SHA256: t2v `05d8f0b9da13f0630f5941b48036103fd0d68737c65279693f8b87e57c9a6832`; i2v `5394ff4415bf1a61245b1a10ad9b72356c4840ca4c521f0d37cfe7185e53c76a`; adapter `hairuibo-h3-ui/1`.

Other H3 modes, modified/reformatted/Director/API-format graphs, non-H3 models and other targets remain disabled or unverified. No actual ComfyUI runtime, cloud GPU, vendor generation, queue, video download, upscale, stitching or Portfolio generated-video writeback is introduced. No M12 implementation is introduced. The seal commit changes only this report and four documentation corrections; production source, tests, migrations, lock and archives are byte-identical to the independently audited A12 HEAD.

```text
M11_FINAL_SEAL_AUTHORIZED=YES
CRITICAL_BLOCKERS=0
LIVE_COMFYUI_LOAD_EXECUTION=NOT_TESTED
LIVE_VENDOR_GENERATION=NOT_EXECUTED
OPEN_DESIGN_FORMAL_APPROVAL=UNVERIFIED
SUDDEN_POWER_LOSS_FILESYSTEM_SQLITE_ATOMICITY=NOT_VERIFIED
POST_RESTART_NEW_EXPORT=NOT_VERIFIED
```

Each retained example shares one upstream canonical **Prompt Version across its five units**, containing multi-group text. Exact canonical bytes are preserved per unit; distinct individually authored per-unit prompts or an unowned Prompt splitter are not implemented/proven. Handled failures/cancellation have rollback evidence; sudden power loss between directory publication and SQLite commit remains unproven. Stronger claims require actual crash/recovery consistency experiments. Target load/execution requires genuine installed ComfyUI/model/custom-node runtime evidence; vendor generation requires an actual vendor job; formal design approval requires supplied approval provenance. None is substituted by simulation or a report assertion.

## Sealing checks and documentation corrections

Fresh executed reconciliation: `node .tmp/m11/final-seal/verify-seal.mjs pre`, exit **0**, log [.tmp/m11/final-seal/pre-seal.log](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/pre-seal.log), exit witness [.tmp/m11/final-seal/pre-seal.exit.txt](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/pre-seal.exit.txt), Git argument arrays/stdout/exits [.tmp/m11/final-seal/pre-commands.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/pre-commands.json). It reads original process evidence through the audit-only `regression-evidence-recheck.mjs`; no test runner/build is launched. Exact full pre-seal result: [.tmp/m11/final-seal/pre-seal-evidence.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/pre-seal-evidence.json).

Narrow documentation corrections: package full-scope skip counts; completion report separates original test runs and A12 checkpoint from later seal authorization; regression report retains historical no-authorization state with a subsequent authorization cross-reference; stage ledger identifies the exact A12 handoff SHA and adds the later authorization. No original audit, process log, machine result or earlier A12 report is overwritten.

Required commit/tag sequence from the worktree (terminal receipts record actual outcomes):

```powershell
pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy exec prettier --write docs/m11/M11_COMPLETION_REPORT.md docs/m11/M11_EXPORT_PACKAGE_CONTRACT.md docs/m11/M11_FINAL_REGRESSION_REPORT.md docs/m11/M11_STAGE_LEDGER.md docs/m11/M11_FINAL_SEAL_REPORT.md
git diff --check
# Commit only the five listed documentation files; existing pre-commit format check remains active.
git commit -m 'docs(m11): record final seal scope and verified evidence'
node .tmp/m11/final-seal/verify-seal.mjs pretag
# Both tag refs must still be absent; explicit user authorization is already present.
git tag -a M11-FINAL-SEALED <M11_FINAL_HEAD> -F .tmp/m11/final-seal/tag-message.txt
git tag -a m11-final <M11_FINAL_HEAD> -F .tmp/m11/final-seal/tag-message.txt
node .tmp/m11/final-seal/verify-seal.mjs final
```

The commit hook checks formatting; its new result is a sealing-time check, unlike recorded regression results. Subsequent exact commands/exits, commit-only file membership, report digest, tag object types/hashes/peeled commits and unchanged historical objects are in [.tmp/m11/final-seal/final-seal-evidence.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/final-seal/final-seal-evidence.json) with commit/tag logs and exit witnesses in the same folder. All new temporary artifacts remain under worktree `.tmp/m11/final-seal/`. Nothing is written to the Windows Desktop root. After successful verification, **STOP; do not begin M12**.
