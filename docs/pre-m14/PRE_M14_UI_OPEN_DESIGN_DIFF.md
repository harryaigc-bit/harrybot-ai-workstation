# PRE-M14 — Current UI vs Open Design (A04)

## Status

```
PRE_M14_CODE_AUDIT=COMPLETE
PRE_M14_DESIGN_ALIGNMENT=COMPLETE (design references found; per-page approval provenance partially UNVERIFIED — see §1)
```

The design references are **not** missing. All 7 Open Design modules plus 总设置 have screen files, and the
M10-cited handoff bundle (`给cluade的ui.zip`, containing `DESIGN-HANDOFF.md` and `DESIGN-MANIFEST.json`) was
located. What is missing for several pages is **explicit user-approval evidence** of the visual design, which is
recorded per page below and must be confirmed by the user before M14 treats those pages as final.

Visual issues (VISUAL_MISMATCH, OUTDATED_DESIGN) are kept separate from functional defects (BROKEN_BINDING,
UNREACHABLE_FUNCTION, MISSING_INTERACTION) in §4.

## 1. Design reference inventory and approval provenance

Live Open Design project (read-only):
`C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4`.
All 63 files are hashed in `.tmp/pre-m14/artifacts/open-design-files.tsv` (E-07).

| Screen / doc                                                       | sha256 (16)      | Modified   | Approval evidence                                                               | Provenance status                                     |
| ------------------------------------------------------------------ | ---------------- | ---------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `index.html` (launcher; MODS list)                                 | 262f716ccd4b65a5 | 2026-09-21 | DESIGN-MANIFEST `role: launcher-overview`; defines the 7 U1 modules             | IA source (not a product screen)                      |
| `prompts.html` + `prompt-mention-design.md`                        | 7bb7da1771cea794 | 2026-10-04 | PRD §4; M14 补充指令                                                            | APPROVAL_UNVERIFIED (visual)                          |
| `writing.html`                                                     | 96e868e4308764ef | 2026-10-02 | PRD §3; two M14 写作台 instructions (回退与重构, 尺寸与专注模式)                | APPROVAL_UNVERIFIED (visual); requirements documented |
| `characters.html`                                                  | 0812556d24836b84 | 2026-10-02 | PRD §7                                                                          | APPROVAL_UNVERIFIED (visual)                          |
| `portfolio.html` + `pf-store.js` + `workstation.html`              | 08309b1f2350a7f7 | 2026-10-02 | `docs/m10/M10_OPEN_DESIGN_CONTRACT.md` (handoff 70dbe30d)                       | APPROVED (M10 contract)                               |
| `database.html` + `db-data.js`                                     | 33ccfb9455895549 | 2026-10-02 | M14 数据库模块 Open Design UI 设计指令 v1.0 (591 lines)                         | APPROVAL_UNVERIFIED (visual); requirements documented |
| `facs-expression-v4.html` + `facs-v4.js` + `facs-3d-ui-handoff.md` | 396f42437da382f7 | 2026-10-02 | FACS handoff (READY)                                                            | APPROVAL_UNVERIFIED; depends on UNMERGED FACS line    |
| `workflow.html`                                                    | b5998383e174399a | 2026-10-10 | `docs/m11/M11_OPEN_DESIGN_UI_ACCEPTANCE.md` says approval provenance UNVERIFIED | APPROVAL_UNVERIFIED                                   |
| `comfyui.html` + `m12-comfyui-handoff.md`                          | ae0194c2f5a5fdab | 2026-10-11 | `docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md` (hash-pinned)                        | APPROVED (hash match)                                 |
| `settings.html` + `api-management-design.md` + `api-config.js`     | c57d0a2dc014e8ce | 2026-10-02 | PRD 总设置; M14 补充指令                                                        | APPROVAL_UNVERIFIED (visual)                          |
| `app.css` (tokens)                                                 | 90192909d6903d43 | 2026-10-02 | DESIGN-MANIFEST `tokens.source`                                                 | Shared token source                                   |
| `wm-selftest.html`, `*.v*-backup.html`, `database.v3-backup.html`  | —                | —          | prototype/self-test/backup                                                      | Not product screens                                   |

ZIP bundle `C:/Users/MECHREVO/Desktop/给cluade的ui.zip` (sha256 `61db3594fd0c38c7…`, 2026-10-04, 54 entries, E-09):
its `workflow.html` (18,080 B) and `comfyui.html` (3,749 B) are **older** than the live project (90,853 B /
`ae0194c2…`). The live files are the latest references for those two pages; for all other pages the ZIP and the
live project describe the same screen set. `DESIGN-MANIFEST.json` lists as sources the four M14 instruction texts
and PRD v1.0, requires one route per screen, tokens from `app.css`, all interaction states, and viewports from
360×800 to 1920×1080 with `mustAvoidHorizontalScroll: true`.

**Design-internal conflict to clarify (NEEDS_DESIGN_CLARIFICATION):** `app.css` sets `.win { min-width: 1180px }`,
while the manifest requires no horizontal scroll at 1024×768 (tablet-landscape).

## 2. Approved information architecture vs current

Approved U1 (Open Design `app.js` MODS + M14 补充指令 + PRD v1.0):
**提示词 · 写作台 · 角色库 · 作品集 · 数据库 · 工作流 · ComfyUI** + **总设置**.
Layout from `app.css:139`: `grid-template-columns: 68px 216px minmax(0,1fr)` (U1 68 px, U2 216 px, U3 flex),
`.app.focus` hides U1/U2; 36 px custom title bar; light and dark themes. The 数据库 instruction (§一) fixes U1 at
64–72 px and U2 at 210–220 px, neither scaling on wide screens.

Current U1 (`apps/desktop/src/renderer/App.tsx` NAV_ITEMS, runtime-confirmed E-12):
**作品集 · 提示词工作区 · 工作流 · ComfyUI · 生成任务 · 资料库 · 表情 · 动作 · 对白 · 场景位置 · 世界地图**.
Layout: 200 px text nav + 92 px header (with badge "M12 · ComfyUI 镜像"), no global U2, single light theme.

| Approved module                        | Current entry                                         | Mapping                                                 |
| -------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| 提示词                                 | 提示词工作区                                          | Present (label + structure differ)                      |
| 写作台                                 | —                                                     | **MISSING_PAGE**                                        |
| 角色库                                 | —                                                     | **MISSING_PAGE**                                        |
| 作品集                                 | 作品集                                                | Present                                                 |
| 数据库 (10 libraries)                  | 资料库 + 表情 + 动作 + 对白 + 场景位置 (5 U1 entries) | WRONG_NAVIGATION_LEVEL / WRONG_PAGE_STRUCTURE           |
| 工作流                                 | 工作流                                                | Present                                                 |
| ComfyUI                                | ComfyUI                                               | Present                                                 |
| 总设置                                 | —                                                     | **MISSING_PAGE**                                        |
| (作品集 → 地图 tab / floating windows) | 世界地图 (U1)                                         | WRONG_NAVIGATION_LEVEL                                  |
| —                                      | 生成任务 (U1)                                         | EXTRA_PAGE, approval unknown (M13 instruction §10 only) |
| —                                      | Home / app info (title click)                         | EXTRA_PAGE (diagnostic)                                 |

User-visible entry counts (E-12, CSV `UI_U1_ENTRY` / `UI_ROUTE` / `UI_BUTTON`): 11 U1 entries, 3 indirect routes,
147 literal button labels (static scan). Approved: 8 top-level entries.

## 3. Runtime capture

`node scripts/pre-m14/ui-capture.mjs` (E-12): Electron built from `m13-final`, isolated userData under
`.tmp/pre-m14/electron-runtime/run-Dtd0zp`, one synthetic MOVIE project ("PRE-M14 审计测试项目"), no ComfyUI
endpoint, no paid service. 72 screenshots in `.tmp/pre-m14/screens/`: 2 phases (no project / project open)
× 3 sizes (1024×768, 1366×768, 1920×1080) × 12 views. Page errors 0, console errors 0.

Measured at all three sizes: nav width 200 px, header height 92 px, `main` = viewport − 200 px. No horizontal
overflow (document scrollWidth ≤ viewport in all 72 captures; values 17 px below viewport are the vertical
scrollbar). The nav column grows with page height (e.g. 1829 px on 提示词工作区), i.e. U1 scrolls with the page
instead of being fixed.

## 4. Discrepancies

Severity: S1 = blocks an approved user flow; S2 = approved page wrong but usable; S3 = cosmetic.

### 4.1 Functional (binding / reachability)

| ID    | Class                   | PAGE                                          | CURRENT_IMPLEMENTATION                                                          | APPROVED_DESIGN                                                                                     | DIFFERENCE                    | SEVERITY | REQUIRED_ACTION                        | INTERFACE_DEPENDENCIES                           | EVIDENCE                 |
| ----- | ----------------------- | --------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------- | -------- | -------------------------------------- | ------------------------------------------------ | ------------------------ |
| D-F1  | UNREACHABLE_FUNCTION    | (global) 新建项目                             | No create control anywhere (`createProjectUi=false`)                            | `writing.html` shows 新建作品 (×4); mapping 作品 ↔ M03 Project not specified (design clarification) | Users cannot create a project | S1       | Pre-M14 API G-02, M14 UI               | `project.CREATE` (unbound)                       | E-12                     |
| D-F2  | BROKEN_BINDING          | 作品集 / 提示词 project picker                | Options show `未命名项目` (registry has no displayName)                         | Work/project names                                                                                  | Projects indistinguishable    | S1       | G-02 (displayName in registry listing) | `project.LIST_RECENT`                            | portfolio-page.tsx:74–86 |
| D-F3  | BROKEN_BINDING          | 场景位置 (no project) and every M03–M08 error | `Error invoking remote method 'hairuibo:location:list': [object Object]`        | Readable error states (manifest `requiredStates: error`)                                            | Error content lost            | S1       | G-01                                   | all 378 M03–M08 handler registrations            | E-12                     |
| D-F4  | MISSING_PAGE            | 写作台                                        | none                                                                            | `writing.html`                                                                                      | Story/screenplay unusable     | S1       | G-06 then M14                          | story 31 unbound; script/aiwriting 36 no handler | CSV                      |
| D-F5  | MISSING_PAGE            | 角色库                                        | none                                                                            | `characters.html`                                                                                   | Characters unusable           | S1       | M14 bind                               | character 45 unbound                             | CSV                      |
| D-F6  | MISSING_PAGE            | 总设置                                        | none                                                                            | `settings.html` (15 sections incl. API 管理, 视频模型, ComfyUI, 存储路径)                           | No configuration UI           | S1       | G-03, G-04                             | no write APIs                                    | CSV                      |
| D-F7  | MISSING_INTERACTION     | 数据库 libraries                              | read-only English lists; no create/edit/import/export, no Global/Project switch | 10 libraries, ≤3-level categories, Global/Project, whole-library import/export                      | Editing impossible            | S1       | G-07 + M14 bind                        | dbentry 208 + location 35 unbound                | E-12                     |
| D-F8  | MISSING_INTERACTION     | 参考素材 / assets                             | no asset import UI; backend import is a DB-record placeholder                   | 参考素材 in prompts, portfolio, database                                                            | Cannot attach media           | S1       | G-05                                   | asset 27 unbound                                 | asset-handlers.ts:124    |
| D-F9  | UNREACHABLE_FUNCTION    | 作品集 → 地图                                 | World map only as a separate U1 page                                            | U3 tab 地图 + floating map windows + bottom task bar                                                | Map not inside the work       | S2       | G-09 (remap), M14                      | worldmap 23 bound                                | M14 补充指令 L176–201    |
| D-F10 | DESIGN_EVIDENCE_MISSING | 生成任务                                      | U1 page (M13)                                                                   | not in MODS                                                                                         | Placement undecided           | S2       | REQUIRES_USER_DECISION                 | generation 7 bound                               | docs/m13 §10             |

### 4.2 Structure and navigation

| ID   | Class                  | PAGE                                   | CURRENT_IMPLEMENTATION                                | APPROVED_DESIGN                                                                                       | DIFFERENCE                                                | SEVERITY | REQUIRED_ACTION        | INTERFACE_DEPENDENCIES            | EVIDENCE                |
| ---- | ---------------------- | -------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------- | ---------------------- | --------------------------------- | ----------------------- |
| D-N1 | WRONG_NAVIGATION_LEVEL | 表情 / 动作 / 对白 / 场景位置 / 资料库 | 5 U1 entries                                          | One U1 数据库 → U2 10 libraries                                                                       | IA mismatch                                               | S2       | REMAP_TO_APPROVED_PAGE | none new                          | §2                      |
| D-N2 | WRONG_NAVIGATION_LEVEL | 世界地图                               | U1 entry                                              | 作品集 U3 tab                                                                                         | IA mismatch                                               | S2       | REMAP_TO_APPROVED_PAGE | —                                 | §2                      |
| D-N3 | WRONG_PAGE_STRUCTURE   | App shell                              | 200 px text nav + 92 px header, no U2                 | 68 px icon U1 + 216 px U2 + U3, 36 px title bar, focus mode                                           | Shell differs                                             | S2       | M14 shell              | —                                 | App.css:54; app.css:139 |
| D-P1 | WRONG_PAGE_STRUCTURE   | 提示词                                 | single vertical form (project select, 创作与模型, …)  | U2 platforms (电影台/短剧台) + U3 zones (参考素材 / 创作需求 / 设置, 组装结果 tabs 八维公式/情绪弧线) | Layout differs                                            | S2       | M14 UI                 | prompt 13 bound (sufficient)      | E-12; prompts.html      |
| D-W2 | WRONG_PAGE_STRUCTURE   | 工作流                                 | 工作流导出 / 工作流模板 / 导出记录 sections           | 01–04 steps (当前导出内容, 工作流模板, 导出检查, 导出工作流包) + 导出记录                             | Mostly aligned (M11 built from it)                        | S3       | verify in M14          | workflow 10 bound (M11)           | E-12                    |
| D-C1 | WRONG_PAGE_STRUCTURE   | ComfyUI                                | not-configured state with address form (session only) | M12 approved `comfyui.html`                                                                           | Aligned for M12 scope; 总设置 → ComfyUI section not built | S3       | G-04 decision          | 9 `workflow:comfyui-*` per-window | M12 addendum            |

### 4.3 Visual (kept separate from functional defects)

| ID   | Class           | PAGE                                                     | CURRENT_IMPLEMENTATION                                                | APPROVED_DESIGN                                       | DIFFERENCE            | SEVERITY | REQUIRED_ACTION                          | INTERFACE_DEPENDENCIES | EVIDENCE     |
| ---- | --------------- | -------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------- | --------------------- | -------- | ---------------------------------------- | ---------------------- | ------------ |
| D-V1 | VISUAL_MISMATCH | all                                                      | App.css own palette, light only                                       | `app.css` tokens (light + dark), radius/shadow/motion | Token set not applied | S3       | Freeze tokens first (manifest checklist) | —                      | app.css:2–90 |
| D-V2 | VISUAL_MISMATCH | M08 pages (资料库, 表情, 动作, 对白, 场景位置, 世界地图) | English strings ("No expressions found.", "Create map", "Draw route") | Chinese UI                                            | Language              | S3       | M14 copy                                 | —                      | E-12         |
| D-V3 | VISUAL_MISMATCH | 世界地图                                                 | raw project id `Open 5eb0c59b-… (active)`                             | work name                                             | Internal id exposed   | S3       | M14 (needs G-02 displayName)             | —                      | E-12         |
| D-V4 | OUTDATED_DESIGN | header                                                   | badge "M12 · ComfyUI 镜像"                                            | none                                                  | Stale milestone label | S3       | HIDE_FROM_UI                             | —                      | App.tsx:161  |
| D-V5 | VISUAL_MISMATCH | shell                                                    | U1 scrolls with the page (nav height = page height)                   | U1 fixed, page scrolls in U3                          | Behaviour             | S3       | M14 shell                                | —                      | E-12 layout  |
| D-V6 | VISUAL_MISMATCH | 作品集                                                   | "创意广告 即将上线" tab                                               | design shows platform tabs                            | Placeholder copy      | S3       | confirm                                  | —                      | E-12         |

Counts: functional 10, structure/navigation 6, visual 6 (22 discrepancies).

## 5. What must be confirmed by the user before M14

1. Visual approval of `prompts.html`, `writing.html`, `characters.html`, `database.html`, `settings.html`,
   `workflow.html`, `facs-expression-v4.html` (approval evidence not found; requirements documented).
2. Placement of 生成任务 (keep as U1, or nest under ComfyUI / 作品集).
3. Whether the M08 standalone pages (表情/动作/对白/场景位置/资料库/世界地图) are retired as U1 entries after
   being remapped (remap only; no deletion without a decision).
4. 1180 px minimum width vs no-horizontal-scroll at 1024×768.
5. Whether ComfyUI endpoint persistence in 总设置 supersedes M12's session-only rule (G-04).
