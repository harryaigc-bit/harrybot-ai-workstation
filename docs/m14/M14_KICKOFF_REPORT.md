# M14 Kickoff Report — Final UI

M14 is the final UI phase. It adds no World Map engine work and no backend feature. This report starts M14; it does not complete anything. Nothing is pushed or published.

```
CR08_MAINLINE_INTEGRATED=YES
CR08_WORLD_MAP_SEALED=YES
M14_STARTED=YES
M14_COMPLETE=NO
```

## 1. World Map integration and seal (done before M14)

| Item                          | Value                                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sealed commit on `main`       | **`7c661e5`** (`docs(cr08): final seal report`), tags `CR08-FINAL-SEALED` and `cr08-final` (annotated, the existing `<ID>-FINAL-SEALED` / `<id>-final` convention); 44 tags, the earlier 42 unchanged                                |
| How                           | `main` `9aaea62` → `a753d4b` by `git merge --ff-only` (355 commits, no rewrite), then one documentation-only seal commit. Nothing pushed (the repository has no remote)                                                              |
| Checks before touching `main` | candidate `a753d4b` clean; `baf94db..a753d4b` = 41 files, all under `docs/`; `main` an ancestor; full suite not rerun. Evidence reused: `baf94db`, 52/52 tasks, 6638 passed, 0 failed, 0 skipped                                     |
| Present in history            | CR-06c, CR-07, CR-04 B14, CR-08 (incl. L2/L3), the 3D host, **and** the Pre-M14 line to `f991ee2` with CR-01 and CR-02a — so M14 starts on the complete backend                                                                      |
| Worktree of `main`            | `D:/hairuibo-worktrees/hairuibo-main`, clean at `7c661e5`. **No worktree had `main` checked out** (the primary checkout on the Desktop is a detached, clean `b1864dd`), so this one was created for the fast-forward; it stays clean |
| Left untouched                | `hairuibo-cr08-l2-l3` (`a753d4b`), `hairuibo-cr08-integration` (`f12731c`), the Desktop checkout, `hairuibo-w1…w4`                                                                                                                   |

## 2. M14 branch and worktree

`integration/m14` at `D:/hairuibo-worktrees/hairuibo-m14`, created from `main` (`7c661e5`); dependencies installed (frozen lockfile). Convention followed: `integration/mNN` + `hairuibo-mNN` for the integration owner (W4), `feature/m14-wN-<name>` for W1–W3 later. The `hairuibo-w1…w4` worktrees still hold M08-era branches and are not touched; a window gets its feature branch from `integration/m14` when its batch starts. All temporary output goes to the gitignored `.tmp/` of the worktree, never the Desktop (`.joycode/rules/20-desktop-file-restriction.mdc`).

## 3. Authoritative specifications used

Open Design project (read-only): `C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4`.

| Document                                                                                                                            | File date    | SHA-256 (16)                                                                                                                     | Role                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `哈睿波特_AI工作站_UI与功能_PRD_v1.0.docx`                                                                                          | 2026-09-20   | `6885f8bb019440bd`                                                                                                               | page hierarchy, confirmed functions, exclusions, page-by-page method         |
| `…M14_OpenDesign_UI补充修改指令_v1.0.txt`                                                                                           | 2026-09-20   | `fdb478d1f408aac1`                                                                                                               | global layout, 角色库 / 作品集 / 数据库 / 提示词 / 工作流 / ComfyUI / 总设置 |
| `…M14_写作台_UI回退与重构修改指令_v1.0.txt`                                                                                         | 2026-09-21   | `88080f8940347fcc`                                                                                                               | 写作台: U2 = work list, category lock, panels move into U3                   |
| `…M14_写作台_尺寸与专注模式_OpenDesign修改指令_v1.0.txt`                                                                            | 2026-09-21   | `4200e23d89cbfa74`                                                                                                               | fixed U1 / U2 widths, 剧本 layout, 专注模式                                  |
| `…M14_数据库模块_OpenDesign_UI设计指令_v1.0.txt`                                                                                    | 2026-09-21   | `eb3704bec61a85f5`                                                                                                               | ten libraries, Global / Project semantics, three-level categories            |
| `workspace-memory-design.md`                                                                                                        | 2026-10-02   | `0965ba4e1395fa38`                                                                                                               | U3 state retention, business data vs workspace state                         |
| `api-management-design.md`, `prompt-mention-design.md`                                                                              | 10-02, 10-04 | `084316e8…`, `9478971c…`                                                                                                         | 设置 → API 管理; 提示词 mention rules                                        |
| `m12-comfyui-handoff.md`, `docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md`                                                                | 2026-10-11   | `03bdcd10…`                                                                                                                      | full-page ComfyUI mirror (hash-pinned approval)                              |
| Screens `app.css`, `app.js`, `writing`, `characters`, `portfolio`, `database`, `prompts`, `settings`, `workflow`, `comfyui` `.html` | 09-20…10-19  | `90192909…`, `6e213054…`, `96e868e4…`, `0812556d…`, `08309b1f…`, `33ccfb94…`, `7bb7da17…`, `c57d0a2d…`, `812289a2…`, `ae0194c2…` | visual reference and tokens; one route per screen                            |
| `docs/pre-m14/PRE_M14_OPEN_DESIGN_HANDOFF.md` (+ atlas, gap register)                                                               | main         | in repo                                                                                                                          | which Preload method and backend operation each page binds                   |
| `docs/m09`–`m13` contracts, `docs/cr08/*`                                                                                           | sealed       | in repo                                                                                                                          | sealed behaviour M14 must preserve                                           |

Precedence (`.joycode/rules/10-milestone-boundary.mdc`): newest explicit instruction first; the 09-21 instructions override the 09-20 PRD and supplement where they differ. Repository rules: `.joycode/rules/*`, `DEVELOPMENT_RULES.md`.

## 4. Conflicts found in the specifications, and the resolution applied

| Conflict                                                                                                                                           | Resolution (needs your confirmation, not a new feature)                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| PRD: U1 ≈ 90 px, U2 ≈ 280 px, U3 ≈ 80 %; later instructions: U1 ≈ 68 px (64–72), U2 ≈ 210–220 px, U3 flex, no proportional scaling                 | the later rule: **U1 68 px, U2 216 px, U3 flex**                                              |
| Supplement §五: four formal databases (表情, 动作, 对话, 场景); database instruction (09-21): ten libraries; PRD §10 excludes extra database pages | ten libraries, as already built (G-07) and as the later instruction says                      |
| Supplement §二: writing U2 changes per page; rollback instruction: U2 is always the work list                                                      | the rollback instruction                                                                      |
| PRD / supplement: ComfyUI address saved in 总设置; sealed M12: endpoint is session-only (DEC-04)                                                   | 总设置 ComfyUI stays read-only / session-only until DEC-04 is answered                        |
| `workflow.html` (10-19) and `workstation.html` (10-19) changed **today**, after the audit that hashed them                                         | the hashes above are pinned at kickoff; the workflow page is implemented from the pinned file |

## 5. What M14 starts from

Backend: the Pre-M14 interfaces are on `main` (atlas and handoff in `docs/pre-m14/`; `main` adds the CR-01 byte-read channel, CR-02a and the World Map additions). Renderer on `main` is a minimal single-level shell (`App.tsx`, 187 lines, 11 flat buttons, no U1 / U2 / U3 frame): existing pages are 作品集 (`portfolio/`), 提示词工作区, 工作流, ComfyUI, 生成任务, world map (+ read-only 3D preview), and the old M08 database lists. **No renderer exists yet** for 写作台, 角色库, the new 数据库 module, 总设置, or project create / open.

## 6. Task breakdown and ownership (W1–W4)

W4 is the integration owner and the only merger of shared files (`App.tsx` shell, global CSS tokens, `preload/index.ts`, `vite-env.d.ts`, `ipc-contracts` index / channels, handlers, lockfile). W1–W3 own their module folders; if a window needs a shared file it stops and reports the dependency.

| Window | Owns (new folders under `apps/desktop/src/renderer/`)                                                         | Pages and approved content                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W4** | `shell/`, `settings/`, existing `workflow/`, `comfyui/`, `execution/` (restyle only), regression and evidence | U1 / U2 / U3 frame, theme, state retention, ComfyUI full-page route, 工作流 (模板 → 平台 → 填充 → 检查 → 预览 → 导出), 总设置 (API, 视频模型, ComfyUI, 存储, 外观, 快捷键, 视频区域位置, Token 默认), regression gates                         |
| **W1** | `writing-desk/`                                                                                               | 写作台: U2 work list + 新建作品; U3 header with locked 作品类别; eight tabs 故事｜大纲｜剧本｜人物｜世界观｜资料｜时间线｜分析 with their in-tab navigation; 专注模式; device workspace state (DEC-03 channels)                                |
| **W2** | `characters/`, existing `portfolio/` (restyle and U2)                                                         | 角色库: three-level U2, U3 tabs 基础资料｜角色资产｜表情联动｜动作联动｜角色时间线. 作品集: three-level U2; 总览 tabs 作品简介｜大纲(read-only mirror)｜角色关系图｜地图 (existing World Map + read-only 3D preview); vertical production page |
| **W3** | `database/`, existing `prompt-workspace/`                                                                     | 数据库: ten libraries, Global / Project switch, three-level categories, Asset references. 提示词: fixed control bar (视频模型 → 专业程度 → 设置 → 调用 API → 生成提示词 → ?), upper / lower balance                                            |

Not assigned (no approved design): project create / open, see blocker B1.

## 7. First implementation batch — Batch 1 (W4 only, foundation for all windows)

**Scope:** the application frame and nothing else. No page content is redesigned.

**Acceptance criteria**

1. U1 is a fixed 68 px column at the far left; order 提示词｜写作台｜角色库｜作品集｜数据库｜工作流｜ComfyUI, 总设置 pinned at the bottom; buttons stacked vertically; no top navigation.
2. U2 is a fixed 216 px column; U3 takes the rest. At window widths 1024, 1366, 1920 and 2560 px, U1 and U2 keep their pixel widths (measured in the real Electron window).
3. Every module is mounted once and only hidden when another is chosen (workspace-memory design §2): switching U1 and returning keeps scroll position, input and selection; no module reloads.
4. ComfyUI route: U1 stays, **U2 is hidden**, U3 is the mirror area and reports its rectangle exactly as `ComfyUiPage` does today; the M12 / M13 renderer tests and the M13 runtime driver still pass.
5. Light and dark theme from the tokens of `app.css` (`90192909…`); every visible string is Simplified Chinese; a custom context-menu host exists (no browser default menu).
6. Existing pages keep working and keep their tests: 作品集 and 提示词 mount in their U1 slots; 数据库 hosts the old minimal lists until W3 replaces them; 生成任务 and 世界地图 stay reachable by their existing in-app links (neither is a U1 entry in the approved design); nothing is deleted.
7. A slot contract for W1–W3: each module supplies a U2 and a U3 component (U2 optional); the shell passes only the open project and read-only flag.
8. No change to preload, IPC, database, sealed packages or the World Map engine.

**Gates (once, at the end of the batch):** focused renderer tests for the shell → `typecheck lint build` → one real-Electron smoke with screenshots at the four widths and both themes (saved under the worktree `.tmp/`) → Prettier. The consolidated forced regression (`npx turbo run build typecheck lint test --force --concurrency=1`) runs once at the batch boundary; unchanged evidence from `baf94db` is reused for the World Map. Note: the desktop suite is load-sensitive (the 5 s default timeout failed tests on the unchanged `f991ee2` on 2026-10-18, a different one on each run); the reviewed fix is commit `4cd6e3e` on `integration/pre-m14-candidate` (a 30 s limit, no assertion changed) and should be cherry-picked into `integration/m14` first.

**Then (parallel, after Batch 1 is merged):** one page per window, each ending in your visual confirmation before the next page (PRD §11): W1 作品 list + header + eight-tab frame with empty states; W2 角色库 three-level U2; W3 数据库 U2 and 专业库首页; W4 总设置 shell.

## 8. Genuine blockers and gaps (specific)

| ID  | Gap                                                                                                                                                                                                                                                    | Effect                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | **No approved design for creating, opening or switching a project** (not in the PRD, the instructions or any screen). The app has no UI path to it today. This is Pre-M14 DEC-10                                                                       | Batch 1 is unaffected. Any acceptance on real data from Batch 2 needs either a design or your decision to allow a minimal entry made only of already-approved patterns |
| B2  | 生成任务 placement: the unified floating-panel prototype (`m12-m13-unified-panel-handoff.md`, 2026-10-18) awaits your approval of five design decisions                                                                                                | Batch 1 keeps the existing page reachable; removing or moving it waits for approval (DEC-09)                                                                           |
| B3  | ComfyUI address persistence in 总设置 conflicts with sealed M12 (DEC-04)                                                                                                                                                                               | the 总设置 ComfyUI section stays read-only / session-only                                                                                                              |
| B4  | Per-page visual approval is unverified for 写作台, 角色库, 提示词, 数据库, 工作流, 总设置 (audit `PRE_M14_UI_OPEN_DESIGN_DIFF.md`); PRD §12 lists unfrozen toolbars (写作台 人物 / 世界观 / 资料 / 时间线 / 分析, 角色库 timeline, 作品集 shot assets) | each page is built from its pinned file and stops at your confirmation; undecided controls are not designed                                                            |
| B5  | Open decisions that do not gate Batch 1: DEC-02, 05, 06, 07, 08, project / 作品 deletion, AI writing                                                                                                                                                   | the affected controls stay disabled or absent (`PRE_M14_FINAL_RESIDUAL_BLOCKER_REPORT.md`, integration report §8)                                                      |

No technical blocker for Batch 1.

## 9. Housekeeping noted, not acted on

- The Desktop checkout is a detached `b1864dd` (an ancestor of `main`); it was not updated.
- `integration/pre-m14-candidate` (4 commits: migration ledger, whole-registry security matrix, desktop timeout, runtime runners, integration report) is not in `main`; cherry-pick on your approval.
- The Open Design project is being edited (files dated 2026-10-19); re-hash before each page.
