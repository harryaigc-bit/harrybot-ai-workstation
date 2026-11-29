# M14 — Reference library: the delivered database package v1.9, read-only, in the ONE set of libraries

> **Superseded in part (2026-11-09).** The directive "Restore the original 10-library architecture" removed the eleventh library 人物脸参考 (now 服装库 → 造型库),
> replaced the per-table "内置资料库" views by one category tree per library, and — with authorisation — restructured the staging copy of the database
> (package 1.9.1, taxonomy columns). Read `M14_REFERENCE_LIBRARY_TAXONOMY_REPORT.md` for the current state; this report describes the first integration.

Branch `integration/m14`. Not pushed, not merged, not tagged.

**The delivered package was never modified.** It was merged from its 7 parts, checked against the size and SHA-256 in `合并说明.txt`,
unpacked once into a staging directory (outside the repository), and only read after that. See "Proof the package is untouched".

## Storage: two databases under the hood (kept)

`database.db` of the package is **not** the app's own database. The app keeps its own Global database at
`<userData>/data/database.db` (42 `t_*` tables). PLACEMENT.md / UPDATE.md say to unpack the package over "the existing `database.db`":
done literally, that would have **overwritten the app's own Global database**. So the package is read from a directory of its own:

1. `HAIRUIBO_REFERENCE_LIBRARY_DIR` (environment), else
2. the directory chosen in the app (数据库 → 资料库设置 → 选择资料库目录; saved in `<userData>/reference-library.json`), else
3. `<userData>/reference-library` (default, empty until a package is put there).

A `database.db` that is the app's own (has `t_database_entry` and none of the package's tables) is refused as a package. Whole-package
replacement works as delivered: the file signature of `database.db` is compared on every read, so a replaced package is read again without a restart.

## The UI: ONE set of libraries (corrected)

The first version put a second "资料库（只读）" wall of library cards next to the app's own ten. That is gone. The 数据库 module has exactly
**the ten libraries and 人物脸参考**, in one list (U2 and the home cards), and every one of the package's 20 tables sits inside one of them:

| Library    | Package views inside it                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| 动作库     | 动作 (585) · 打戏序列 (23) · 动作衔接 (0) · 序列明细 (0); each action also shows its breakdown (294) and beat table (137) |
| 表情库     | AU 条目 (86) · 表情实例（静态）(56) · 表情实例（动态）(27)                                                                |
| 场景库     | 场景 (365)                                                                                                                |
| 镜头库     | 镜头 (120) · 镜头技法 (300)                                                                                               |
| 光影库     | 视觉风格 (110)                                                                                                            |
| 服装库     | 服装 (295)                                                                                                                |
| 道具库     | 道具 (228)                                                                                                                |
| 声音库     | 音效 (166)                                                                                                                |
| 俗语库     | 俗语 (265)                                                                                                                |
| 对话库     | 对话 (500) · 案例 (250)                                                                                                   |
| 人物脸参考 | 人物脸参考 (1,499) — backed by the package alone                                                                          |

(视觉风格 sits in 光影库 and 案例 in 对话库 — "DialogueCase" cases — so no second taxonomy is needed. The view counts add to 4,875; with the 294
breakdowns and 137 beats shown inside the actions that is the package's 5,306.)

- **Opening a library shows the package's content at once.** At the root of a library's own part the list is the unified one, with a pill
  **全部 | 内置资料库 | 我的自建**, `全部` by default. `我的自建` is the library's own directory exactly as before (categories, 新增条目, project facts
  stay where they were). Without a package a library is exactly what it was (no pills).
- **Every entry says where it comes from**: `内置` (package, `readOnly`, no edit / delete — it opens in a read-only dialog) or `我的自建`
  (opens in the existing entry page, editable as before).
- **The package's views** are listed under 内置资料库 in the U2 column of the library; structured filters (from the data), keyword search, paging,
  multi-image slots, frames, licence footers and the face-reference notice are all inside these library views.
- **The package status is one line** on the 数据库 home (`资料库 v1.9 · 共 5,306 条`, 资料库设置, and a cross-library search box). 选择资料库目录 /
  恢复默认目录 / 重新读取 / 校验数据包 are in the 资料库设置 dialog.

## Backend federation

`federation.ts` merges the user's own entries (Library Catalog of the app database) with the package's into one normalized, paged list:
the user's own first, then the package's. Each entry is tagged `source: 'builtin' | 'local'`, `readOnly`, `entryId`. The user's own entries
appear in a library's first view only, and not when a structured filter is set (those columns exist only in the package); 人物脸参考 is
package-only. The package is only ever read; the local entries come through a port.

## What the reader does (unchanged by the correction)

- Read-only by construction (`readonly` + `PRAGMA query_only`), by column name through a catalog, columns the package lacks are left out and
  newly appended ones are shown as plain fields; SQL names only from the catalog, values bound.
- Thumbnail first, full image on the detail, lazy; `/^https?:\/\//i` splits local files (served through the read-only `hairuibo-reflib://`
  protocol, `images/` only) from remote links (opened in the browser — the app loads nothing remote); missing clay renders skipped silently;
  empty tables show their own empty state.
- FTS5 `search_index` for the 10 indexed tables (phrases quoted); 1–2 character words use LIKE; non-indexed tables LIKE on their own columns.
- Long text only with the detail, `white-space: pre-wrap`; provenance in small print; face-reference notice and `export-guard.ts`.
- Verification: `PRAGMA integrity_check`, every row count of `manifest.json`, `database.db` SHA-256, the `search_index` total.

## Behavioral proof (real Electron app, real package, throw-away app-data directory)

| Check                             | Result                                                                                                                                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home                              | one set of 11 cards and 11 U2 rows: 动作库, 表情库, 场景库, 镜头库, 光影库, 服装库, 道具库, 声音库, 俗语库, 对话库, 人物脸参考; 0 library cards of a second portal; one status line `资料库 v1.9 · 共 5,306 条` |
| Card counts                       | 608 · 169 · 365 · 420 · 110 · 295 · 228 · 166 · 265 · 750 · 1,499 (sum 4,875 + 294 breakdowns + 137 beats = 5,306)                                                                                              |
| 动作库                            | pills 全部 / 内置资料库 / 我的自建 (全部 selected); `共 585 条，第 1 / 13 页`; all cards `builtin`; 4 views; 4 filters; search `太极拳` 52; filter 中华武术 51; detail has no input / textarea / delete         |
| 表情库                            | views AU 86 · 静态 56 · 动态 27; a dynamic entry shows 起始 / 转折 / 终点, 3 images loaded                                                                                                                      |
| 场景库                            | 365, filters 室内 / 室外 · 灯光 · 时间 · 天气 · 国家; filter 灯光 → 204                                                                                                                                         |
| 镜头库                            | 镜头 120 · 镜头技法 300                                                                                                                                                                                         |
| 光影库                            | 视觉风格 110, 36 remote links on the first page, local thumbnails                                                                                                                                               |
| 服装库                            | 295; filters 大类 · 高奢档次 · 形制; detail slots 穿着图 / 平面线稿 / 平面参考图; pills: 我的自建 shows the library's own directory, 内置资料库 295                                                             |
| 道具库 / 声音库 / 俗语库 / 对话库 | 228 / 166 / 265 / 500 (+ 案例 250); a sound's Freesound page is a `_blank` link                                                                                                                                 |
| 人物脸参考                        | 1,499 over 32 pages, no pills, 3 filters, 0 broken images                                                                                                                                                       |
| Search `短发`                     | 735 (like mode): 案例 8 · 人物脸参考 727                                                                                                                                                                        |
| 校验数据包                        | integrity ok, 20 table counts equal `manifest.json`, SHA-256 equal                                                                                                                                              |
| Console / failed requests         | none                                                                                                                                                                                                            |

## Proof the package is untouched

- `database.db` SHA-256 `70bce530…00c1` — identical to `manifest.json`; the unpacked tree has the same 5,199 files / 5,713,073,920 bytes, none newer than the packaging time, no journal files.
- The real-package test snapshots SHA-256 and mtime of `database.db` and `manifest.json` before and after, and tries (and fails) to write.
- The 7 original parts in Downloads were only read; no package file is in the repository.

## Tests

`reference-library.test.ts` (27), `reference-library.real.test.ts` (12, runs with `HAIRUIBO_REFERENCE_LIBRARY_DIR`), `federation.test.ts` (8),
`host.test.ts` (5), `export-guard.test.ts` (2), `reference-library-handlers.test.ts` (6), `Reference.test.tsx` (17) and the unchanged 数据库
tests (38).

## For the database team (packaging suggestions, nothing here changes the package)

1. **Name the file so it cannot replace an app database.** PLACEMENT.md says to unpack over the existing `database.db` in the software data directory; this app already has its own
   `database.db` there. A distinct name or folder (e.g. `reference-library/hairuibo-reference.db`) and an explicit "never unpack into the app data root" would remove the risk. UPDATE.md also says no software
   code change is needed; reading it needed a new reader, IPC and UI.
2. **Version the documents with the package.** PLACEMENT.md still describes v1.8; INTEGRATION_REQUIREMENTS.md says v1.8, a 5,637,498,746-byte zip and a ~9.1 MB `database.db` (v1.9 is 27.6 MB); MANIFEST.md §1
   says "合计 3,807 行" while `manifest.json` says 5,306.
3. **Split the face references.** `images/face_refs/` is 4.86 GB of a 5.7 GB package and is the part that may not be redistributed. A base package (database + other images + the 22 MB of thumbnails) and an optional
   `face_refs` package would make the common update small. Please also say whether the thumbnails of face references are covered by the non-redistribution request (the app treats them as covered).
4. **Per-file hashes for images** in `manifest.json` (only `database.db` has one).
5. **One convention for picture columns.** `visual_styles.reference_image` is half URLs, half paths; `expressions.image_url` is a URL while the others are `*_path`.
6. **Make `thumb_path` complete** (costumes 24/295, props 105/228, styles 3/110).
7. **`clay_image_path`**: 40 rows point at files that are intentionally not shipped; NULL in the shipped database would save a file check per row.
8. **FTS coverage.** `search_index` holds 10 of the 18 list tables and, being trigram, nothing under 3 characters; a bigram index (or all tables in one) would remove the LIKE fallback.
9. **Empty string vs NULL**: `face_references.style_zh` uses `''` for "none"; other columns use NULL.
10. The zip contains two empty directories (`images/cases`, `images/expressions`).

## In-app checks

1. 数据库 home: eleven libraries in one list (the ten and 人物脸参考), one status line under the title. If the package is missing, click 资料库设置 → 选择资料库目录 and choose the unpacked package folder
   (the one with `database.db`), e.g. `D:\hairuibo-db-staging\v1.9`; 校验数据包 in the same dialog must say 校验通过.
2. Click **动作库**: its package entries are there at once (全部 | 内置资料库 | 我的自建), with the filters, search and a detail that cannot be edited. Same for 表情库 (AU / 静态 / 动态 under 内置资料库 in the left column),
   场景库 / 服装库 / 道具库 / 声音库 (open 通用…库 first), 镜头库, 光影库, 俗语库, 对话库 (对话 and 案例).
3. **服装库** detail: three labelled pictures. **表情库 → 表情实例（动态）** detail: three frames in order. **人物脸参考**: thumbnails, filters, full image with the licence and the notice.
4. Create an entry of your own in a library: it appears first in 全部 marked 我的自建 and opens in the usual editable page.
