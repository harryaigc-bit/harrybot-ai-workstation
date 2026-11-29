# M14 — 作品简介 unification and poster thumbnails (batch of 2026-10-28, part 3)

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only).

## Item 1 — the lock notice row and the 在写作台修改 button

The row "作品简介来自写作台，在写作台的故事页修改。" (lock icon) is gone. 在写作台修改 is kept at the far right of the
完整简介 row, **above** the 中文 / English switch (measured in the real window: button bottom ≤ switch top, both
right edges equal to the row's right edge). After the unification the page is editable in the 作品集 too, so the button
is no longer the way to edit; it stays only as the user asked, as a jump to the same page in the 写作台 (it now opens the
**作品简介** tab of that work; before, the shared jump always opened 大纲). In the 写作台 itself the button is not shown:
it would point at the page the author is already on.

## Item 2 — one 作品简介 page

**Finding.** Both pages already read the same stored data (the Story's columns and its profile); only the two UIs had
diverged. So no data migration was needed and none was done — nothing stored moves or is rewritten, and just opening
the page writes nothing (tested).

**Result.** One component, `work-intro/WorkIntroPage.tsx`, mounted by both entrances through thin adapters
(`writing-desk/WorkIntroTab.tsx`, `portfolio/overview/IntroPane.tsx`). The old `StoryTab.tsx` is deleted. Layout: the
poster on the left; to its right 作品名, (English, 无存储), 类型 / 题材, 基调, 目标集数, 总时长（分钟）, 目标观众, (状态,
无存储), Logline, 主题, 核心冲突; below, 完整简介 with the 故事梗概. The writing desk tab is renamed 故事 → 作品简介 (its
internal id stays `story`: it is part of the saved device workspace state).

**Single source of truth.** Each entrance supplies only its save indicator and its `renameWork`; reads and writes are
the same calls on the same records. What one entrance saves is announced (`work-intro/events.ts`, plus the existing work
event for renames) and the other re-reads it, with no reload: verified in the real app both ways (a field, a profile
field and a rename).

Kept as before: the design's English title, 状态 and the English toggle have no storage and stay marked as unavailable;
the 作品集 save indicator now follows this page's saves while its tab is open.

## Item 3 — poster thumbnails in the 写作台

**Diagnosis.** The poster is stored as an Asset attached to the work's Story (previous batch), but the writing desk's
list and header drew only `firstChar(title)` on a tinted square: nothing ever asked for the poster. Now
`work-intro/WorkCover.tsx` draws the poster for the list rows and the selected work's header and falls back to the
centred letter (measured offset ≈ 0) for works without one or when the read fails.

**A real bug found on the way.** After a restart several thumbnails stayed as letters: the work list asks for every
poster at once, the main process allows only two concurrent version reads and refuses the rest, and the first version
of the hook swallowed the refusal. Poster reads now go through one queue and are cached by (immutable) Asset version, so
a picture shared by several works is read once. A poster uploaded in either entrance updates the covers at once.

## Tests

Node ABI: desktop 258 files / 2596 tests pass; typecheck and ESLint clean. New: `work-intro/WorkIntro.test.tsx` (both
entrances mounted together: same fields, saves and renames in both directions, existing content intact and nothing
written on open, poster in both, serial cover reads); unified-page tests in `Overview.test.tsx`; poster covers in
`WritingDesk.test.tsx`; the jump tab. Old tests changed because behaviour changed on purpose: tab label, the
read-only-mirror test, the old 故事 page lead text. Real Electron: `scripts/m14/work-intro-smoke.mjs` and the earlier
`ui-fixes-smoke.mjs` pass with 0 page / console / fatal errors; screenshots `.tmp/m14/screenshots/intro-*.png`.

(One run of the full suite right after an ABI switch showed a burst of native-database failures; it was the switch not
having settled, and the rerun was clean.)
