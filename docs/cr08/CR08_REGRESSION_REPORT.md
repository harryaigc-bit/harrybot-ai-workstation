# CR-08 — regression report

Code candidate (everything below ran on it): **`ef8da03fbadc2d673d7e4f5b67b465887e9f7f08`**, branch `feature/cr08-world-map-integration-acceptance`, worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration`. Versus the CR-04 final HEAD `4f90cbf59e7b60a88ac40626dc3e571489aec6b5` it changes **three test files only** (`git diff --name-only 4f90cbf ef8da03`): `cr06c-app-e2e.mjs` (+13/−2), `cr08-combined-e2e.mjs` (new), `cr08-electron.cjs` (new). **No product source, contract, migration or unit test changed in CR-08.** The CR-08 documents are added in a later docs-only commit (verified in the handoff).

## 1. Gates — sequential, on the exact candidate, working tree clean before and after

| Gate                                 | Command                                              | Result                                                                                                |
| ------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Native ABI for tests/builds          | `pnpm native:node`                                   | exit 0                                                                                                |
| Typecheck + lint + production build  | `pnpm turbo typecheck lint build --force --continue` | **78 / 78 tasks successful, 0 cached**, exit 0 (1 m 55 s); only Vite's pre-existing chunk-size notice |
| Prettier                             | `pnpm exec prettier --check .`                       | all files formatted, exit 0                                                                           |
| Tests — one uninterrupted serial run | `pnpm turbo test --force --continue --concurrency=1` | **52 / 52 tasks successful, 0 cached, exit 0** (13 m 39 s = 819 s)                                    |
| Vitest (23 packages)                 | —                                                    | **6345 passed, 0 failed, 0 skipped**                                                                  |
| node:test (5 packages)               | —                                                    | **212 tests, 212 pass, 0 fail, 0 skipped**                                                            |
| **Total**                            | —                                                    | **6557 passed, 0 failed, 0 skipped**                                                                  |
| Working tree                         | `git status --porcelain`                             | 0 entries before the gate sequence and after it                                                       |

The numbers equal the CR-04 final report (6557 = 6345 + 212), as they must: no unit test was added or removed. The test gate ran **once, uninterrupted**; there was no failed or restarted gate run. Per package (vitest): desktop 1322, database 1565, database-entry-core 1095, screenplay-engine 563, world-map-core 416, asset-core 276, story-engine 261, project-core 244, character-core 137, location-core 103, prompt-engine 69, ipc-contracts 61, shared-types 58, blocking-preview 43, workflow-domain 39, execution-domain 23, portfolio-domain 23, prompt-domain 14, error-codes 9, logger 9, prompt-workspace 9, server 5, ui 1. node:test: portfolio-production 87, workflow-production 56, prompt-engine 35, execution-production 25, prompt-workspace 9. Raw logs: `.tmp/cr08/gates/` (git-ignored).

## 2. Real-application regression on the same build

`pnpm native:electron` first (exit 0); the desktop `dist` is the one produced by the gate above at `ef8da03`.

| Suite                                         | Result on `ef8da03`                            |
| --------------------------------------------- | ---------------------------------------------- |
| `cr06c-bundle-audit.mjs`                      | **PASS** (main chunk free of Three.js / host)  |
| `cr06c-app-e2e.mjs --expect READY` (CR-06c)   | **PASS ×10 of 10**, 28 steps each (53 s each)  |
| `cr07-app-e2e.mjs` (CR-07 spatial editing)    | **PASS**, 20 steps, 150 UI actions             |
| `cr04-app-e2e.mjs` (CR-04 B14 package)        | **PASS**, 13 steps, 62 UI actions              |
| `cr08-combined-e2e.mjs` (combined, this task) | **PASS ×3 of 3**, 16 steps, 88 UI actions each |

The unit-level suites of CR-06c (preview host, session guard, context-loss hardening), CR-07 (draft store, 2D/3D editor, scene service, B18 matrix) and CR-04 (package validator, export/import services, asset port, lifecycle, panel) are part of the 6557 above and unchanged.

## 3. The intermittent failure of the CR-06c E2E — investigation (disclosure)

The CR-04 report disclosed one intermittent failure of this pre-existing driver ("toolbar moved") that it could not root-cause. In CR-08 it recurred, so it was investigated instead of rerun silently.

**Observed runs of the original driver logic in this task:** 1 pass on the CR-04 build; clean series 7 pass / 1 fail; instrumented copy 9 pass / 1 fail; instrumented copy 29 pass / 1 fail → **3 failures in 49 runs (≈ 6 %)**, two different assertions:

| #   | Failure                                                                                                                                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Verdict                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | `context lost #6: toolbar moved` (toolbar y 125.33 instead of 152); the CR-04 report's first run: y −294.67                              | same family as B                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | consistent with B (a window geometry applied late moves the toolbar); these two were not instrumented, so this is a likely, not a proven, cause                                                                                                                             |
| B   | `context lost #1: toolbar moved` (toolbar **width 1087.33 instead of 821.33**)                                                           | the same run's recorded step “window widths 1366/1100/960/800” shows toolbar widths **821.33 / 821.33 / 821.33 / 1087.33**; every passing run shows **521.33 / 681.33 / 821.33 / 1087.33**. An 800 px window cannot have an 821 px toolbar: the shrink had not been applied to the page when the driver measured, and the baseline taken after the final `setSize(1366, 900) + sleep(400)` was therefore wrong                                                                                      | **Driver synchronization defect, root-caused.** `BrowserWindow.setSize` returns before the OS applies the size to the page; the driver trusted a fixed sleep. The product layout is stable and correct once the window has its size.                                        |
| C   | `the preview resumes with the identical picture` (once in 49): the recovered picture is the same terrain, **zoomed in**, same image size | window sizes were normal in that run; of the two wheels (−500) sent while the session was unverified, the first was held back (never reached the bubble phase) and the second reached the bubble phase with `defaultPrevented` set, i.e. the guard let it through and the camera zoomed. Deterministic probes: 6 wheels sent right at gate entry followed by immediate recovery → recovered == pre in **4 of 4**; 2 wheels during the gate → pass in 1 of 1; 14 runs under CPU load → no recurrence | **Not root-caused.** Gate-state input is refuted as the cause. Hypotheses left: a check completing successfully across the failure injection (the guard then lets one wheel through for ≤ 1 s) — plausible but not proven. Camera-only effect (no protected read, no data). |

**Fix applied (test code only):** `setWindow` in `cr06c-app-e2e.mjs` now waits until the page itself reports the size Main set (`window.outerWidth/outerHeight`, 15 s timeout) after `setSize`. **Every assertion and every timeout threshold of the driver is unchanged**; the wait only makes a precondition explicit. Evidence after the fix: 14 instrumented runs under artificial CPU load (16 busy loops on 32 cores) 14/14 pass; **10/10 on the final candidate**; 0 layout failures in 24 runs.

**Honest residual:** failure C (≈ 2 % of runs of the original driver, 0 of 24 after the fix — too few to claim it is gone) is neither proven to be a product defect nor a driver defect. It concerns only the camera of a preview that was already displayed and does not touch data; it is recorded as an open item in the handoff and does not affect any WorldMap data-integrity conclusion. Diagnostic copies of the driver with scroll/focus/wheel/UI-state logging are kept under `.tmp/cr08/diag-scripts/` (git-ignored, not part of the candidate). A first attempt to repeat the series in the background accidentally ran two loops at once; those results share output directories and were **discarded** (kept under `.tmp/cr08/reg-discarded/`, not counted above).

## 4. Reproduce

```
pnpm native:node && pnpm turbo typecheck lint build --force --continue
pnpm exec prettier --check .
pnpm turbo test --force --continue --concurrency=1
pnpm native:electron
node apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs
node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY
node apps/desktop/tests/world-map-3d/cr07-app-e2e.mjs
node apps/desktop/tests/world-map-3d/cr04-app-e2e.mjs
node apps/desktop/tests/world-map-3d/cr08-combined-e2e.mjs
```
