# M14 Final Integration Report

**Status: AUTOMATED_TEST_PASS. Awaiting the owner's manual acceptance.**
`M14_USER_ACCEPTANCE` is not declared. Nothing is merged into `main`, no M14 tag exists, M14 is **not** declared complete.

| Item            | Value                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Branch / commit | `integration/m14` @ `3bdd4eb` (docs may follow), 35 commits on `main` `7c661e5`, clean tree                                      |
| Design baseline | `4ui.zip` (SHA-256 `9bbb15e3…15aa8b`), `workstation.html` (SHA-256 `7146d6c8…2144c`)                                             |
| Evidence        | `M14_ELECTRON_ACCEPTANCE_REPORT.md` (8 / 8 Electron scripts PASS), `M14_FULL_REGRESSION_REPORT.md` (104 / 104, 0 cached, exit 0) |
| Ledger          | `M14_IMPLEMENTATION_REPORT.md` (per batch), `M14_UI_BINDING_MATRIX.md` (per operation + decisions)                               |

## UX correction: project-free startup (D-10, owner decision)

The application now behaves like a direct-entry desktop app. Launch → the last used workspace is restored → the last module (提示词 on a first launch) → work immediately; no 新建项目 / 打开项目 / 切换项目 step is needed. Details and evidence: `M14_IMPLEMENTATION_REPORT.md` (UX-correction batch), matrix decision D-10, `startup-runtime-smoke.mjs`.

- **Changed**: `apps/desktop/src/main/default-workspace.ts` (+ native test), `main/index.ts`, `renderer/shell/{startup-restore,ProjectProvider,ProjectControl,ProjectMenu,ModuleHost,shell-preferences}`, tests, smokes, docs; `ProjectCreateDialog` removed. Commit `82db966`.
- **Restoration strategy**: the registry's most recent project is the only candidate and is reopened through `openProjectById` in the read-only mode it was last open in; modules restore their own persisted context. A failed restore shows the real reason and never substitutes, replaces or deletes anything.
- **First launch**: one default workspace 「我的工作区」, created by Main through the Project service in `<userData>/workspaces` only when no project is registered; no new IPC channel.
- **Legacy projects**: nothing deleted or hidden; with more than one registered project the title bar keeps a small menu with 「切换项目…」 and the other projects, with one project it is only a label.
- **Known limitations / unresolved cases**: (1) the legacy switch menu remains (owner decision wanted before it could be removed); (2) if the _newest_ project is broken the app does not start on an older one automatically (that could hide the broken one); the author picks another from the title bar; (3) the read-only mode memory is device-local (browser storage of the app profile); (4) one `prompts` smoke flake is recorded in the regression report.

## What is built

The frozen UI is implemented in the production React / Electron app, bound only to existing typed IPC / Preload services; nothing is simulated as real.

| Phase | Scope                                                                                                      | State                                       |
| ----- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| A     | UI binding matrix                                                                                          | Done, living (`M14_UI_BINDING_MATRIX.md`)   |
| B     | Shell U1 / U2 / U3, title bar project control, frameless window with in-shell controls (W-1)               | Done, Electron-verified                     |
| C     | 写作台 (all eight tabs, 专注模式, IME)                                                                     | Done, Electron-verified                     |
| D     | 角色库 (C-1 Option B, C-2, C-3), 作品集 (D-3), 数据库 (ten libraries), 提示词 (D-2)                        | Done, Electron-verified                     |
| E     | 工作流 (directory package, never a silent ZIP, no fabricated success)                                      | Done, Electron-verified with a real package |
| F     | ComfyUI unified floating panel + M13 tasks (no separate tasks page, one task engine, session-only address) | Done; live-ComfyUI part not exercised       |
| G     | World Map (sealed CR08 reused, CSS frame only) and FACS reference (no FACS merge)                          | Done                                        |
| H     | 总设置 (API, appearance, token, 作品集 layout, shortcuts; no subscriptions / billing / cloud GPU)          | Done, Electron-verified                     |

Rules kept: no change to sealed domains, no paid model request, no ComfyUI credential persisted, M12 session-only behaviour kept, artifacts only under `.tmp/`, no reset / rebase / force-push, no worktree deleted, unrelated Electron processes untouched.

## Decisions and deviations waiting for the owner

Owner-decided (applied, provisional where marked): **D-1** navigation restoration (provisional), **D-2** model availability, **D-3** video position (provisional), **C-1** 角色库 fields, **C-2** collections. Raised by implementation, applied for now, may be revised: **C-3** 动作联动 storage, **D-4/W-1** frameless window, **D-5** 作品集 groups, **D-6** 数据库 creation affordance, **D-7** 工作流 deviations, **D-8** overlay task channel, **D-9** World Map text is English. Details: `M14_UI_BINDING_MATRIX.md` §7.

Known limits (visible and disabled with a Chinese reason, never shown as working): 数据库 import / export, 画幅 / 智能分段, 提示词 导出 and 八维 (empty state), 3D map and 3D face, collection names unique per project across platforms (sealed key).

## Manual acceptance (mandatory)

The real Windows Electron app is built and launched in the owner's desktop session; it is left open. The owner tests: window controls, U1 / U2 / U3 navigation, project create / open, navigation restoration, 角色库 fields, collections, video position, model availability, Writing Desk with Chinese IME, 工作流 and the ComfyUI panel, generation tasks, other pages. No HTML prototype and no automated screenshot substitutes for it.

### Findings log

| #   | Date | Finding reported by the owner | Confirmed deviation? | Fix / test / reopen |
| --- | ---- | ----------------------------- | -------------------- | ------------------- |
| —   | —    | (none recorded yet)           | —                    | —                   |

## Boundary

`AUTOMATED_TEST_PASS` ≠ `USER_ACCEPTANCE_PASS`. Until the owner explicitly approves: no merge to `main`, no M14 seal tags, no release, no declaration that M14 is complete.
