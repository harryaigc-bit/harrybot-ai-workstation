# M12 Final Regression Report

## Full repository regression

```bash
pnpm exec turbo run test typecheck lint build --force --concurrency=1 --cache-dir=.tmp/m12/turbo-cache
```

Run at HEAD `8e7a094a3efcd97388d08bcc149d611fff08f212` (all M12 code; later commits are documentation only): **96/96 tasks successful, 0 cached, exit 0, 19m34.299s** (2026-10-11 10:04–10:23 +08:00). Log: `.tmp/m12/logs/a11-full-regression.log`. Per-package counts: `.tmp/m12/artifacts/a11-test-counts.txt`.

| Package                    | Tests         | Package                             | Tests              |
| -------------------------- | ------------- | ----------------------------------- | ------------------ |
| desktop                    | 535           | database                            | 1322               |
| database-entry-core        | 1095          | screenplay-engine                   | 563                |
| world-map-core             | 349           | story-engine                        | 261                |
| project-core               | 243           | asset-core                          | 231                |
| character-core             | 133           | location-core                       | 103                |
| portfolio-production (M10) | 83 node tests | prompt-engine (M09 / Director Core) | 69 + 35 node tests |
| workflow-production (M11)  | 56 node tests | blocking-preview                    | 43                 |
| ipc-contracts              | 40            | shared-types                        | 39                 |
| workflow-domain            | 39            | portfolio-domain (M10)              | 23                 |
| prompt-domain              | 14            | logger                              | 9                  |
| prompt-workspace (M09)     | 9 node tests  | error-codes                         | 8                  |
| server                     | 5             | ui                                  | 1                  |

All typecheck, lint and build tasks are included in the 96 and passed. `prettier --check .` exits 0 (`.tmp/m12/logs/a11-prettier.log`).

For comparison, the clean A00 baseline at `459030a` was also 96/96 (`.tmp/m12/logs/a00-baseline-serial.log`). M12 changed the counts only in the packages it touched: desktop 467→535 (+68), workflow-domain 10→39 (+29), ipc-contracts 37→40 (+3), error-codes 7→8 (+1); compare `.tmp/m12/artifacts/a00-test-counts.txt` with `a11-test-counts.txt`. Every M09/M10/M11 owner package has the same counts and stays green.

## Sealed state and history

| Check                                                                      | Result                                                                                                          |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `m10-final^{}` = `M10-FINAL-SEALED^{}`                                     | `45f129bb7fbb993a2f934d74db59713ac4910bd2` (unchanged)                                                          |
| `m11-final^{}` = `M11-FINAL-SEALED^{}`                                     | `a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1` (unchanged); HEAD descends from it                                   |
| Total tags                                                                 | 38; no `m12*`/`M12*` tag                                                                                        |
| Migrations / Prisma / SQL schema changed since the M11 seal                | 0 files                                                                                                         |
| M09–M11 owner packages, `vendor/` (Director Core TGZ), sealed docs changed | 0 files (`scripts/m12/persistence-audit.mjs`, exit 0)                                                           |
| Existing files touched                                                     | Additive registrations only: contracts, error codes, preload, App navigation, desktop build configs             |
| Physical M11 packages (5) through `verifyWorkflowPackage`                  | All verify; manifest and checksum hashes equal the M11 contract (`scripts/m12/precheck.mjs`, exit 0)            |
| M12 preparation of those 5 packages                                        | All pass, including prompt preservation and the i2v image hash (`scripts/m12/real-package-prepare.mjs`, exit 0) |
| Windows Desktop root                                                       | No new files since A00. All logs, builds and artifacts are under `D:/hairuibo-worktrees/hairuibo-m12/.tmp/m12/` |

## Electron runtime regression

The built app passed the `offline`, `live` (remote ComfyUI 0.3.67) and `interactive` phases after the last code change. See [M12_ELECTRON_RUNTIME_REPORT.md](M12_ELECTRON_RUNTIME_REPORT.md). The `better-sqlite3` native binary was switched to the Electron ABI for runtime runs and restored to the Node ABI before every test run, using the repository's own `native:*` scripts.

## Environment notes for reproduction

- Fresh worktrees need the empty scratch folder `.tmp/m09/artifacts`. A sealed M09 test writes there without creating it (see the A00 ledger).
- The shell reaches the internet through the user's proxy. Electron uses the same system proxy; Node's built-in `fetch` does not, so runtime harness HTTP checks go through the app's own session.
