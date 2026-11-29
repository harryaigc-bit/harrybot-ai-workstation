# CR-08 follow-up — camera input race: regression report

Code candidate (the gates and the final real-app regression below ran on it): **`c0a3b132cf51853605a2ed6534c289e6ba4f0a7a`**, branch `feature/cr08-world-map-integration-acceptance`, worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration`. History: `c0a3b13` ← `d27a266` ← `2b1a2e1` (report commit of CR-08) ← `ef8da03` (CR-08 code candidate). `git diff --name-only 2b1a2e1 c0a3b13` lists exactly three files: `apps/desktop/src/renderer/world-map-3d-host/previewHost.cameraInput.test.ts` (new), `apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs` and `apps/desktop/tests/world-map-3d/cr06c-electron.cjs`. `d27a266` (the first of the two commits) was gated and regression-tested as well; its results are listed where they differ. **No production source, contract, migration or existing unit test changed.** The reports of this follow-up live in `.tmp/cr08/followup/reports/` (git-ignored); they are not part of any commit.

## 1. Gates — sequential, on the exact candidate, working tree clean before and after

| Gate                                 | Command                                              | Result                                                                                                                              |
| ------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Native ABI for tests/builds          | `pnpm native:node`                                   | exit 0                                                                                                                              |
| Typecheck + lint + production build  | `pnpm turbo typecheck lint build --force --continue` | **78 / 78 tasks successful, 0 cached**, exit 0 (106 s on `c0a3b13`; 137 s on `d27a266`); only Vite's pre-existing chunk-size notice |
| Prettier                             | `pnpm exec prettier --check .`                       | all files formatted, exit 0                                                                                                         |
| Tests — one uninterrupted serial run | `pnpm turbo test --force --continue --concurrency=1` | **52 / 52 tasks successful, 0 cached, exit 0** (852 s on `c0a3b13`; 926 s on `d27a266`)                                             |
| Vitest (23 packages)                 | —                                                    | **6353 passed, 0 failed, 0 skipped** (desktop 1330)                                                                                 |
| node:test (5 packages)               | —                                                    | **212 tests, 212 pass, 0 fail, 0 skipped**                                                                                          |
| **Total**                            | —                                                    | **6565 passed, 0 failed, 0 skipped** (+8 over the 6557 of CR-08: the new test file)                                                 |
| Working tree                         | `git status --porcelain`                             | 0 entries before the gate sequence and after it                                                                                     |

Gates were run although production code did not change, because test files were added; they were run **twice** with identical numbers — on `d27a266` and again on `c0a3b13` after the lifecycle diagnostics were committed. There was no failed or restarted gate run. Raw logs: `.tmp/cr08/followup/gates/` (git-ignored).

## 2. Focused tests (`previewHost.cameraInput.test.ts`, 8 tests, about 2.1 s)

| #   | Test                                                                                                                          | Pinned property                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | unreadable checks: no wheel reaches the camera at any spacing; the triggering wheel is never replayed; afterwards input flows | exact camera unchanged in the unverified state (1–2 failed reads); normal verified-session control resumes               |
| 2   | a check that never answers is not a verification                                                                              | 20 wheels, one check in total, camera unchanged; flows after the answer                                                  |
| 3   | a failed read inside the freshness window cancels the freshness                                                               | the next wheel is held back                                                                                              |
| 4   | three unreadable checks close the preview                                                                                     | the gate does not guard input (nothing displayed); the recovery re-frames the camera exactly                             |
| 5   | a zoom made while verified is user state                                                                                      | unverified phases never undo it, a gate recovery replaces it with the framing (the mechanism of the recorded failure)    |
| 6   | context loss and restoration while a check is pending                                                                         | session recovery path: the guard alone shields the re-enabled controls; verified input flows afterwards                  |
| 7   | manual renderer recreation                                                                                                    | the new instance is guarded from the first stale moment; verified input flows                                            |
| 8   | 150 seeded sequences × 16 actions against an independent oracle                                                               | 0 violations; 81 wheels in the class "terrain displayed, not fresh", moved and not-moved both occur, the gate is reached |

**Mutation checks of the unit tests** (production file mutated, tests run, file restored byte-for-byte — `cmp` against the saved original; `git status` clean afterwards):

| Mutation                                          | Result                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| guard does not call `stopPropagation`             | caught (6 of the then 7 tests failed)                                                  |
| freshness never expires                           | caught (4 of 7)                                                                        |
| a pending check counts as verified                | caught (4 of 7)                                                                        |
| a failed read does not clear `verifiedAt` — alone | **not caught**: redundant with the `unverified` flag (two independent defences)        |
| the `unverified` flag is ignored — alone          | **not caught**: redundant with `verifiedAt = null`                                     |
| both of the previous two together                 | caught by the sweep (seed 16, seed 17, …) and by test 3, which was added for this case |

## 3. Real-Electron CR-06c E2E — what changed in the driver (all assertions and timeouts of the existing steps unchanged)

1. **New deterministic step** (29 steps now instead of 28): `get-current-context` is held in Main (a check that cannot answer); after the freshness window has expired _with the hold in place_, 12 real wheels are sent; `window.__wheelThrough` (wheels that reached the bubble phase, i.e. were not held back) must not move; the picture must be unchanged (pixel difference, tolerance 2 levels, 0 pixels over it); after the answer the next wheel must zoom visibly (≥ 1000 pixels; measured 187,399 in each of 20 runs).
2. The framed picture is established (`聚焦地形`) before it is snapshotted for the recovery comparison, so stray earlier camera input cannot invalidate the "identical picture" comparison.
3. Wheel input that is not the driver's (trusted, `deltaY` other than −500) is recorded in `result.externalInput` and printed on failure.
4. (`c0a3b13`) **Lifecycle diagnostics:** `cr06c-electron.cjs` logs `render-process-gone`, `child-process-gone`, window `close`/`closed`/`unresponsive`, `window-all-closed`, `before-quit` and the exit code to `<userData>/lifecycle.log`, and the driver prints it when a run fails. Validated with a throw-away script: a normal close logs `window close | window closed | window-all-closed | before-quit | process exit 0` and Playwright says _"Target page, context or browser has been closed"_; a killed renderer logs `render-process-gone {"reason":"killed"}` and Playwright says _"Target crashed"_. Diagnostics only.

**Real-app mutant check.** The renderer was rebuilt with the guard bypassed while a check is in flight (`… || this.checkInFlight`), staged by `cr06c-bundle-audit.mjs` (the driver copies that snapshot, not `dist/renderer`), and the E2E run: it failed at **`no wheel reached the camera controls while the check was pending: 13 !== 1`**, after all 18 earlier steps — including the old failure-injection loop — passed with the bug. The clean snapshot was re-staged (asset hash `index-osHdlZz4.js` again, identical to the gate build) and passes. Two earlier "mutant" attempts in this task were invalid (a hash-noise failure; a build that the driver discarded) and are **not** used as evidence; see the investigation report §6.

## 4. Series of real-Electron runs in this follow-up (every run listed; none discarded except where stated)

| Series                                                          | What                                                                     | Result        | Failures and their cause                                                                                                                                                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| instrumented copy, original step set + window fix (always-dump) | event/session-state instrumentation, idle poller                         | **30 / 30**   | none; **0 foreign wheels**; physical input reached the window as pointer moves in runs 24–26                                                                                                                           |
| amended driver v1 (new step: waited, then held; exact hash)     | first version of the new step                                            | 8 / 15        | 4 × the new step's own race with the page's 5 s check and hash noise; 2 × application window closed during the run; 1 × `page.screenshot` timeout. Physical input recorded in runs 1–9; **13 foreign wheels in run 4** |
| amended driver v2 (hold first; exact hash)                      | race fixed                                                               | 13 / 15       | 2 × exact-hash comparison failing with the same hash pair as the failures analysed in the instrumented copy (a single pixel differing by one level); no physical input in any of the 15 runs                           |
| instrumented copy of v2                                         | markers, hashes and UI state                                             | 19 / 21       | 2 failures captured (runs 14 and 21), each the same hash pair as v2's: the two screenshots differ in **1 pixel by 1 level**; camera unchanged, all 12 wheels held back (no bubble-phase wheel event)                   |
| **amended driver v3 (final: pixel difference, tolerance 2)**    | 20 runs, idle poller running                                             | **20 / 20**   | none; 0 physical input moments, 0 foreign wheels; held-phase maximum difference 1 in 4 runs (the noise, now absorbed); release zoom 187,399 pixels in every run                                                        |
| reproduction, old logic, injected stray notches (both signs)    | `webContents.sendInputEvent` wheels before the "picture before" snapshot | **fails ×2**  | at `the preview resumes with the identical picture`, with the **same SHA-256 pair as the original failure** (sign +100 ×4, −100)                                                                                       |
| reproduction, amended logic, same injection (both signs)        | same                                                                     | **passes ×2** | the external input is reported                                                                                                                                                                                         |
| accidental concurrent loops (previous task)                     | two loops writing the same directories                                   | discarded     | not counted anywhere                                                                                                                                                                                                   |

## 5. Final real-Electron regression (native ABI Electron; bundle audit first, as documented)

**On `c0a3b13`** (the final candidate; the OS recorded **no physical input** during the whole 686 s sequence, 0 foreign wheels in the 10 CR-06c runs):

| Suite                              | Result                                          |
| ---------------------------------- | ----------------------------------------------- |
| `cr06c-bundle-audit.mjs`           | PASS                                            |
| `cr06c-app-e2e.mjs --expect READY` | **PASS ×10 of 10** (29 steps each, ≈ 59 s each) |
| `cr07-app-e2e.mjs`                 | **PASS**, 20 steps, 150 UI actions              |
| `cr04-app-e2e.mjs`                 | **PASS**, 13 steps, 62 UI actions               |
| `cr08-combined-e2e.mjs` (×3)       | **PASS ×3**, 16 steps, 88 UI actions each       |
| Working tree after the sequence    | clean (0 entries)                               |

**Earlier on `d27a266`** (same product source; test-file differences only in the diagnostics): bundle audit PASS; CR-06c E2E series 1 **9 of 10**, series 2 **9 of 10** — in each series **one run lost its application window** (`locator.click` / `locator.waitFor: Target page, context or browser has been closed`, after 15 and after 22 passed steps), with 3 and 12 physical-input moments recorded in those runs and 7 and 51 in the series; CR-07, CR-04 and combined ×3 PASS (same counts). These two runs are failures of the environment, not of the application as far as can be told: the message matches a **normal close** (see §3 item 4 — validated afterwards), no renderer-crash message was produced, but the lifecycle log did not exist yet, so the cause was not captured. They are listed, not discarded, and the series is not counted as a clean 20/20.

## 6. Application defects vs driver defects (all failures of this task, classified)

| Failure                                                                                         | Class                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "the preview resumes with the identical picture" (the original; 1 in 49 runs of the old driver) | **external input** (physical wheel) in the verified state + by-design re-frame; reproduced hash-exactly; driver precondition added                                                                                                                                       |
| toolbar width 821 vs 1087 (previous task)                                                       | **driver** (window size applied late) — fixed earlier                                                                                                                                                                                                                    |
| toolbar y 125.33 vs 152 (previous task; 446.67 px in the CR-04 task)                            | **not root-caused**; consistent with a document scroll by external wheel input (the recorder now logs it); no product defect observed                                                                                                                                    |
| new step failed in 8 runs over its three versions (4 + 2 + 2)                                   | **driver**: the first version raced the page's own 5 s check (and in one run foreign wheels arrived); the later ones compared exact hashes of two captures of an unchanged view that differ in 1 pixel × 1 level — fixed (hold first; pixel difference with tolerance 2) |
| application window closed (4 runs) / screenshot hung (1 run)                                    | **environment**: all during recorded physical input; the "closed" message matches a normal close, not a crash (validated); cause not captured (lifecycle log added afterwards)                                                                                           |
| any failure attributable to the application's input guard                                       | **none**                                                                                                                                                                                                                                                                 |

## 7. Reproduce

```
pnpm native:node && pnpm turbo typecheck lint build --force --continue
pnpm exec prettier --check .
pnpm turbo test --force --continue --concurrency=1
(cd apps/desktop && pnpm exec vitest run src/renderer/world-map-3d-host/previewHost.cameraInput.test.ts)
pnpm native:electron
node apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs      # stages the renderer snapshot the E2E uses
node apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs --expect READY
```

Run the real-app suites on a desktop nobody is working at: the test windows are visible and take pointer, wheel and keyboard input (§6).
