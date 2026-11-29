# CR-08 — final acceptance addendum (camera input race follow-up)

Branch `feature/cr08-world-map-integration-acceptance`, worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration`. **Nothing merged, nothing pushed, no other worktree modified, M14 not started, no WorldMap feature added, no production code changed.** This addendum supersedes only what is stated in §2; everything else in `docs/cr08/` (committed in `2b1a2e1`) stands.

## 1. Identifiers and state

| What                                              | Value                                                                                                                                                                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HEAD (= code candidate of this follow-up)         | **`c0a3b132cf51853605a2ed6534c289e6ba4f0a7a`**                                                                                                                                                                                                                |
| Parent chain                                      | `c0a3b13` ← `d27a266` ← `2b1a2e1` (CR-08 reports) ← `ef8da03` (CR-08 code) ← `8f71016` ← `4f90cbf` (CR-04 final)                                                                                                                                              |
| Files changed by this follow-up                   | `apps/desktop/src/renderer/world-map-3d-host/previewHost.cameraInput.test.ts` (new), `apps/desktop/tests/world-map-3d/cr06c-app-e2e.mjs`, `apps/desktop/tests/world-map-3d/cr06c-electron.cjs` — nothing else (`git diff --name-only 2b1a2e1 c0a3b13`)        |
| `git status --porcelain`                          | **0 entries** (before the gates, after the gates, after the E2E sequence)                                                                                                                                                                                     |
| Gates on `c0a3b13` (and identically on `d27a266`) | typecheck + lint + build `--force` **78/78**, exit 0 (106 s); prettier exit 0; tests **52/52**, exit 0, one uninterrupted serial run (852 s)                                                                                                                  |
| Test counts                                       | **6353 vitest + 212 node:test = 6565 passed, 0 failed, 0 skipped** (CR-08 had 6557: +8 = the new test file)                                                                                                                                                   |
| Reports of this follow-up                         | `.tmp/cr08/followup/reports/` (git-ignored, **not committed**): `CR08_CAMERA_INPUT_RACE_INVESTIGATION.md`, `CR08_CAMERA_INPUT_RACE_REGRESSION.md`, this file. Evidence, logs, screenshots, diagnostic scripts: `.tmp/cr08/followup/`, `.tmp/cr08/diag-runs*/` |
| Environment now                                   | native SQLite ABI is **electron**; run `pnpm native:node` before unit tests                                                                                                                                                                                   |

To keep the reports in the repository, copy them to `docs/cr08/` and commit; they were kept in the ignored temporary directory as instructed.

## 2. What this follow-up changes about the CR-08 conclusions

The CR-08 integration report (§5.1), regression report (§3) and handoff (open item 1) recorded **one unexplained failure** of the CR-06c E2E — _"the preview resumes with the identical picture"_ — and qualified `CR08_CR06C_REGRESSION=PASS` because of it. That item is now **explained**:

- **Cause:** wheel input that did not come from the driver — physical pointing-device input (`deltaY` ±100, drifting screen coordinates) reached the visible test window while the session was **verified**, before the picture was snapshotted. A fail-closed gate recovery re-frames the camera by design, so the recovered picture differed.
- **Not** an input-guard gap, **not** an event-ordering/session-state race in the application: exact-camera unit tests, 150 seeded sequences against an independent oracle (0 violations), and a real-app step that detects a deliberately broken guard.
- **Proof:** the foreign wheels were captured directly in a later run (13 events, screen position drifting from (878,744) to (953,730), OS idle counter reset); injecting the recorded pattern reproduces the failure **with the same two SHA-256 values as the original**; the amended driver passes with the same injection.

## 3. Completion flags

```
CR08_CR06C_REGRESSION=PASS             (the qualification of the previous addendum is resolved; see item 1 below for the new, different caveat)
CR08_CR07_REGRESSION=PASS
CR08_CR04_REGRESSION=PASS
CR08_COMBINED_SPATIAL_ROUNDTRIP=PASS
CR08_FULL_MONOREPO_REGRESSION=PASS     (6565 passed, 0 failed, 0 skipped)
CR08_CAMERA_INPUT_RACE=ROOT_CAUSE_EXTERNAL_INPUT__NO_APPLICATION_DEFECT_FOUND
CR08_TECHNICAL_ACCEPTANCE=READY_FOR_REVIEW
CR08_MAINLINE_INTEGRATED=NO
```

Real-Electron results on **`c0a3b13`** (no physical input recorded during the whole 686 s sequence): bundle audit PASS; CR-06c E2E **10 of 10**; CR-07 PASS (20 steps / 150 UI actions); CR-04 PASS (13 / 62); combined PASS ×3 (16 / 88 each); working tree clean. On the previous candidate `d27a266` the CR-06c series were 9 of 10 twice: in each, **one run lost its application window** during recorded physical input (`Target page, context or browser has been closed`); the message matches a normal close, not a renderer crash (validated afterwards), the cause itself was not captured (see §4).

## 4. Remaining uncertainty and caveats (nothing hidden)

1. **Real-app E2E runs are sensitive to desktop interference.** The test windows are visible and take pointer, wheel and keyboard input: in this task physical input accompanied foreign wheels (1 run), closed windows (4 runs: 2 + 1 + 1 over three series) and a hung screenshot (1 run); with nobody at the machine (20 + 15 + 22 + 15 runs) none of that happened. A lost window cannot be classified further: the "closed" message matches a normal close (a renderer crash reads "Target crashed" — validated), the app starts no crash reporter (so a missing crash dump is not evidence), and lifecycle diagnostics were added only afterwards (`c0a3b13`), so no lost window has been captured with them yet. If one recurs, the driver prints the Main-process lifecycle of that run. Run the suites on an idle desktop. A click-through isolation of the test windows (`BrowserWindow.setIgnoreMouseEvents(true)` in the bootstrap) would remove this class; it was **not applied** because it could not be validated without injecting OS-level input into the user's desktop.
2. **The device is inferred, not observed** (every property fits a physical pointing device; driver, Playwright and application were each excluded).
3. **Earlier flake "A"** (toolbar viewport `y` shifted 26.67 px here, 446.67 px in the CR-04 task) was never instrumented: consistent with a document scroll by a physical wheel, not shown. Flake "B" (window size applied late) was shown by evidence and fixed in the previous task.
4. **Design consequence, unchanged:** in the fail-closed gate input is not guarded (nothing is displayed) and the display that follows a recovery re-frames the camera, so a zoom the user made before the gate is lost. Pinned by tests, not changed.
5. **Test-code lessons now recorded:** two captures of an unchanged view can differ by one pixel × one level (4 of 20 held-phase comparisons), so the new step uses a pixel-difference tolerance; the older exact-hash assertions were not changed and did not fail for this reason in any run of this task. The CR-06c E2E runs the renderer **snapshot** built by `cr06c-bundle-audit.mjs`, not `dist/renderer` — renderer mutations must go through the audit.
6. The other real-app drivers (CR-04, CR-07, combined) have the same exposure to desktop interference and were not changed.

## 5. What was verified, in one table

| Directive item                                                                                        | Result                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Read guard, input handlers, controls, E2E instrumentation                                             | done (investigation §3); the instrumentation (event/UI-state log, idle poller, foreign-wheel recorder) is documented there               |
| Classify: guard gap / ordering race / driver synchronization / insufficient evidence                  | external input (root cause of the recorded failure) + driver defects (others); no guard gap, no ordering race found                      |
| Deterministic regression test: wheel while unverified cannot change the camera                        | `previewHost.cameraInput.test.ts` (8 tests, exact camera, mutation-checked) and a real-app step (mutation-checked on a rebuilt renderer) |
| Session recovery, context loss/recovery, manual recreation, normal verified camera control still work | tests 1, 2, 4, 5, 6, 7; CR-06c E2E (10 context-loss cycles, project close/gate, recovery) green                                          |
| Product defect confirmed → minimal fix                                                                | **none confirmed; no production change**                                                                                                 |
| Focused tests + real-Electron CR-06c E2E; repeat with instrumentation                                 | done; 30 + 15 + 15 + 21 + 20 instrumented/amended runs plus the final regression (investigation §4, regression §4–5)                     |
| No weakened assertion, no changed global timeout                                                      | every pre-existing assertion and timeout is unchanged; the new step's tolerance is on a new assertion and is justified by measurement    |
| Full suite and static gates                                                                           | run although only test files changed: all green (§1)                                                                                     |
| Record failed attempts; distinguish application from driver defects                                   | regression report §4 and §6 (including two invalid mutant attempts that are **not** used as evidence)                                    |
| Reports and temporary artifacts inside the ignored worktree directory, never the Desktop root         | `.tmp/cr08/followup/…`; the Desktop root was not touched                                                                                 |
| Stop: no merge, no push, no other worktree, no M14, no new WorldMap feature                           | complied                                                                                                                                 |

---

## Addendum 2 — L2 asset integrity, L3 durable backup, final evidence (branch `feature/cr08-l2-l3-finalization`)

This section is **additive**: nothing above is edited. It concerns a different branch and different commits than the camera-input follow-up above (which tested `c0a3b13`). **Nothing merged, nothing pushed (the branch has no upstream), the original worktree `D:/hairuibo-worktrees/hairuibo-cr08-integration` untouched (`f12731c`, clean), no other worktree modified, M14 not started.**

### A2.1 Identifiers and state

| What                                    | Value                                                                                                                                                                                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base                                    | `f12731c3c14e302ff17ef2d80844ede39042dd4d` (reviewed report HEAD; tested production-code candidate `c0a3b13`)                                                                                                                                                                                        |
| Implementation commit 1 (L2 + L3)       | `e4d4d8e99c94d9c14bce307ffbb2f74786b6790f`                                                                                                                                                                                                                                                           |
| Implementation commit 2 (L3 correction) | **`baf94dbbd1c5c985e18dfd5875cb633cef82c38b`** — the unsaved backup survives sidebar navigation, per project; element-level evidence screenshots. **This is the validated candidate.**                                                                                                               |
| Evidence / report commit                | the child of `baf94db`: `docs/cr08/evidence/` (37 files) and the four reports — **docs only, no source file**                                                                                                                                                                                        |
| Reports                                 | `CR08_L2_GLTF_ASSET_INTEGRITY_REPORT.md`, `CR08_L3_REPLACED_BACKUP_EXPORT_REPORT.md`, `CR08_FINAL_EVIDENCE_MANIFEST.md`, this addendum                                                                                                                                                               |
| Files changed by the implementation     | 30 files, +2865 / −29 (`git diff --stat f12731c baf94db`): world-map-core helper, export/import services, `MapImportPlan.completenessIssues`, the `backup-save` channel (contract, guard, handler, preload), Main backup-file module, store, panel, fake API, tests, one Electron driver + bootstrap |
| Not changed                             | CR-06c sealed engine, CR-07 contract, DB schemas, package format/version, FACS, Director Core, M14                                                                                                                                                                                                   |

### A2.2 What this changes about earlier conclusions

- `CR08_FINAL_INTEGRATION_AUDIT.md` §7 **L2** (multi-file glTF could report `selfContained = true`) and **L3** (`replacedBackup` not saved by the UI) are **resolved** by this branch; the other limitations (L1, L4–L6) are unchanged. The audit itself is a record of `c0a3b13` and is not edited.
- The test baseline moves from 6565 (on `c0a3b13`) to **6638** (on `baf94db`): +73 new cases, 0 failed, 0 skipped.
- **The raw evidence the audit cites for `c0a3b13` no longer exists on disk** (no `.tmp/` in the original worktree) and was not reconstructed. All evidence of this branch is fresh, from `baf94db`, archived with hashes in `docs/cr08/evidence/` (see the manifest).
- A defect of the first commit `e4d4d8e` was found and fixed before acceptance: the unsaved backup was lost when the user clicked another sidebar page (L3 report §6). Nothing validated on `e4d4d8e` is claimed for `baf94db`.

### A2.3 Completion flags

```
CR08_L2_GLTF_ASSET_INTEGRITY=PASS
CR08_L3_UNSAVED_BACKUP_PRESERVATION=PASS     (sidebar navigation, project switch, in-flight save/commit; quitting still loses it — disclosed)
CR08_L3_BACKUP_FILE_EXPORT=PASS
CR08_ELECTRON_EVIDENCE_CAPTURE=PASS          (7 element-level screenshots opened and checked against their steps)
CR08_V1_0_IMPORT_COMPATIBILITY=PASS
CR08_WORLD_MAP_DATA_PRESERVATION=PASS
CR08_FINAL_FULL_MONOREPO_REGRESSION=PASS     (6638 passed = 6426 vitest + 212 node:test, 0 failed, 0 skipped)
CR08_FINAL_ACCEPTANCE=READY_FOR_REVIEW
CR08_MAINLINE_INTEGRATED=NO
M14_STARTED=NO
```

### A2.4 Results on `baf94db`, in one table (details and hashes: `CR08_FINAL_EVIDENCE_MANIFEST.md`)

| Check                                                                            | Result                                                                                                      | Exit |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---- |
| `pnpm turbo typecheck lint build --force --continue`                             | 78 / 78 tasks, 0 cached (128 s)                                                                             | 0    |
| `pnpm exec prettier --check .`                                                   | clean                                                                                                       | 0    |
| Focused WorldMap suites                                                          | core 426, shared-types 58, ipc-contracts 62, database `world-map` 457, desktop `world-map` 821 — all passed | 0    |
| `pnpm native:electron`, CR-06c bundle audit                                      | ok / PASS                                                                                                   | 0    |
| CR-06c E2E `--expect READY` ×3                                                   | 3 / 3 PASS, 29 steps each                                                                                   | 0 ×3 |
| CR-07 E2E                                                                        | PASS, 20 steps, 150 UI actions                                                                              | 0    |
| CR-04 E2E                                                                        | PASS, 13 steps, 62 UI actions                                                                               | 0    |
| Combined E2E ×1                                                                  | PASS, 16 steps, 88 UI actions                                                                               | 0    |
| L2/L3 E2E ×2 (`cr08-l2l3-e2e.mjs`)                                               | 2 / 2 PASS, 19 steps, 80 UI actions each; no console error, page error, CSP violation or network request    | 0 ×2 |
| `pnpm native:node` + `pnpm turbo test --force --continue --concurrency=1` (once) | 52 / 52 tasks, 0 cached, 941 s; **6638 passed, 0 failed, 0 skipped**; working tree clean before and after   | 0    |

Sequence: the full run came **after** the last code change; no failure had to be diagnosed in the final run, so no second full run was needed. During development two focused passes found defects in **new tests** (a snapshot taken before the fixture was prepared; an importer without an asset seam) and one real type error (a required `saveBackup` dependency broke three existing test harnesses → made optional), all fixed before the first commit; one environment slip (native ABI left on Electron before a unit pass) was recognised from `NODE_MODULE_VERSION 130 vs 137` and the pass repeated. No assertion was weakened and no timeout changed.

### A2.5 What was and was not verified through the real UI

| Verified through the real application (Electron, real renderer, real Main, file-backed project databases)                                 | Verified only by unit tests / fault injection                                                                           | Not verified                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| L2: refusal of export with asset files, honest refs-only export, embedded glTF round trip, forged-package classification, v1.0.0 import   | L2: URI classification rules, GLB BIN chunk, unreadable bytes                                                           | A real multi-file glTF **model loading** (no loader exists — out of scope)                                                      |
| L3: unsaved backup, overwrite guard, navigation and project isolation, cancel / failure / success, saved file content, re-import, discard | L3: read-back failure and mismatch, page left while a save or commit is in flight, restore of an unseen save as unsaved | The **operating-system** save dialog and its overwrite prompt (answered by the driver in Main; the options passed are asserted) |
| Regression: CR-06c ×3, CR-07, CR-04, combined                                                                                             | —                                                                                                                       | macOS / Linux, packaged installer                                                                                               |

### A2.6 Remaining limitations (unchanged by this work unless stated)

1. L2 covers glTF/GLB only; OBJ/FBX companions and unreadable glTF are not flagged; companion files are still not tracked (fail-closed).
2. L3 backup is memory-only: quitting or crashing the application, or reloading the renderer, loses an unsaved backup; the panel says so.
3. The backup is refs-only (exact dependency records, no asset bytes).
4. No pre-commit save was built; the window between commit and save is covered only by retention.
5. A save in progress when the page is left reads as unsaved afterwards (a second file is possible).
6. The Electron windows are visible and sensitive to physical input; no idle poller was run this time (all runs passed). One machine, Windows 11.
7. The historical raw evidence of `c0a3b13` is gone; its recorded totals stand only as statements in the earlier documents.

### A2.7 Final worktree state

Branch `feature/cr08-l2-l3-finalization`, HEAD = the evidence/report commit (child of `baf94db`), working tree clean, no upstream, not pushed, no tag. The original worktree is at `f12731c`, clean. Scratch scripts and raw logs remain in the ignored `.tmp/` of this worktree.
