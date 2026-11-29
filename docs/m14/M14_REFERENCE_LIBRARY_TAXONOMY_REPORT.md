# M14 — Reference library: the original ten libraries, one category tree each (database v1.9.1 + UI unification)

Branch `integration/m14`. Not pushed, not merged, not tagged. This report supersedes the "ONE set of libraries: the ten and 人物脸参考"
arrangement of `M14_REFERENCE_LIBRARY_DB_V19_REPORT.md`: there are now **exactly ten libraries** (动作, 表情, 场景, 镜头, 光影, 服装, 道具, 声音, 俗语, 对话).

## 0. Safety and authorisation

The earlier read-only rule was lifted by the directive for `D:\hairuibo-db-staging\v1.9\database.db` (and `manifest.json`), and **only** for that staging copy.

| What                             | Where                                                                       | SHA-256                                               |
| -------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------- |
| Backup of the delivered database | `D:\hairuibo-db-staging\backup\database.v1.9.orig.bak` (outside the folder) | `70bce530…00c1` (= v1.9 manifest)                     |
| Backup of the delivered manifest | `D:\hairuibo-db-staging\backup\manifest.v1.9.orig.json`                     |                                                       |
| Restructured database            | `D:\hairuibo-db-staging\v1.9\database.db`                                   | `8401d084…c5f4` (recorded in the new `manifest.json`) |

- The change is made by ONE reproducible script, `scripts/reference-db/restructure.mjs` (+ `taxonomy.mjs`, the mapping data). It refuses to run without the backup, works in one
  transaction, verifies itself (integrity, row counts, every row classified, FTS total) and **restores the backup if any check fails**.
- It is repeatable: restoring the backup and running it again gives the same content (the file hash differs only by SQLite page layout).
- Images (`images/`, 5,199 files) and the delivered documents (`SCHEMA.md`, `MANIFEST.md`, …) were not touched. The script writes `TAXONOMY.md` and
  `TAXONOMY_CHANGELOG.json` into the package folder and rewrites `manifest.json`.
- No row of any content table was changed, deleted or added. The only data written is the four classification columns, the taxonomy table, and FTS5 tags.

```
ELECTRON_RUN_AS_NODE=1 electron scripts/reference-db/restructure.mjs D:\hairuibo-db-staging\v1.9 D:\hairuibo-db-staging\backup
```

## 1. Phase 1 — audit of the previous state

| Finding                                                                                                                                                            | Consequence                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| An eleventh top-level "人物脸参考" next to the ten libraries (IDs, home card, U2 row, own page).                                                                   | Breaks the product's ten-library architecture.                                   |
| The package was browsed **by table**: "内置资料库" views (AU 条目 / 表情实例 / 打戏序列 / 视觉风格 / 案例 …), not by the product's categories.                     | Secondary tables did not behave like categories; 光影库 had one view "视觉风格". |
| 18 list tables carried only their own ad-hoc category columns (English or mixed, different per table); the 6 + 5 seeded categories of 光影库 / 镜头库 had no rows. | No common taxonomy to browse, filter or search by.                               |
| Two sources (the user's own categories and the package's views) lived in two different navigation systems; the own entries were a separate directory.              | "全部 / 内置 / 自建" split a list but not a category tree.                       |
| `shot_techniques` mixed shooting, lighting (布光, 47) and sound-design (20) techniques; `visual_styles` (110) is lighting/visual style.                            | Content was in the wrong library.                                                |

## 2. Phase 2 — what changed in `database.db`

### 2.1 Columns added (18 content tables, 4 each = 72 columns; all `TEXT`, nullable)

`lib_key` (which of the ten libraries), `cat_primary`, `cat_secondary`, `cat_tertiary` (the category path, Chinese) on:
`actions, action_sequences, action_links, action_sequence_items, expressions, expression_instances, expression_dynamics, scenes, shots, shot_techniques, visual_styles, costumes, face_references, props, sounds, slang, dialogues, cases`.
(`action_links` and `action_sequence_items` are delivered empty; their columns are there for when they are filled. `action_breakdowns` / `action_beats` are parts of an action and have no category of their own.)

### 2.2 Objects added

| Object                | Kind  | Purpose                                                                                                                                                                                                                                                                     |
| --------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library_taxonomy`    | table | The category tree of the ten libraries: `lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count, note` — **377 rows**. Includes the product's seeded categories with `row_count = 0` where the package has no rows yet (镜头库 焦段, 镜头目的). |
| `library_entries`     | view  | One uniform listing of every row of every table: `lib_key, source_table, row_id, cat_primary, cat_secondary, cat_tertiary, title, subtitle` (4,875 rows).                                                                                                                   |
| `PRAGMA user_version` | —     | 2 (taxonomy present).                                                                                                                                                                                                                                                       |

### 2.3 FTS5 `search_index`

Same 4,367 rows (`manifest.fts.total_rows` unchanged). The `tags` column of every row now also carries the category path (e.g. `face 纯脸 f71f980dde3 造型库 纯脸参考 短发`), so a category word finds its rows. The trigram index is rebuilt by the updates; the database is `VACUUM`ed.

### 2.4 `manifest.json`

`version` / `schema_version` → `1.9.1`; `modified_at`; `modification` (base version `1.9`, base SHA-256 `70bce530…00c1`, summary, script); `database.bytes` / `sha256` / `integrity_check: ok`;
`tables` += `library_taxonomy: 377` (21 tables; `total_rows` stays 5,306 = the delivered content rows); new `taxonomy` section (columns, `libraries: 10`, `entries: 4875`, per-library counts).

### 2.5 Which table goes into which library, and the row reclassifications

| Table (rows)                                  | Library → first-level category (rows)                                                                                                                                                                                                                                                                   | Note                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `actions` (585)                               | 动作库 → 中华武术 324 · 舞蹈 68 · 运动 58 · 日常动作 50 · 表演与舞蹈 31 · 格斗与危险 23 · 人际互动 17 · 劳动与技能 14                                                                                                                                                                                   | the package's own 大类; 子类 with a dot (内家拳·太极拳24式) is split into level 2 / 3. |
| `action_sequences` (23)                       | 动作库 → 打戏序列 23 → 双人 / 群战 / …                                                                                                                                                                                                                                                                  | native category, not a separate "view".                                                |
| `expressions` (86)                            | 表情库 → 面部动作单元（AU）86 → 上脸部 / 眼睑 / 眼球 / 头部 / 下脸部 / 可见性与评分标记 / 其他                                                                                                                                                                                                          | grouped by AU code range.                                                              |
| `expression_instances` (56)                   | 表情库 → 静态表情实例 56 → groups                                                                                                                                                                                                                                                                       |                                                                                        |
| `expression_dynamics` (27)                    | 表情库 → 动态表情序列 27 → groups                                                                                                                                                                                                                                                                       |                                                                                        |
| `scenes` (365)                                | 场景库 → 室外场景 204 / 室内场景 161 → 室外：水域与海滨, 园林与公共空间, 城市街区, 山地荒野与冰雪, 体育场馆与游乐, 交通设施, 工业与工程, 森林与植被, 宗教与历史建筑, 乡村与农业；室内：居家生活, 商业购物, 办公教育与科研, 交通工具与枢纽, 文化展演, 餐饮与夜生活, 体育健身, 医疗与特殊场所, 工业与工程 | by the package's 室内/室外 + the English place-name prefix; 5 rows stay in 其他场景.   |
| `shots` (120)                                 | 镜头库 → 景别 120 → 大远景 … 大特写                                                                                                                                                                                                                                                                     | seeded category 景别.                                                                  |
| `shot_techniques` (300)                       | **split three ways**: 镜头库 233 (运镜 65 · 构图 21 · 镜头技法 147), **光影库 47** (see below), **声音库 20** (声音设计技法)                                                                                                                                                                            | row-level reclassification: 布光 → 光影库, 声音设计 → 声音库.                          |
| `visual_styles` (110)                         | 光影库 → 影视光影风格 110 → style families                                                                                                                                                                                                                                                              | moved into 光影库 (was a "view").                                                      |
| lighting techniques (47 of `shot_techniques`) | 光影库 → 布光方案 18 · 光位方向 14 · 光质 6 · 明暗关系 4 · 色彩与色温 3 · 叙事光影 2                                                                                                                                                                                                                    | the product's six seeded first-level categories of 光影库 now hold rows.               |
| `costumes` (295)                              | 服装库 → 服装 295 → the package's 大类                                                                                                                                                                                                                                                                  |                                                                                        |
| `face_references` (1,499)                     | **服装库 → 造型库 1,499** → 纯脸参考 893 / 整体造型 606 → 发型 (third level); 造型风格 is a filter                                                                                                                                                                                                      | was the eleventh library "人物脸参考".                                                 |
| `props` (228)                                 | 道具库 → 家具与陈设 91 · 器皿与茶具 39 · 兵器与护具 36 · 仪器与器材 34 · 服饰与饰品 15 · 乐器 13 → the package's 分类                                                                                                                                                                                   | 6 groups of the package's categories.                                                  |
| `sounds` (166)                                | 声音库 → 音乐 40 · 动作拟音 20 · 环境氛围 20 · 自然天气 20 · 人声 15 · 城市交通 14 · 机械电子 14 · 界面UI 14 · 悬疑氛围 9 (+ 声音设计技法 20 from `shot_techniques`)                                                                                                                                    | 186 in total.                                                                          |
| `slang` (265)                                 | 俗语库 → 已少用的网络用语 166 / 现行流行语 99 → by origin / era                                                                                                                                                                                                                                         |                                                                                        |
| `dialogues` (500)                             | 对话库 → 对话 500 → the package's 系统案例归类 → first genre                                                                                                                                                                                                                                            |                                                                                        |
| `cases` (250)                                 | 对话库 → 经典片段案例 250 → decade                                                                                                                                                                                                                                                                      | was a "view" of 对话库.                                                                |

Per library: 动作库 608 · 表情库 169 · 场景库 365 · 镜头库 353 · 光影库 157 · 服装库 1,794 · 道具库 228 · 声音库 186 · 俗语库 265 · 对话库 750 = **4,875** (+ 294 action breakdowns + 137 beats shown inside their actions = 5,306).
The complete tree with counts is in `M14_REFERENCE_LIBRARY_TAXONOMY_TREE.md` (also shipped as `TAXONOMY.md` in the package folder). Every derived value comes from the row's own data (its category, name, code, era, id); the mapping data is `scripts/reference-db/taxonomy.mjs`.

## 3. Phase 3 — software

### 3.1 Backend

- **Exactly ten libraries**: `REFERENCE_LIBRARY_IDS` no longer has `FACE`; `face_references` is a table of 服装库 (`catalog.ts`, label 造型参考).
- Reader (`reference-library.ts`): taxonomy-aware — `tree()` (one category tree per library, from `library_taxonomy` / `library_entries`; a plain v1.9 package falls back to one category per table), `listEntries()` (a library or one of its categories across tables, paged, keyword + structured filters), `facets(table, scope)` (counts inside the open category), `search()` (library filter by row), `get()` (adds library + category path). SQL still only names catalog identifiers, values bound; the taxonomy columns are never shown as "extra fields".
- Federation (`federation.ts`): `mergedTrees()` merges the user's Library Catalog categories into the package's by name path (the same name path = the same node); `listLibraryFederated()` lists a node: the user's own entries of that node first, then the package's, each tagged `builtin` / `local`, `readOnly`, `entryId`.
- IPC: two new channels `hairuibo:reflib:tree` and `hairuibo:reflib:entries` (strict request schemas: library ∈ the ten, category ≤ 3 levels); `facets` takes an optional category scope; contracts, registry, preload and parity tests updated.

### 3.2 UI — one structure for all ten libraries

- **Left column (U2)** — ONE category tree: `分类` → `全部` + the categories below the open one (package + own, merged, with entry counts); drilling down changes the title and the back label; back goes up one category, then to the 通用库/项目事实 choice, then to 数据库. (The old "内置资料库" table views and the separate directory of own categories are gone.)
- **Page (U3)** — the same for every library: breadcrumb → pills `全部 | 内置资料库 | 我的自建` → search box + the category's structured filters → count/page line → card grid → pager → detail dialog. Built-in cards carry `内置`, own cards `我的自建`; own entries sit in the same categories (creating an entry in a package-only category first creates the user's counterpart category with the same name/level).
- **服装库 → 造型库** replaces 人物脸参考 (home card, U2 row and page removed): 纯脸参考 / 整体造型 / 发型, with 类别 / 发型 / 造型风格 filters, the face-reference licence notice and the export guard unchanged.
- **场景库**: 室内场景 / 室外场景 → place groups for the 2D scene references; the 3D 作品地图 stays a project fact and is now linked from the 场景库 tree (`作品地图 · 3D 空间`, 项目事实; disabled without a project).
- **光影库 / 镜头库**: the product's seeded categories first, in order (布光方案, 光位方向, 光质, 明暗关系, 色彩与色温, 叙事光影, then 影视光影风格; 景别, 焦段, 运镜, 构图, 镜头目的, then 镜头技法). Empty seeded categories (焦段, 镜头目的) show a plain empty state.

### 3.3 UI bugs found by auditing all ten libraries in the live Electron app, and fixed

Audit: Playwright against the built app and the restructured package (screenshots + DOM measurements per library: root, 1st/2nd-level category, back, filter + clear, search, pills, detail).

| #   | Bug                                                                                                                                               | Fix                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Package browsed by table; secondary tables (案例, 打戏序列, 视觉风格, 镜头技法, 表情实例 …) were not categories.                                  | One category tree per library, backed by the taxonomy columns.                                                                        |
| 2   | Eleventh library 人物脸参考.                                                                                                                      | Moved into 服装库 → 造型库.                                                                                                           |
| 3   | Card heights differed from row to row (e.g. 动作库 root: 331 / 350 / 355 / 374 px; 声音库 157–213 px).                                            | `grid-auto-rows: 1fr` + 2-line title clamp: one height per page (e.g. 动作库 374, 声音库 388, 对话库 200, 俗语库 152).                |
| 4   | Long category chips pushed out of the card (9 cards overflowed on the 动作库 root: `持械格斗（UCF101·HMDB51 同类合并）`).                         | Card parts stretch to the card width, chips ellipsize with the full text as tooltip; 0 overflowing cards.                             |
| 5   | A filter chosen in one category stayed when another category was opened (the filter's table no longer applied).                                   | Category change starts keyword / filters / page over; the filter set follows the open category's table.                               |
| 6   | The source pill (我的自建) followed the author into another library and showed a blank grid.                                                      | Opening another library resets to 全部.                                                                                               |
| 7   | 通用服装库 row in U2 showed `0` while the home card said 1,794.                                                                                   | The group row counts own + package entries.                                                                                           |
| 8   | Awkward empty states ("暂不支持自建条目" for libraries that do allow own entries; blank grid for an empty category).                              | Specific messages: no own entries in this category / no content yet / no match, each with the same icon + text block.                 |
| 9   | Back / breadcrumb did not follow category depth (the breadcrumb showed library → group only; switching 服装 ↔ 造型库 went through the home page). | Breadcrumb has every category level and is clickable; U2 back goes up one category at a time; 服装 ↔ 造型库 are siblings in one tree. |
| 10  | Own entries had no place in the package's categories (own cards could not be filtered by category).                                               | Merged tree + counterpart category auto-created on 新增条目; the home count and the category count update at once.                    |
| 11  | 3D 作品地图 was reachable only through 通用/项目 choice with no hint from 场景库.                                                                 | Link row in the 场景库 tree (disabled without a project, with the reason as tooltip).                                                 |

Nothing found: broken thumbnails (0 broken images in all libraries; entries without a picture get the quiet placeholder), console errors (none), failed requests (none).

## 4. Verification

| Check                                                                    | Result                                                                                                                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRAGMA integrity_check` of the new database                             | `ok`; content-table row counts identical to the delivered package (all 20 tables); FTS total 4,367; every list row has `lib_key` and `cat_primary`.      |
| Package verification in the app (校验数据包)                             | 21 table counts equal `manifest.json`, SHA-256 equal, integrity ok.                                                                                      |
| `tsc --noEmit` desktop + ipc-contracts, eslint, prettier (touched files) | clean.                                                                                                                                                   |
| `packages/ipc-contracts` tests                                           | 74 passed.                                                                                                                                               |
| Reader / federation / handlers / real-package tests                      | 77 passed (real package via `HAIRUIBO_REFERENCE_LIBRARY_DIR`).                                                                                           |
| Renderer `Reference.test.tsx` (new tree/list behaviour)                  | 21 passed.                                                                                                                                               |
| Full desktop suite                                                       | all 281 test files pass, but **not in one single run** (see below).                                                                                      |
| Live app audit (Playwright)                                              | ten libraries, categories, filters, pills, search, detail, own entry in a package category, 服装 ↔ 造型库, 场景 → 作品地图 link: all as described above. |

## 5. Notes for the database team (not changes to the package contract)

1. The package is now **1.9.1** in the staging folder; a replacement delivery (v1.10) should bring the four columns, `library_taxonomy` and `library_entries` itself — the reader needs only that shape, the script documents it.
2. `scene` categories use the English place-name prefix; 5 rows have no matching group (其他场景) — a `place_group` column from the source would remove the heuristic.
3. 9 action sub-categories carry source-dataset noise (`（UCF101·HMDB51 同类合并）`); they are shown as delivered.
4. The software still never writes the package; only the script (run by the user with a backup) does.

## 6. Full desktop suite — how it was run, and what did not run cleanly

- `pnpm native:node` (the switch to the Node ABI for the database-backed tests) cannot run while the user's Electron app (started from this worktree for live testing) holds
  `better_sqlite3.node` (`EBUSY`); the native module was therefore **left on the Electron ABI, as it must be at the end**, and no switch was attempted again.
- A single `vitest run` over all 281 files did not finish in either runner: a worker process died (`Channel closed` after a V8 out-of-memory in the heavy 3D tests), so there is no summary line.
  Run in two parts instead:
  1. Plain Node (ABI 137): all files; the 58 files that need `better-sqlite3` fail there for the ABI only (the "native" tests, prompt/portfolio/reference services …).
  2. Those 58 files, under the Electron ABI (`ELECTRON_RUN_AS_NODE=1 electron vitest.mjs run …`, with `HAIRUIBO_REFERENCE_LIBRARY_DIR` = the staging package): **58 files, 494 tests passed**.
     The 3D host / PNG / packaging files fail only under the Electron runner (different zlib / timing; `previewHost*`, `png-height-decoder`, `package-desktop`) and pass under Node: **7 files, 170 tests passed**.
- Union: 280 of 281 files observed passing in these runs; the 281st, `AppShell.test.tsx`, was edited last (its `DatabaseProvider` mock gained `useDatabase`) and passed in its own run
  with the rest of `src/renderer/shell`. No test of this change is skipped or weakened; the `director-bridge` A07 failure noted in an earlier report is pre-existing and unrelated (not part of this suite).
- Not in this commit: the ≈130 other uncommitted files of this worktree (FACS / world-map work of other sessions) — untouched, unformatted, uncommitted.

## 7. Round 2 — five polish fixes (package 1.9.2)

The database side of this round is reported separately (a Desktop report: `资料库数据包改动报告_v1.9.2_20261109.md`). Summary:

| #   | Fix                                       | What was done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No grey placeholder on picture-less cards | A card shows a picture box only when the entry has a local picture (a broken file or a remote-only address also leaves no box): 声音库, 俗语库, 对话库 and picture-less rows are typography cards. The 2D 资料 page lost its line-art "参考图待接入" slots the same way.                                                                                                                                                                                                                                                                                                                                                                  |
| 2   | 表情库                                    | The 86 AUs have their own page (2D 资料, 86 cards: the 31 of the Global database + the package's 55 others) and are not in the category tree (`library_taxonomy.browsable = 0`, `pagedCount`). The tree is 静态表情 / 动态表情 (+ emotion sub-categories). 39 AUs are rendered with the production CF01 head (`scripts/reference-db/render-au-images.mjs`, the app's 3D 编辑 page, 100 %, one close-up camera). A peer **作品集表情** part (project part, UI-only; empty until the project has expressions) sits under the tree like 场景库's. 38 AUs have no picture at all (no runtime morph and no stored example) and are text cards. |
| 3   | No external image links                   | 57 光影 + 41 表情 Wikimedia pictures were downloaded into `images/` (WebP + thumbnails); the database points to local paths; no remote picture is left.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4   | U2 tree in place                          | One tree that never leaves the column: top-level categories stay, a click opens the category in U3 and unfolds its children under it (chevron folds / unfolds), several parents can stay open. Libraries with a project part open straight on their content (no 通用/项目 landing card); the 作品集 part is a peer section under the tree. U3 has a quick sub-category pill row (the category and its sub-categories, or its siblings at the last level) in step with the tree.                                                                                                                                                           |
| 5   | 对话库                                    | `projectPart = false`: no 《工作区》项目事实 row, no landing card — it opens on its 750 entries with the tree 对话 / 经典片段案例. (The Library Catalog registry still says `hasWorkGroups` for dialogues; the UI flag is separate so the backend contract is unchanged.)                                                                                                                                                                                                                                                                                                                                                                 |

Verification screenshots (live Electron app): `docs/m14/ui-round2-20261109/` (声音库, 对话库, in-place tree, 表情库, 静态/动态/作品集, 2D 资料 + AU detail, 光影库, the AU render contact sheet).
Tests: reader (hidden units, picture columns), real package (48 listed AU pictures, 110 local style pictures, 83 + 86 split), `Reference.test.tsx` (in-place tree, several open parents, sub pills, typography cards, 对话库, 表情库 作品集), `Database.test.tsx`, `AppShell.test.tsx` (stable provider mock).
Limits: the 作品集表情 part has no expressions of its own yet (the app's expression table has no project scope); AU51–AU58 pictures are camera angles of the same head, not deformations.

## 8. Round 3 — 数据库 › 作品集 shares the work registry (no new package version; the 数据库 package is untouched)

One work registry: a 作品 is the Story of the open Project (`t_story` + `t_work_link`), the registry the 写作台, 作品集 and 角色库 already share
(`WorkLinkService.create` is "the ONLY way a work is created"). The 数据库 does not keep a list of its own:

- **Listing:** every library with a 作品集 part (动作 表情 场景 镜头 光影 服装 道具 声音; 对话库 and 俗语库 have none) lists `listWorks` under 作品集, each work with its
  entry count for that library. A work made in the 写作台 / 角色库 / 作品集 shows up at once (the cross-module `structure-events` bus; the modules stay mounted).
- **新建作品 in the 数据库** (`+ 新建作品`, `hairuibo:workentry:bind-work`): the name is compared trimmed, spaces collapsed, NFKC, case-insensitive. The same name
  **binds the existing work** (toast "已关联到已有作品"), an unknown name creates it — empty like the 写作台's, or complete (locked category, bound 角色库 collection, 作品集 work)
  when a category is chosen in the dialog (a locked category of an existing work is never changed). A work made here is listed by the other modules at once
  (verified live: 角色库 / 作品集 counted it, 写作台 shows it with the bound collection).
- **Work-scoped entries:** new Project-database table `t_work_entry` (migration `m14_work_library_entry`; cascades with the project and the story; category = the name path of
  the 数据库 tree; fields as JSON; names unique per work / library / category). `WorkEntryService` + seven channels `hairuibo:workentry:*`
  (bind-work, list, counts, get, create, update, delete; write channels refused for a read-only project). This is what 表情库 › 作品集 was missing
  (the app's expression table has no project scope); it serves every library alike. Deleting a work deletes its entries; clone and export → import remap them
  (`story-project-lifecycle-contributor`, tested through the real lifecycle).
- **UI (native 数据库 pattern):** U2 under 作品集: `《作品》` rows with counts and a `+ 新建作品` row (plus 项目事实 for libraries that have them, and 场景库's 作品地图 row).
  U3 for a selected work: the standard heading, quick category pills, search, `+ 新增条目`, card grid, pager, empty state, and an entry page (autosave, delete);
  场景库 shows the work's **作品地图 · 3D** card beside its scene entries. Tests: native service/handler suite (7), renderer `WorkLibrary.test.tsx` (8), shell mock.

Notes: works without a category are not listed by 角色库 / 作品集 until the category is chosen (the existing registry rule, unchanged); entries of the dedicated libraries
(动作 表情 场景) are lightweight notes (AU composition / emotion context / prompt), not FACS authoring; the breadcrumb of an entry page says 「条目」.

## 9. Round 4 — 表情合集 removed; right-click delete verified in all four modules

- 表情库's left column has exactly three sections — FACS 系统, 通用表情分类, 作品集 — the legacy 表情合集 (默认合集 · 系统表情 20 / 用户表情) and its pages and state are gone
  (`ExpressionCollections.tsx` removed). Those 20 are the app's knowledge-pack expressions, not rows of the package: the package is unchanged (1.9.2). The user-entry
  lists leave out the system's own (OFFICIAL) expression entries (`LibraryEntryListQuery.excludeOfficial`).
- 删除作品…: the shared menu deletes for real in 写作台, 角色库, 作品集 and (since round 3) 数据库 — re-verified live against SQLite on the final build.

## 10. Round 5 — detail dialogs: picture left, facts right, 关闭 always on screen

`EntryDialog` (every library) and the 2D 资料 AU dialog share one layout (`Dialog` gains `bare` / `dismissible`; `MediaViewer`; class `detail-dialog`): an entry with a
picture has the picture column on the left (one picture sized to the column and the window, caption, thumbnails to switch slots / the three frames of a dynamic expression) and
the title, English subtitle, tags, facts and provenance on the right — only the right column scrolls. The dialog is capped at `min(85vh, 860px)` with the footer pinned, so
关闭 is on screen when the dialog opens (measured live at 1480×940 and 1280×640); × (top right), Esc and a click on the backdrop close it too. Entries without a picture
(声音库, 对话库, 俗语库, …) keep a full-width text layout with no empty media column.
