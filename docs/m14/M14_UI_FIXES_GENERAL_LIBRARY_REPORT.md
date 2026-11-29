# M14 — UI fixes and the 通用角色库 (batch of 2026-10-28)

Branch `integration/m14`. Items 2–4 are commit `a70a7d6`; item 1 is the commit after it. Nothing was pushed, merged to
`main` or tagged. Real user data was not touched: every runtime check used an isolated copy under `.tmp`.

## Item 1 — 通用角色库 (general character library)

**Prior design search.** Searched the code, the migrations, `docs/` and the frozen `workstation.html` for a general /
universal character library: there is none. The nearest existing structure is the database module's 通用库 (Global
template) / 作品 (Project fact) pattern for the ten libraries; the 通用角色库 follows its idea (a global store, a
作品 gets its own independent copy) but characters needed their own store, because the Character Engine, the Asset
Engine and the five tabs only work on a project-schema database.

**Data layer.** A global store beside the Global database: `<app data>/general-library/project.db`, created on first
use (`general-library.ts`). It has the schema of a 作品 (characters, states, profile, action links, timeline, assets), one
`t_project` row (`general-character-library`) and one 合集 (`通用角色`). It is **not inside `database.db`** and not one of
the ten libraries' tables: those tables belong to the Global database engine, the character page does not run on them.
It is never registered as a project (verified: absent from the 作品 list).

**How it is served.** The Renderer addresses it with the reserved id in `projectId` on the character and asset channels
it already uses. The IPC boundary enters an async scope for such a request, and `getSharedProjectSession()` answers its
three accessors from the general store inside that scope (`general-library.ts`, `project-session-access.ts`,
`legacy-ipc-boundary.ts`, `asset-file-handlers.ts`, `project-scoped-ipc.ts`). Only `hairuibo:character:*` and
`hairuibo:asset:*` are served; every other channel still refuses the id. No handler body changed; every other request
sees the open 作品 exactly as before.

**Presentation.** A third row "通用角色库 · 全局" in the 角色库 功能 list. It opens straight on the character page
(添加角色 + list; no 功能 / 合集 levels, no act UI). The character page is the same code as a 作品's: five tabs,
复制为独立副本, 一键同步, plus 导入到作品. The overview text says it belongs to no 作品.

**复制为独立副本.** From a 作品 the copy is saved into the 通用角色库 (previously it made a copy inside the same 合集;
inside the 通用角色库 it still makes a copy beside the original). **导入到作品** (general character page) copies a general
character into a chosen 合集 of the open 作品. Both are independent copies (`general-transfer.ts`): same name (or the
next free "名称 副本"), role, aliases and every state's 基础资料 and 动作联动. A copy that cannot be finished is removed
again.

**Limits (say so rather than hide them).**

- A copy carries the character and its states, as 复制为独立副本 always did. It does **not** carry 角色资产 pictures, the
  角色时间线 or 表情联动; those stay with the original. (A general character can have its own pictures and links.)
- The copy is made through the existing channels, so it is not one database transaction (two databases); a failed copy
  is cleaned up by deleting what it made.
- 表情联动 uses the Global database keyed by character id; the tab renders for a general character without error, but
  binding an expression to a general character was not exercised.
- The 作品's own 角色库 pages, bindings, rename sync and lock rule are unchanged.

## Item 2 — 数据库 › 表情库 › 2D 资料

Integrated the designed page (`FacsReferencePage.tsx`, `au-reference.css`): header "AU 资料 N 个动作单元", search
"搜索 AU 编号或名称", 全部 AU / 按面部分区, AU cards (reference-image slot "参考图待接入", Chinese name, region tag,
description), card detail dialog. The AU facts stay the Global database's; the Chinese text is display text
(`au-reference-zh.ts`): the 14 AUs of the design use the design's own text, the other 17 of the 31 stored units have a
Chinese name, region and one-line description translated from the stored English description (no design text exists for
them), and AU21 gets an extra region 颈部. A unit not in the table keeps its English name. The real database holds **31**
units, so the header says 31 (the design shows 14).

**表情合集.** "此分类下暂无条目" was a **missing integration, not a selection problem**: that area only listed generic
library entries, of which there are none, while the system expressions live in the FACS knowledge pack and the user's
own in the expression table. It now lists 默认合集 · 系统表情 (20 in the real pack; the design shows 6) and 用户表情,
with counts, and both open as card pages (a card opens the expression in 3D 编辑).

## Item 3 — U3 header and avatar

Both were CSS leaks from other pages into the one bundled stylesheet: the prompt page's bare `.top`
(`min-height: 232px`) made the header 268px, and the portfolio legend's bare `.lg` (`display: inline-flex`) replaced
`.av`'s grid centring, so the letter sat at the left. Both rules are now scoped to their own container
(`prompt-design.css`, `portfolio-overview.css`); a guard test (`styles/css-scope.test.ts`) fails if a bare `.top` /
`.lg` returns. Measured in the real window: header 268px → **100px** (the design's 22 + 64 + 14), letter offset from the
circle's centre ≤ 0.35px.

## Item 4 — 作品简介 poster

Not broken: it was never implemented. The box was a `disabled` button ("当前版本没有这项资料的存储"). It now imports a
picture through the main process' own image-only file dialog (new optional `accept: 'IMAGE'` on `asset:import`),
attaches the Asset to the work's Story with role POSTER, and shows it from the exact version bytes. Choosing a picture
that is already a project Asset reuses it. Verified in the real app: upload, display, and still there after a restart.

## Tests

Node ABI: desktop 257 files / 2583 tests, `@hairuibo/ipc-contracts` 73/73, typecheck and ESLint clean, Prettier clean.
New: `general-library.native.test.ts` (7, real databases), `GeneralLibrary.test.tsx`, poster tests in
`Overview.test.tsx`, AU / collection tests in `Database.test.tsx`, `css-scope.test.ts`, an image-only dialog case in
`asset-file-handlers.native.test.ts`. Old tests changed because behaviour changed on purpose: the 功能 list has a third
row; 复制为独立副本 from a 作品 saves into the 通用角色库; the poster box is enabled.

Real Electron (built app, isolated data): `scripts/m14/ui-fixes-smoke.mjs` (items 2–4) and
`scripts/m14/general-library-smoke.mjs` (item 1) pass with 0 page / console / fatal errors; screenshots in
`.tmp/m14/screenshots/uifix-*.png` and `general-*.png`.

Not run: the older milestone smokes; the full multi-package turbo regression.
