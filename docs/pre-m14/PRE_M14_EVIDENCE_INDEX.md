# PRE-M14 — Evidence Index

All evidence was produced in the isolated audit worktree `D:/hairuibo-worktrees/hairuibo-pre-m14-audit`
(branch `audit/pre-m14-product-alignment`, based on `m13-final` = `ab82902`).

- Temporary evidence is under `.tmp/pre-m14/` (git-ignored, not committed).
- Committed audit outputs are `docs/pre-m14/*` and `scripts/pre-m14/*`.
- Nothing was written to the Windows Desktop root.
- The Desktop ZIP and the Open Design project were only read.

## Scripts (committed, re-runnable)

| Script                                                                   | Purpose                                                                                                                                                                                             | How to run                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `scripts/pre-m14/ipc-inventory.audit.test.ts` + `vitest.audit.config.ts` | Loads the real `registerIpcHandlers()` and the real preload modules under a mocked Electron and records registered channels, exposed preload functions and the channel each one invokes             | `cd apps/desktop && npx vitest run --config ../../scripts/pre-m14/vitest.audit.config.ts`         |
| `scripts/pre-m14/build-inventory.mjs`                                    | Builds `PRE_M14_INTERFACE_INVENTORY.csv` (UTF-8 BOM, CRLF) from the runtime inventory plus static scans (renderer consumers, U1/routes/buttons, migrations, package exports, Director Core API use) | `node scripts/pre-m14/build-inventory.mjs`                                                        |
| `scripts/pre-m14/prepare-runtime.mjs`                                    | Creates isolated userData and one synthetic MOVIE project with M10/M11 content through public services                                                                                              | `cd packages/execution-production && node --import tsx ../../scripts/pre-m14/prepare-runtime.mjs` |
| `scripts/pre-m14/electron-bootstrap.cjs`                                 | Points Electron `userData` to `.tmp/pre-m14/electron-runtime/...` before loading the built main                                                                                                     | used by ui-capture                                                                                |
| `scripts/pre-m14/ui-capture.mjs`                                         | Playwright `_electron` capture of every U1 page, 2 phases × 3 sizes, plus runtime checks                                                                                                            | `node scripts/native/switch-native-abi.cjs electron && node scripts/pre-m14/ui-capture.mjs`       |

## Evidence items

| ID   | Evidence                                                                                                                                                                                                                       | Location                                                                                                                                                                                             | sha256 (16) / size                  | Supports              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | --------------------- |
| E-01 | Tags before the audit (42 refs)                                                                                                                                                                                                | `.tmp/pre-m14/artifacts/tags-before.txt`                                                                                                                                                             | c6f201475965f465 / 3,695 B          | Tag-immutability gate |
| E-02 | Branches before the audit (73), `git rev-list` counts between seal tags                                                                                                                                                        | `.tmp/pre-m14/artifacts/branches-before.txt`                                                                                                                                                         | b398072029dd8f20 / 5,352 B          | A00 timeline          |
| E-03 | Branch merge status (ancestor of `m13-final`, ahead/behind, top paths)                                                                                                                                                         | `.tmp/pre-m14/artifacts/branch-merge-status.tsv`                                                                                                                                                     | 9192aecbfec341f4 / 10,758 B         | A03                   |
| E-04 | Runtime IPC/preload inventory                                                                                                                                                                                                  | `.tmp/pre-m14/artifacts/ipc-runtime-inventory.json`, log `.tmp/pre-m14/logs/ipc-inventory.log`                                                                                                       | d6cd6c594e72c042 / 180,234 B        | A02 counts            |
| E-05 | Install + build logs (`pnpm install`, `pnpm build`: 23/23 tasks successful)                                                                                                                                                    | `.tmp/pre-m14/logs/install.log`, `build.log`                                                                                                                                                         | —                                   | Build state           |
| E-06 | Interface inventory CSV (4,141 rows) + summary                                                                                                                                                                                 | `docs/pre-m14/PRE_M14_INTERFACE_INVENTORY.csv`, `.tmp/pre-m14/artifacts/inventory-summary.json`                                                                                                      | summary 7f3aa3827fe7a304            | A02, A05, A06         |
| E-07 | Open Design project file hashes (63 files)                                                                                                                                                                                     | `.tmp/pre-m14/artifacts/open-design-files.tsv` (source: `C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4`, read-only) | d1f24ca667057a7b / 7,188 B          | A04 references        |
| E-08 | PRD v1.0 text extract (372 lines)                                                                                                                                                                                              | `.tmp/pre-m14/artifacts/prd-v1.0.txt` (from `哈睿波特_AI工作站_UI与功能_PRD_v1.0.docx`, sha256 6885f8bb…)                                                                                            | e11dd8501c93d104 / 18,021 B         | A04/A05 product scope |
| E-09 | Handoff ZIP `C:/Users/MECHREVO/Desktop/给cluade的ui.zip` (sha256 61db3594fd0c38c7…, 54 entries); extracted `DESIGN-HANDOFF.md`, `DESIGN-MANIFEST.json` (+ outline)                                                             | `.tmp/pre-m14/artifacts/zip-*`                                                                                                                                                                       | 076f9b9489e301c6 / 622fce71bf5fc90c | A04                   |
| E-10 | Repository docs: `docs/MASTER.txt` §5/§46, `docs/m10/M10_OPEN_DESIGN_CONTRACT.md`, `docs/m11/M11_OPEN_DESIGN_UI_ACCEPTANCE.md`, `docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md`, `docs/m13/*`                                       | repository                                                                                                                                                                                           | —                                   | Approval provenance   |
| E-11 | Isolated runtime data (userData + project `5eb0c59b-a16e-4992-811a-c3712b6ba27c`, `testOnly: true`)                                                                                                                            | `.tmp/pre-m14/electron-runtime/run-Dtd0zp`, `.tmp/pre-m14/artifacts/runtime-config.json`, log `prepare-runtime.log`                                                                                  | 0d4c368dd3737541                    | E-12 setup            |
| E-12 | UI runtime capture: 72 screenshots, layout metrics, page texts, checks (`createProjectUi=false`, `projectOpenError="… [object Object]"`, `projectOpenedVia="PRELOAD_API (no UI path found)"`); page errors 0, console errors 0 | `.tmp/pre-m14/screens/*.png`, `.tmp/pre-m14/artifacts/ui-capture-evidence.json`, log `ui-capture.log`                                                                                                | 09076c4ca51b44a6 / 55,966 B         | A04, A05              |
| E-13 | Source-code references cited in the reports (file:line)                                                                                                                                                                        | repository at `ab82902`                                                                                                                                                                              | —                                   | A01, A07              |
| E-14 | Full workspace test run `pnpm -r --workspace-concurrency=1 --no-bail run test` (node ABI)                                                                                                                                      | `.tmp/pre-m14/logs/test-all.log`                                                                                                                                                                     | see result below                    | A01/A05 "Tested"      |
| E-15 | ABI switch logs                                                                                                                                                                                                                | `.tmp/pre-m14/logs/abi-*.log`                                                                                                                                                                        | —                                   | Runtime setup         |

## Notes

### Limitations

- `projectOpenedVia = PRELOAD_API`: the capture could not pick the test project in the UI because every registry
  entry is labelled `未命名项目`. The project was opened through the same preload function the picker calls. This
  is recorded as defect D-F2, not hidden.
- The renderer consumer detection is a static scan. It covers direct calls, namespace calls and dynamic key
  dispatch (`api.ns[key]`). A channel is END_TO_END_BOUND only if a renderer file calls its preload function.
  `worldMapApi.ts` is a type declaration and is excluded as a consumer.
- `UI_BUTTON` rows are a static literal-label scan (147 labels). Handlers are not traced per button.
- No ComfyUI endpoint and no paid generation service were contacted. M13 `LIVE_*` flags remain NOT_TESTED.

### Interface counting rules

- IPC channel rows: 488 = 483 `*_CHANNELS` constants + 5 overlay channels. There are also 4 push events.
- Registration: `registerIpcHandlers` records 437 registrations: 436 `ipcMain.handle` plus 1 `ipcMain.on('ipc-message')`.
  `ipc-message` is a listener that is not in ipc-contracts.
- 16 further channels are registered per window by the comfy/execution handlers.
- The remaining 36 are declared with no handler.
- Contract string values: 492 = 488 channels + 4 events.
- END_TO_END_BOUND = 70 + 16 = 86 (equals the 86 consumed preload functions).
- Preload: 456 exposed callables = 452 invoke functions + 4 event subscriptions.

### Test run result (E-14)

`pnpm -r --workspace-concurrency=1 --no-bail run test` exited **0**. Log: `.tmp/pre-m14/logs/test-all.log` (sha256 c1fc9f49031b3ea7…).

| Runner    | Suites          | Files      | Tests                   | Failed |
| --------- | --------------- | ---------- | ----------------------- | ------ |
| Vitest    | 23 package runs | 249 passed | 5,188 passed, 0 skipped | 0      |
| node:test | 5 runs          | —          | 208 passed              | 0      |

Passing tests prove the code meets its own tests. They do not prove approval or UI reachability. For example,
the asset tests pass while asserting the import placeholder.
