# M14 Electron Acceptance Report (automated part)

> **Re-run after the project-free startup correction:** 9 / 9 scripts PASS on `82db966` (2026-10-21 08:57–09:03), including the new `startup-runtime-smoke.mjs`. The first correction-time suite run had one failure in `prompts-runtime-smoke.mjs` (see the regression report); it passed on immediate reruns and in the final suite.

**Status: AUTOMATED_TEST_PASS. This is not `USER_ACCEPTANCE_PASS`.** The manual acceptance by the owner in the real Windows desktop session has not happened yet and is the next step. `M14_USER_ACCEPTANCE` is **not** declared.

| Item            | Value                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| Branch / commit | `integration/m14` @ `3bdd4eb` (35 commits on `main` `7c661e5`)                                                   |
| Application     | The **built** desktop app (`apps/desktop` build), real Main / Preload / sandboxed Renderer, real SQLite          |
| Driver          | Playwright-core `_electron`, isolated user data under `.tmp/m14/electron-runtime`                                |
| Native ABI      | Switched to Electron for each run and restored to Node afterwards                                                |
| Run             | 2026-10-21 07:57–08:02, all scripts in sequence on one fresh build (`.tmp/m14/logs/electron-acceptance-all.log`) |
| Paid / network  | No paid model request, no vendor call, no live ComfyUI; loopback stubs only                                      |
| Runtime errors  | `pageErrors 0 · consoleErrors 0 · fatalErrors 0` in every script                                                 |

## Results

| Script                         | Result | What it proves in the real app                                                                                                                                                                                                                           |
| ------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `window-chrome-smoke.mjs`      | PASS   | Frameless window, no native menu / title bar / blank strip, shell window buttons drive the real window, maximise glyph follows native state                                                                                                              |
| `shell-runtime-smoke.mjs`      | PASS   | U1/U2/U3 layout, full navigation, state retention, project create / open / switch / read-only, navigation restoration (D-1), 总设置 (API, 作品集 video position D-3, shortcuts), 写作台 (all tabs, IME composition, 专注模式), restart and reopen        |
| `characters-runtime-smoke.mjs` | PASS   | 角色库: Movie / Short Drama independence, 33 基础资料 fields persisted in the engine, validation, assets, expression and action links, copy / sync / delete, read-only                                                                                   |
| `database-runtime-smoke.mjs`   | PASS   | 数据库: ten libraries, generic entry saved, invalid value refused, project use / compare / sync decisions, FACS 2D reference, reload, read-only                                                                                                          |
| `portfolio-runtime-smoke.mjs`  | PASS   | 作品集: platforms, work creation (also a Writing Desk work), 总览 tabs incl. 地图, 幕, production page, video position TOP / BOTTOM, reload, read-only                                                                                                   |
| `prompts-runtime-smoke.mjs`    | PASS   | 提示词: five models with D-2 states, generation blocked with the real reason, draft saved and restored, a real file as 基础图, mode-switch confirmation, platform independence, 设置, read-only (no model called)                                        |
| `workflow-runtime-smoke.mjs`   | PASS   | 工作流: real audited H3 graph imported as a template, refusal of an unusable graph, real source (5 units), D-2 options, check, **cancelled folder choice writes nothing**, **real folder package exported (no ZIP)**, record + reload, read-only         |
| `comfyui-runtime-smoke.mjs`    | PASS   | ComfyUI: no tasks entry in U1, card of the design, overlay bridge surface, ball opens the unified panel, import disabled with reason, exported package listed, **a real task created, failed with the service's own reason and retried**, Esc, read-only |

## Not proven by automation (needs the owner's hands or a live ComfyUI)

These are exactly the items of the mandatory manual acceptance, plus the ones that need a live instance:

- Real window gestures: dragging the bar, Windows 11 snap, double-click on the bar to maximise.
- Chinese typing with the owner's real input method in every text surface (the smoke uses CDP IME events, not the physical IME).
- Look and feel of every page at the owner's monitor scale and in dark mode; the overlay's theme follows the shell only after the first layout report.
- The ComfyUI mirror with a **live** ComfyUI instance, a real import into ComfyUI and a task that actually runs (M12 / M13 live evidence stands for the unchanged parts; the new panel is proven only against the real task service without a ComfyUI connection).
- Real model calls from 提示词 (they need a configured planning API and cost money, so none were made).
- Export folder choice through the real Windows folder dialog (the smoke replaces the two system dialogs and `shell.openPath`).

## Known deviations that the owner should see (full list in `M14_UI_BINDING_MATRIX.md` §7)

D-5 作品集 groups collapse to the project scope · D-6 数据库 creation affordance · D-7 工作流 deviations (no system templates / demo scenes, no pipeline strip, no manifest preview, no model column in records, no file drag-and-drop) · D-8 one overlay task channel · D-9 World Map page text is the sealed English UI · 数据库 import / export disabled · 画幅 / 智能分段 settings disabled · 导出 in 提示词 disabled · 3D map / 3D face unavailable.

## Mandatory user acceptance

The real Windows Electron app will be built and launched in the owner's desktop session for manual testing (window controls, U1/U2/U3 navigation, project create / open, navigation restoration, 角色库 fields, collections, video position, model availability, Writing Desk with Chinese IME, 工作流 / ComfyUI panel, generation tasks, other pages). Findings are recorded in `M14_FINAL_INTEGRATION_REPORT.md`; only confirmed deviations are fixed, the relevant tests are rerun and the app reopened. Nothing is merged, tagged or released before the owner explicitly approves.
