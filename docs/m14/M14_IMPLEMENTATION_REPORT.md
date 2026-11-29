# M14 Implementation Report (living stage ledger)

**Status: M14 is IN PROGRESS. Nothing is sealed, merged to `main`, or tagged.**

```
M14_STARTED=YES
M14_COMPLETE=NO
MAIN_MERGED=NO
M14_FINAL_TAG=NONE
```

## 1. Baseline

| Item                                          | Value                                                                                                                                                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design                                        | `4ui.zip` SHA-256 `9bbb15e3ed5b51e02ee33e20ae6630b2c2244436ca7917c8eea945f0c615aa8b` (verified)                                                                                                                               |
| `workstation.html`                            | 835,279 bytes, SHA-256 `7146d6c8ac459ed10bcc36bfc3ba10bb8d373e1b74e4646958c3106e3a02144c` (verified)                                                                                                                          |
| `main`                                        | `7c661e5` (`CR08-FINAL-SEALED`, `cr08-final`) — untouched                                                                                                                                                                     |
| `integration/m14`                             | started at `e875202` (1 ahead of `main`, 0 behind, clean worktree)                                                                                                                                                            |
| Historical seals                              | `M09`…`M13-FINAL-SEALED`, `CR08-FINAL-SEALED`, `cr08-final`, `m13-final` present, untouched                                                                                                                                   |
| Worktrees W1–W4 etc.                          | untouched                                                                                                                                                                                                                     |
| Imported from `integration/pre-m14-candidate` | `4cd6e3e` only (desktop vitest timeout 30 s, no assertion changed) → `a5b4e96`. The other three commits (`dce8a85` migration ledger / security matrix tests, `d9bccfe` runtime runners, `f47806d` report) were **not** taken. |

## 2. Rules followed

- No change to preload, IPC contracts, database, sealed packages, Director Core, or the World Map domain. Renderer-only so far (plus runtime scripts under `scripts/m14/`).
- Every temporary artefact is under the gitignored `.tmp/` of the worktree; nothing is written to the Windows Desktop.
- Native ABI is switched to Electron for runtime smokes only and always restored to Node afterwards.
- No paid model request, no live vendor call, no external network call. The connection test in the runtime smoke targets a loopback stub server started by the runner.

## 3. Stage ledger

### Batch 1 — Application shell · commit `6d3b93d` (+ runtime smoke `e21a24c`)

- **Scope**: 36 px title bar; one 56 px U1 (提示词 写作台 角色库 作品集 数据库 工作流 ComfyUI, 总设置 pinned); 200 px U2 per module; flexible U3; ComfyUI and 总设置 without U2; light / dark design tokens verbatim from the frozen design; module host that mounts once and hides; ComfyUI mounted only while visible; project-session-keyed host; slot contract (`project`, `readOnly`, `active`, `subRoute`, `navigate`); toast and custom context-menu host; hash routing; last module remembered.
- **Files**: `apps/desktop/src/renderer/shell/*`, `styles/design-system.css`, `App.tsx`, `App.css` (old shell rules removed), page CSS (old container overrides removed), `prompt-navigation.test.tsx`, `vite-env.d.ts`.
- **Reused**: all existing pages unchanged through interim adapters (`legacy-modules.tsx`): 提示词, 作品集 (+ World Map at `#portfolio/map`), 工作流, ComfyUI (`ComfyUiPage`, native WebContentsView untouched), 生成任务 (`#comfyui/tasks`), the M08 database lists (U2 sections).
- **New adapters**: none (renderer only).
- **Tests**: 12 shell component tests; desktop suite 126 files / 1,390 tests passed.
- **Runtime (real Electron)**: U1 56 / U2 200 / title bar 36 / U3 flexible at 1024, 1366, 1920 and 2560; ComfyUI page fills U3 exactly; navigation of all eight entries; state retained across switches; zero page / console / fatal errors; light and dark screenshots.
- **Limitations**: 写作台 and 角色库 show an honest "正式界面正在接入" placeholder; generation tasks reachable only by `#comfyui/tasks` until the unified panel (batch 10).

### Batch 2 — Title-bar project control · commit `a90617d`

- **Scope**: new / open / switch / recent projects bound to `createProjectWithDialog`, `listProjects`, `openProjectById`, `getCurrentProjectContext`; read-only open; unavailable-project states; every change gives all modules a fresh project session.
- **Defect found only in Electron and fixed**: the title bar's `backdrop-filter` is the containing block of `position: fixed` descendants, so the menu and dialogs were trapped in the 36 px bar. Menu and dialogs are now portalled to `<body>` (regression assertion added).
- **Tests**: 9 component tests; desktop suite 127 files / 1,399 tests passed.
- **Runtime (real Electron)**: menu; open read-only; switch; create — cancelled folder dialog, folder inside an existing project refused ("不能在已有项目的文件夹内创建新项目，请选择其他位置", project unchanged), success (only the OS folder dialog is stubbed in Main); re-open after an application restart. The app does not auto-restore the last project on start.

### Batch 3 — 总设置 · commit (see git log: `feat(renderer): 总设置`)

- **Scope**: 15 sections; real API management (Prompt API: address / key / model / test / save; Video API: add / manage / default / enable / delete with confirmation); theme cards; default Token strategy; real 视频模型 list; ComfyUI read-only section (no address / token input); 作品集 视频区域位置; script-shortcut editor on a shared store the Writing Desk will reuse; honest 待确认 / 暂未开放 placeholders; real software version.
- **Files**: `renderer/settings/*`, `renderer/api-settings/*` (provider state, dialogs, manager, test fake), `renderer/shared/script-shortcuts.ts`, `renderer/testing/dom-helpers.ts`, `vite-env.d.ts`, `shell/Dialog.tsx` (portalled), `shell/modules.tsx`.
- **Reused services**: `AiProviderSettingsService` through `getPromptApiConfig`, `savePromptApiConfig`, `listAiProviders`, `saveAiVideoProvider`, `saveAiModel`, `setAiDefaultModel`, `setAiProviderEnabled`, `setAiDefaultVideoProvider`, `deleteAiProvider({confirm})`, `setAiCredential`, `testAiProvider`; `PortfolioVideoPreferenceService` through `portfolio.PREFERENCE_GET/SET`.
- **Not built** (matrix SET-008…SET-012): official provider presets, Timeout / retries, simulated results, model-list fetch, LAN addresses for local models.
- **Defects found only in the runtime test and fixed**: (1) 保存并测试 followed by 保存 created the same Video provider twice (regression test added); (2) the runner's loopback stub kept the process alive after an assertion failure (runner now always closes it and exits).
- **Findings about the real backend**: the connection tester only probes OpenAI-compatible protocol types, so Video providers answer "该类型暂不支持自动连接测试" (shown honestly); the Prompt API test passed against a loopback server (`已连接`); LOCAL providers must use localhost / 127.0.0.1 / ::1.
- **Tests**: shortcut store 7; settings page 23 (sections, theme, token, portfolio preference, shortcuts incl. IME / reserved / duplicates, Prompt API save / test / local / refusal / secure-storage warning, Video add / local rule / enable / default / delete-confirm / duplicate guard, retry on read failure).
- **Runtime (real Electron)**: Prompt API saved and tested against a loopback server → 已连接; local and custom Video providers; key never rendered nor returned (`credential.configured` only); 作品集 preference through the real session scope and reload; shortcut capture with real key events and reload; all of it persisted across an application restart; 0 page / console / fatal errors.

### Batch 5a — 写作台: work list, header, tab frame, 故事 · commit (see git log)

- **Scope**: U2 新建作品 + work list; 作品 header with the one-time 作品类别 lock; the eight tabs with a real save indicator; the 故事 tab (基本信息, 故事内核, 体量与受众) with autosave; per-work tab memory on this device. The other seven tabs say "正式界面正在接入" and show no sample content.
- **Shell change**: modules may supply a `Provider` wrapping U2 and U3 so both share state (`ModuleProviderProps`); `shell/DialogKit.tsx` (text prompt, confirmation) added.
- **Reused services**: `listWorks`, `createWork`, `renameWork`, `setWorkCategory`, `getStory`, `updateStory`, `getStoryProfile`, `setStoryProfile`, `getWritingWorkspaceState`, `setWritingWorkspaceState`. Preload declarations for the whole Writing Desk method family are generated from the interface atlas (`hairuibo-writing-api.d.ts`).
- **Defect found only in the runtime test and handled**: the sealed `getStory` handler answers `{ story }` while its declared type is `Story` (matrix F-1); the renderer accepts both, the sealed channel is untouched.
- **Tests**: 20 (work list, category lock + refusal, tab memory, story load, autosave by column, blur save, profile integers, invalid numbers never written, rename and Escape / IME rules, save indicator outcomes, flush on tab / work switch, read-only) plus 3 for the response adapter.
- **Runtime (real Electron)**: create a work; lock 短剧 and verify the bound 角色库合集; edit and persist every story and profile field; invalid number refused; rename keeps the collection name in step; reload restores data and tab; read-only project blocks every write while still remembering the tab; all of it after an application restart.

### Batch 5b — 写作台 大纲 · commit (see git log)

- **Scope**: the card-based outline: 幕/集 → 场 board, in-tab navigation tree, scene cards that open in place (title, place, time, cast, purpose, summary, Beats), add 幕/集 and 场 (position, number, default Sequence), rename, move, drag reorder inside a Sequence, remove with the approved confirmations, legacy 「幕」 → 按“集”理解 (explicit, title untouched), per-scene script status from the screenplay navigator.
- **Shell additions**: `FormDialog` (select / textarea / check / note) in `shell/DialogKit.tsx`.
- **Reused services**: `listActs` / `createAct` / `updateAct` / `deleteAct`, `listSequences` / `createSequence`, `listScenes` / `createScene` / `updateScene` / `deleteScene`, `listBeats` / `createBeat` / `updateBeat` / `deleteBeat`, `listBeatTitles` / `setBeatTitle`, `getScenePurpose` / `setScenePurpose`, `listSceneCharacterRefs` / `addCharacterToScene` / `removeCharacterFromScene`, `listCharactersByProject`, `getScriptNavigatorItems`.
- **Defects found only in the runtime test** (matrix F-2): the sealed M08 story / character handlers answer in shapes that differ from their declared types (wrapped entities, `{ records, total }` lists). The renderer reads both through `legacy-story-shapes.ts`; the sealed channels are untouched.
- **Tests**: 24 outline tests (board and status, wording per category, category gate, add 幕 with duplicate refusal, add 场 at the end / after another / first Sequence, validation, rename, remove with the explicit check, move and drag within a Sequence, cross-Sequence refusal, legacy 幕, autosave of fields, empty-title restore, purpose, cast, Beats, remove scene, navigation, collapse, read-only) + 4 adapter tests; whole Writing Desk 44.
- **Runtime (real Electron)**: create a 集, add scenes (a default Sequence is created once and reused), edit summary / purpose / Beat / cast through the real services, move a scene, reload and see it restored, remove a scene and the 集.
- **Not yet**: 开始撰写本场 / 跳转剧本 and the script-side verification of "script text stays when a scene is removed" arrive with the 剧本 batch.

### Batch 5d-1 — 写作台 世界观 and 分析 · commit (see git log)

- **Scope**: 世界观 (世界规则 and 阵营 / 组织: add, edit with autosave, delete with confirmation, member characters as references to 角色库, open pane remembered per work on this device) and 分析 (the ten approved figures from the computed overview).
- **Decision W-1**: the design typed faction members as free text; the service stores them as links to 角色库 characters (and the relation graph reads them), so members are picked from the library. Nothing is stored as text that would drift from the library.
- **Reused services**: `listWritingWorld`, `createWritingWorldEntry`, `updateWritingWorldEntry`, `deleteWritingWorldEntry`, `addWritingWorldLink`, `removeWritingWorldLink`, `getWritingOverview`, `listCharactersByProject`, `setWritingWorkspaceState`.
- **Shell / desk additions**: `tabs/TabNav`, `RowText`, `CharacterChips`, `CharacterPickerDialog`, `use-loaded`, `use-world`; the test fake got a world / overview module (`testing/fake-writing-extras.ts`), a shared desk harness (`testing/desk-harness.ts`) and patch-exact workspace merging.
- **Tests**: 11 world + 4 analysis tests; whole Writing Desk 59.
- **Runtime (real Electron)**: rule and faction created through the UI and read back from the engine (`USER` origin), autosave of content / 性质, member link, emptied name restored, 分析 shows the real counts, the open pane survives a renderer reload, delete after confirmation.
- **Not in the approved UI** (matrix WLD-008): background settings, location links, a faction description.

### Batch 5d-2 — 写作台 人物 and 时间线 · commit (see git log)

- **Scope**: 人物 (people of the work from the 角色库, story-side 故事定位 / 目标, derived 关联场次 that open the scene in the 大纲) and 时间线 (故事事件 with axis and scene links; 角色状态变化 lanes with editable state nodes).
- **Decisions**: C-3 people are picked from the library (name and 身份标签 are shown read-only, the library owns them); W-2 an event's 关联场 is a set of real scene links, not typed text. Deletes ask first because the engine deletes for good.
- **Reused services**: `listStoryCast`, `addStoryCastMember`, `updateStoryCastMember`, `removeStoryCastMember`, `listWritingEvents`, `createWritingEvent`, `updateWritingEvent`, `deleteWritingEvent`, `addWritingEventLink`, `removeWritingEventLink`, `listWritingArcPoints`, `createWritingArcPoint`, `updateWritingArcPoint`, `deleteWritingArcPoint`, `getWritingOverview`.
- **Desk additions**: `workspace-patch.ts` (the screen follows a workspace patch at once), the 大纲 restores / saves the selected node, `LinkChips` (generic).
- **Tests**: 9 people + 14 timeline + 4 patch tests; whole Writing Desk 86.
- **Runtime (real Electron)**: person added and edited, 关联场次 from a real scene reference opens the scene in the 大纲, event with time label and scene link (`narrativeOrder` 1, origin `USER`), axis drawn, lane with two ordered state nodes, 分析 shows 人物 / 故事事件 / 场 from the engine.
- **Not in the approved UI** (matrix TLN-010): event description / consequences, Beat or character links, reordering, node links to relations or library states.

### Batch 5d-3 — 写作台 资料 · commit (see git log)

- **Scope**: the research files of a work: grid with kind filters, add through the main-process file dialog, duplicate decision, file information, remove the reference.
- **Model**: a file is a project Asset attached to a RESEARCH note of the work; the Renderer never sends or sees a path (`importAsset` opens the native dialog in Main). Removing a card never deletes the Asset.
- **New typed Preload declaration**: `importAsset` (already existed in Preload; declared in `vite-env.d.ts`).
- **Tests**: 13 tests; whole Writing Desk 99.
- **Runtime (real Electron, only the OS dialog replaced inside Main)**: a PNG imported (asset count +1, note with one attachment, MIME `image/png`), the same file again → duplicate dialog → use existing (asset count unchanged, second card), remove one reference (note gone, file still in the project).
- **Open**: 在剧本中引用 arrives with the 剧本 editor (matrix AST-007).
- **5d complete**: 人物, 世界观, 资料, 时间线 and 分析 are connected; 剧本 (5c) and 专注模式 / scroll memory (5e) remain in the 写作台.

### Batch 5c — 写作台 剧本 · commit (see git log)

- **Scope**: the continuous screenplay editor with the scene navigator, toolbar, find / replace, versions, comments and the outline-driven helpers (开始撰写本场 …).
- **Architecture** (`writing-desk/script/`): the screenplay is a list of blocks (`sheet-model`); pure operations (`sheet-ops`: Enter, merge, paste, retype, move …); a planner/writer that turns the difference to what the engine confirmed into the engine's own block commands (`sheet-sync`); undo history (`sheet-history`); outline-driven helper blocks (`sheet-layout`); a DOM controller that keeps sheet and model in step and never lets the browser restructure the sheet (`sheet-controller`, `sheet-dom`, `sheet-keys`). The editor is `contenteditable="plaintext-only"`.
- **Safety rules built in**: nothing is restructured or written while an input method is composing; the Enter that confirms a candidate is never a new line; an empty block list is never written (it would mean "delete everything"); a heading of a deleted scene is written without the dead binding; the last write on leaving the tab uses a list that outlives the editor; failures show on the save indicator and as a toast and the text stays pending.
- **Decision S-1** (Enter map) and the deviations in matrix §4g (no 查看 / 比较 of versions: the contract exposes no version content; no selection pop-up; no AI entries; no import / export or `@` references).
- **Tests**: 104 script tests (model, ops, sync planner and writer incl. failures and races, layout, history, controller incl. IME, paste, cut, undo, confirmations; ScriptTab with the stateful fake). Whole renderer: 964 tests.
- **Runtime (real Electron, real keyboard)**: a never-edited script creates nothing; starting a scene creates the document with the first edit; typing, Enter, Alt+3, Tab, an IME composition with a key-code-229 Enter (no extra block, one text), Backspace merge, Ctrl+Z / Ctrl+Y; the engine holds the right blocks, types, texts, scene bindings, attrs and contiguous indexes; the outline shows the scene 已撰写; reload restores the script; version save / restore. The earlier outline / 人物 / 时间线 / 资料 steps still pass.
- **Not provable by synthetic input**: a real Chinese IME on a real Windows keyboard (the smoke uses Chromium's IME composition API and the key code Windows sends); to be repeated by hand in the final acceptance.

### Batch 5e — 写作台 专注模式 and scroll memory · commit (see git log)

- **Scope**: the 专注模式 button (hides U1 and U2 without re-rendering anything) and per-tab scroll memory, both stored as device-local workspace state of the work.
- **Runtime (real Electron)**: U1 56 / U2 200 → both 0 and U3 = viewport width, survives a reload, leaves cleanly.
- **Tests**: 5 (focus on / off / reopen / leave, scroll save, tiny movements ignored, scroll restore); whole Writing Desk 208.
- **5 (写作台) is complete**: work list and header, 故事, 大纲, 剧本, 人物, 世界观, 资料, 时间线, 分析, 专注模式.
- **Process note**: the smoke's data preparation needs the Node ABI and must run before the Electron ABI is switched on; a prepare that fails silently leaves the old data behind (provider counts then grow run after run).

### Owner decisions D-1 and D-3 · commit (see git log)

- **D-1 navigation restoration** (provisional, subject to manual acceptance): internal per-project state, no UI. An open project restores the module it was last left on; a project without saved state opens 提示词; two projects never share it; switching restores the target project's module; a route in the address (deep link) still wins on start; with no project the last module used is kept separately. Tests: 6 shell tests (first open, per-project, switching back, start-up restore, unknown saved module, read-only) + Electron (the project reopens on `settings` after a restart).
- **D-3 video position** (provisional): the existing registry setting (default BOTTOM) is now reachable without a project through two typed application channels (`hairuibo:app-preferences:video-position-get / -set`, preload global `hairuiboPreferences`, main-window sender only, value validated). 总设置 → 作品集 uses it: editable with no project open and in a read-only project (no project data is written), shared by all projects, same value the project-scoped Portfolio service reads. The sealed preload test now expects three namespaces. Tests: 4 main (default, store, refusal, restart of the registry), 5 settings; Electron: no project → TOP → BOTTOM, same value through the Portfolio service, reload and application restart.
- **D-2** is applied where the models appear (提示词 / 工作流 batches); **C-1 / C-2** in the 角色库 batch.

### Batch 4 — 角色库 (owner decisions C-1 Option B and C-2) · commits (see git log)

- **Scope**: the whole 角色库 of the frozen design on the existing Character Engine: three-level U2, collection and character management, 基础资料 (33 fields), 角色资产 (10 slots), 表情联动, 动作联动, 角色时间线, copy / sync / delete with the reference check, remembered position per project.
- **C-1 (Option B)**: the frozen design's 基础资料 were audited field by field: 8 map to the existing Character / CharacterState columns, 25 had no storage. They are stored in one additive table `t_char_profile` (migration `m14_c01_character_profile`): one row per character state, every column bounded (100 / 200 / 500 characters), project-owned with cascading keys, validated before anything is written (unknown key, non-text, over-long → Chinese message, nothing written), carried by the existing `state-update` channel (`profileFields`), copied with a copied state or character, remapped by project clone and export → import, and refused in a read-only project (the legacy IPC boundary now knows the character write channels). A historical state has no row and nothing is invented. No FACS data is stored or merged.
- **C-2**: 电影台 and 短剧台 are logically independent. A collection's platform is the category of the 作品 it is bound to, else the platform it was created under (additive `t_char_collection_scope`, migration `m14_c02_character_collection_scope`), else the project type's (computed, never written, so no historical row is guessed). Moving or copying a character across platforms is refused with a Chinese message; the Writing Desk pickers only offer the work's own platform; the automatic Work-to-Collection binding is untouched.
- **Decision C-3 (raised by this batch)**: 动作联动 had no storage (the 动作库 has participants of a sequence, not characters). Following the same Option B principle, one additive table `t_char_action_link` (migration `m14_c03_character_action_link`) keeps the actions a character state uses **as snapshots** (the design: "正式使用后，动作会在 Project 中形成独立副本；Global 动作库更新不会自动覆盖已使用的数据"), unique per state and action, carried by the same `state-update` channel (`actionLinks: { add, remove }`), copied and remapped like the profile. 侧面 and 视频参考 of 角色资产 use two additive roles (`SIDE_VIEW`, `VIDEO_REFERENCE`) accepted beside the sealed 15 (a sealed test asserts exactly 15).
- **Known limitation (owner may decide)**: the sealed M05 table has `UNIQUE (project_id, name)` for collections, so a 电影台 collection and a 短剧台 collection of one project cannot share a name. The page says so in the refusal message. Changing the key would rebuild a sealed table; not done without a decision.
- **Fixed on the way**: the duplicate-collection refusal was an English message with the project id in it (and, because the name contained Chinese, the localisation skipped it) — now a Chinese message without ids; renaming a collection to an existing name used to surface a raw database error — now the same Chinese refusal.
- **Sealed contract mismatches handled**: lists nested under `characters`, wrapped entities, the unwrapped effective profile — read through guards in `characters/character-shapes.ts`; refused otherwise.
- **Tests**: character-core 158 (profile 10, platform 4, action links 6, asset roles), database migration native tests (profile 6, scope + link 5), IPC native (7: field persistence, validation, legacy default, Movie / Short Drama isolation, ownership, clone and export → import, read-only, names), renderer 48 (navigation, remembered position, 33 fields and their stores, validation, read-only, assets, expressions, actions, timeline), Writing Desk picker filter 1; whole renderer 1017.
- **Runtime (real Electron, `scripts/m14/characters-runtime-smoke.mjs`)**: independence of the two platforms, the duplicate-name refusal, 33 fields persisted and read back from the engine, cross-platform move refused, a real file referenced under its role, a seeded library expression bound with its AU chips, a seeded action used and its snapshot unchanged after the library action was renamed, reload restores position, copy carries the profile, delete through the guard, read-only refused by the page and by Main; 0 page / console / fatal errors.

### Batch 6 — 数据库 · commits (see git log)

- **Scope**: the ten libraries of the frozen design on the Library Catalog (G-07): U2 library / category tree, 通用库 / 作品 switch, generic entry page (fields validated by the service, replaced as a whole on update), dedicated pages for 表情 / 动作 / 对白 / 场景模板 reduced to the real domain fields, FACS reference (reuse of sealed CR08, no FACS merge), Global → Project binding with compare and the explicit decisions UPDATE / KEEP_CURRENT / FORK / DISCONNECT.
- **Sealed contract facts handled**: the snapshot payload nests the entry under `entryRecord`; the compare result carries bookkeeping noise (ids, timestamps) which `diff-rows.ts` filters so only fields the author wrote are compared.
- **Not connected (visible, disabled, Chinese reason)**: import / export of a library (no service), 3D face view (no service). **D-6** raised (creation affordance).
- **Tests**: `Database.test.tsx` (23), `library-meta`, `diff-rows`; renderer suite green.
- **Runtime (`scripts/m14/database-runtime-smoke.mjs`)**: home and categories, a generic entry saved through the service, an invalid value refused, use in a project, the compare diff, a sync decision applied (and not offered where it does not apply), FACS 2D reference, state restored after a reload, read-only, zero runtime errors.

### Batch 7 — 作品集 · commits (see git log)

- **Scope**: U2 (two independent platforms, 创意广告 coming soon), work creation (also a Writing Desk work), 作品总览 with 作品简介 / 大纲 / 角色关系图 / 地图, a 幕 and the production page in the frozen layout, **D-3** video position read from the application preference (default BOTTOM, editable only in 总设置).
- **Rules kept**: execution stays in the Portfolio service (no second engine); 简介 and 大纲 are mirrors of the owner modules; navigation view and remembered position per project. **D-5** raised (groups collapse to the project scope).
- **Tests**: `Overview.test.tsx`, `PortfolioShell.test.tsx`, navigation and placement tests.
- **Runtime (`scripts/m14/portfolio-runtime-smoke.mjs`)**: platforms, work creation visible in the Writing Desk service, the four overview tabs, a 幕 created through the Writing API shows in the 作品集, the production page, the video position following 总设置, state restored after a reload, read-only, zero runtime errors. The 地图 tab still shows the legacy dark World Map page until batch 11.

### Batch 8 — 提示词 · commit `a5a05ee`

- **Scope**: U2 platforms, 参考素材 (t2v / i2v / fl2v / r2v / v2v / rv2v with the real caps and roles, drag order, project Assets, duplicate handling through the Asset service), 创作需求 with `@图片N` mention and background autosave, control bar, 设置, 调用 API, output area (versions, adopt, edit, copy, save to 作品集, 情绪弧线 from Director IR `legacy.emotionArcs`).
- **D-2 applied**: the five frozen models (MiniMax H3, Seedance 2.5, Seedance 2.0, Kling 3.0, Veo 3.1) are always visible; the Director Core registry decides availability; unavailable = visible, disabled, Chinese reason; Runway / Luma exist in the registry but not in the design and are not offered; no vendor or generation is simulated.
- **Not connected**: 画幅 and 智能分段 (disabled, "尚未接入"), 导出 (no service), 八维 (empty state). The execution package creation lives in 作品集.
- **Tests**: `PromptPage.test.tsx`, `materials.test.ts`, `emotion-arc.test.ts`; whole renderer 161 files / 1789 tests; lint and `tsc --noEmit` clean.
- **Runtime (`scripts/m14/prompts-runtime-smoke.mjs`)**: structure, five models with states, generation blocked with the real reason, draft saved and restored from the real workspace, a real file imported as an Asset and placed as 基础图 in i2v, mode-switch confirmation, platform independence across a reload, 设置 persisted, read-only; no paid model called; zero runtime errors.

### Batch 9 — 工作流 · commit `04496e2` (+ runtime smoke)

- **Scope**: the three pages of the frozen design (工作流导出 / 工作流模板 / 导出记录) on the existing M11 workflow service: source dialog on the real catalog, blocks 01 content, 02 model strategy and template, 03 check, 04 export, advanced settings, template import (system file dialog → analysis → explicit decision for every unrecognised input → name → save), template details, support matrix, export records with detail and re-export. The interim legacy page was removed; the store (`workflow-store.ts`) is kept and gained two quiet reads (`refreshContext`, `inspectQuietly`).
- **Rules kept**: the export is a local **folder** (never a silent ZIP); the folder is chosen through the system dialog in Main; a cancelled choice writes nothing; read-only projects cannot export or save a template; "已导出" never claims ComfyUI loaded or ran anything; no demo data, no simulated steps. **D-2**: the four frozen models stay visible, the registry decides, unsupported ones are disabled with a Chinese reason. **D-7** raised (deviations from the frozen design, see the matrix).
- **Fixed on the way**: a refused template save was invisible (the service's Chinese reason is now shown inside the import dialog); a global `.out` class of the 提示词 stylesheet made the package-parts row 250 px tall (now reset inside the module).
- **Tests**: `Workflow.test.tsx` (15: structure, source dialog and its refusals, check → export → record → open folder, blocked unaudited template, D-2 model options and stale check, cancelled export, support matrix / package layout, read-only, template cards, import with explicit decisions, cancelled import, records and re-export) + store tests (7); whole desktop package 160 files / 1796 tests; lint and `tsc --noEmit` clean.
- **Runtime (real Electron, `scripts/m14/prepare-workflow-runtime.mjs` + `workflow-runtime-smoke.mjs`)**: authored projects with real adopted sources and the M11 audited external H3 graph; import as a template (card "已审计 · 可用于导出", details "未测试"), refusal of a graph without recognised inputs, real source read (5 units), template chosen, D-2 options, check (0 blockers, 2 warnings), cancelled folder choice wrote nothing, real folder package exported (manifest / checksums / README / segments / 5 workflows, no ZIP), record listed with detail and the folder action (shell.openPath replaced so Explorer is not opened), record present after a reload, read-only refused; zero runtime errors. The two system dialogs and `shell.openPath` are the only things replaced in Main.

### Batch 10 — ComfyUI 悬浮球、统一面板 and 生成任务 · commits `fb21159`, `70cfba8`

- **Scope**: the M12 floating ball now opens the approved unified panel (工作流管理 / 生成任务). 工作流管理 keeps the two M12 imports (a workflow JSON, a complete M11 package) with progress, result and cancel; 生成任务 shows the M13 tasks of the open project (list, the workflow units that can be generated, generate, cancel, retry, detail with results and history, open result, load more, read-only). The interim 生成任务 page and its adapter module are removed: there is no separate U1 tasks page and no `#comfyui/tasks` route. The connection card of the ComfyUI page is restyled to the design; the native `WebContentsView`, the session-only address and the ball's movement rules are unchanged.
- **One task engine**: the panel reads and writes tasks through the existing `ExecutionStore` / `ExecutionMainService`. The store gained `loadMore`, per-task pending states, the "stop requested, not confirmed yet" state, a first-read failure state, and `dismiss`; nothing about task rules was reimplemented.
- **Decision D-8 (raised)**: the panel lives in the overlay view, which the M13 channels refuse by design, so one overlay channel (+ change event) forwards each operation to the same service with the scope added by Main (see the matrix). The renderer-boundary tests (`m12-boundary.test.ts`) and the overlay-preload parity test still pass with the one extra member.
- **Tests**: overlay model (placement of the panel at the three acceptance sizes), overlay DOM (ball rules, panel open / close, not modal, drag, keys, theme, disconnected), panel components on a stateful fake overlay API (16: imports with progress / partial / failed results and the chip, tasks list, generate, stop-not-confirmed, retry, detail, Escape order, read-only, no project, failed first read, change events and polling stop), `ExecutionStore` (11), overlay task bridge in Main (6: operation → channel, scope owned by Main, extra fields refused, unknown operations, no project, safe errors), preload (task channel and event), `ComfyUiPage` (layout with theme); whole desktop package green; lint and `tsc --noEmit` clean.
- **Runtime (real Electron, `scripts/m14/comfyui-runtime-smoke.mjs`, same authored fixtures as the 工作流 smoke)**: a real workflow package exported through the typed service; U1 has no tasks entry; the card of the design; the overlay's bridge is exactly `hairuiboComfyOverlay` (no `hairuiboAPI`, no `require`, no `process`, no M13 `SOURCES`); the ball opens the panel; imports are disabled with the reason while no ComfyUI is connected; the exported package lists 5 units; generating without ComfyUI creates a real task that fails with the service's reason and is the same task in the main window's own `execution.LIST`; detail shows failure and stage; retry creates a new task; Esc closes; read-only refuses generation; zero runtime errors. **Not covered here** (needs a live ComfyUI instance, as in the M12 / M13 evidence): a connected mirror, a real import into ComfyUI, a task that actually runs.
- **Known limits**: the overlay's theme follows the shell's light / dark choice through the layout report; before the first layout report it is light. The M12 live runtime driver is historical evidence and names the old menu.

### Batch 11 — World Map and FACS · commit (see git log)

- **Scope (phase G, minimal by rule)**: the sealed CR08 World Map page is reused unchanged inside the 作品集 地图 tab; only its presentation moved from the interim dark panel to the design's tokens (`world-map/world-map-design.css`, scoped to `.wm-host`; the dark World Map block was removed from `App.css`). FACS stays the 2D reference page of batch 6 on the sealed reference data; the independent FACS branch is not merged; nothing 3D is created or faked.
- **Raised**: D-9 (the sealed page's labels are English; not translated).
- **Tests / runtime**: portfolio and World Map suites unchanged and green (38 files / 668 tests); the 作品集 smoke opens the 地图 tab on the real project (`portfolio-map.png`) with zero runtime errors. The World Map's own acceptance (CR08) is not redone.

### UX-correction batch — project-free startup (owner decision D-10) · commit (see git log)

- **Change**: no project step is needed any more. On start the shell restores the last used workspace by itself and shows the workstation (U1/U2/U3) on the last module (提示词 on a first launch). Removed from the UI: 新建项目 (dialog and menu entry) and 打开项目; the "未打开项目" blocked state is replaced by a recovery state that is shown only when the last workspace cannot be opened.
- **Restoration strategy**: `startup-restore.ts` takes the project registry's own order (most recently used first; the main process owns it), and only its newest entry is a candidate: `isCurrent` → nothing to do; unavailable → recovery with the entry's real reason; otherwise `openProjectById` in the remembered read-only mode (device-local note per project, so another project's restriction never applies). Everything else is restored by the modules themselves from what they already persist (module per project, 写作台 selected work and tab, 角色库 / 作品集 positions, prompt drafts). Nothing is fabricated and no path reaches the renderer.
- **First launch**: `main/default-workspace.ts` (called before the window opens) creates 「我的工作区」 through `ProjectService` + `ProjectRegistryService` in `<userData>/workspaces` only when the registry is empty, once at a time, with compensation if registration fails. No new IPC channel, never the Desktop, never a renderer-chosen path; an existing but unavailable project also counts as "has projects", so nothing is added next to user data.
- **Legacy projects**: nothing is deleted, rewritten or hidden. With more than one registered project the title bar keeps a menu with 「切换项目…」 (the existing dialog, including the read-only option) and the other projects; with one project it is only a label. This is documented as an open question in D-10.
- **Recovery cases**: missing / moved folder, mismatched or unreadable project, a refusal from the open call, an unreadable registry, and an empty registry (default workspace could not be created) each show the real reason; none of them creates, replaces or deletes a project. Unresolved by design: if the _newest_ project is broken and the user wants the app to start on another one automatically — that needs a decision (it could hide the broken project), so the user chooses it from the title bar.
- **Tests**: main `default-workspace.native.test.ts` (4: created once in the application data folder with a Movie project named for the workspace, concurrent callers and later launches add nothing, an existing / unavailable project blocks creation, failure leaves nothing registered); renderer `startup-restore.test.ts` (6) and `ProjectControl.test.tsx` (20: direct entry, already-open session kept, read-only memory, other project's memory ignored, no selection UI, recovery for missing / refused / empty / pick-another, legacy menu without 新建 / 打开, switching, navigation restoration incl. restart); `AppShell.test.tsx` updated.
- **Runtime (real Electron, `scripts/m14/startup-runtime-smoke.mjs`, several launches on the same user data)**: first launch → one default workspace inside the application data folder, 提示词, no menu, no path in the renderer; second launch → still one workspace, no duplicate; existing data → most recent project opens by itself; legacy switch works with no 新建 / 打开 entry; two works created, the second selected on its 大纲 tab, 写作台 left active → after restart the same project, module, work and tab with the content; read-only reopened read-only after restart (writes disabled); last workspace folder renamed away → recovery with the real reason, project list unchanged, folder neither deleted nor recreated, 总设置 still reachable, another project can be chosen; folder moved back → both works intact; zero runtime errors. The other smokes now close the auto-restored project before opening their own fixture project.

### Correction W-1 — window shell (owner instruction during implementation)

- **Defect**: the production window still showed the native title bar and the native `File / Edit / View / Window / Help` menu above the approved UI, and the design's own window buttons had been left out on the assumption that the native frame would supply them (decision D-4).
- **Change (window shell only, no page content touched)**: `BrowserWindow({ frame: false })`, `removeMenu()` and `Menu.setApplicationMenu(null)`; the shell's 36 px bar is the drag handle; the design's own `.ctl` buttons (minimise / maximise-restore / close, 46 × 36) are drawn by `shell/WindowControls` and drive the real window; a pushed state keeps the maximise glyph correct when the window is maximised or restored in any other way (drag to the edge, Win + ↑, double-click on the bar).
- **New surface (deliberate, minimal)**: four invoke channels `hairuibo:window:{minimize,toggle-maximize,close,state}` and one event, exposed as the separate preload global `hairuiboWindow` (five members, no raw `ipcRenderer`). Handlers act only for the main window's own renderer; the ComfyUI mirror and overlay views are refused. The channels live in `apps/desktop/src/shared/window-controls.ts`, not in the sealed `ipc-contracts` package, and the sealed `hairuiboAPI` surface is unchanged. **One sealed-adjacent test was edited on purpose**: `preload/index.test.ts` asserted "exactly one exposed namespace"; it now asserts exactly `hairuiboAPI` + `hairuiboWindow` and the five-member shape of the latter.
- **Dev only**: with the menu gone, F12 / Ctrl + Shift + I still toggle DevTools in development builds (`devTools` stays off in production).
- **Tests**: main handlers (8: channels, re-registration, sender refusal, toggle, state push, destroyed window), window factory (2: frameless + security posture), preload bridge (2), `hairuiboWindow` shape (2), `WindowControls` component (5). Whole desktop package: 136 files / 1491 tests pass.
- **Runtime (real Electron, `scripts/m14/window-chrome-smoke.mjs`)**: application menu is `null`, menu bar not visible, window area exceeds the page area by only the 1 px resize border (a native title bar + menu would add 50 px or more), the bar sits at y = 0 / height 36 / full width and owns the first pixel row, exactly one top bar, no `menubar` role, `-webkit-app-region: drag` on the bar and `no-drag` on the project control, the buttons and the project menu, buttons 46 × 36 with the close button flush against the right edge, minimise → window minimised, maximise → content lies inside the display work area (taskbar not covered, bar not pushed off screen) and the glyph becomes 还原, restore, glyph follows a maximise / restore that did not start from the button, close → the app closes; zero page / console / fatal errors. The full shell smoke (layout at four widths, navigation, project, settings, writing, restart) passes unchanged on the frameless window. Screenshots: `.tmp/m14/screenshots/window-chrome-normal.png`, `window-chrome-maximized.png`.
- **Not provable by synthetic input**: native OS drag, Aero Snap and the double-click-to-maximise gesture are handled by Windows / Chromium from the drag region; the smoke proves the region and the state round-trip but cannot generate real OS pointer input. They are listed for the manual part of the final Electron acceptance. Windows 11's snap-layout flyout on hover over the maximise button is a property of native caption buttons and is not available for shell-drawn buttons.

## 4. Open items for the owner

See `M14_UI_BINDING_MATRIX.md` §7: D-1 default module, D-2 provider kinds, D-3 作品集 preference needs a project (D-4 window chrome is closed by correction W-1), and **C-1 / C-2** (角色库 field granularity and 电影台 / 短剧台 collection split) which must be decided before the 角色库 batch.

## 5. Process notes

- The first attempt to produce the binding matrix with seven parallel research agents hit the session usage limit and produced nothing. The matrix is now authored inline, module by module, at the start of each batch.
