# M14 — merged UI fixes (batch of 2026-10-29)

Branch `integration/m14`. Not pushed, not merged to `main`, not tagged. Real user data untouched (isolated runtime only).

## Item 1 — 角色库 first screen

创意广告 is removed; the order is now 通用角色库（全局）, 电影台, 短剧台. (Measured in the real app: exactly three rows.)

## Item 2 — 作品集: right-click 删除作品

**What the framework actually says (checked first).** The rule the user remembered is only partly written down:

- A work the 作品集 holds is refused by the raw `story-delete` (`WORK_IN_PORTFOLIO`) so its production history is not
  orphaned (docs/m14/M14_MERGE_BATCH_20261026_REPORT.md §15; `assertWorkNotInPortfolio`).
- A 角色库 合集 is deleted only when empty; deleting a bound empty collection keeps the work (existing native test).
- Removing a 幕 / 集 uses a warning dialog and **archives** production history instead of destroying it.
- The repository refuses to drop stored production works at all ("must be archived, never removed"), except that an
  empty division "carries no history" and may go.
  No document defines "delete a work and its bound collection together". So the bound deletion is new, built to follow
  those principles.

**What I implemented.** `hairuibo:work:delete-check` (read) and `hairuibo:work:delete` (write, needs
`acknowledgeImpact`), `WorkLinkService.assessDelete / deleteWork`. One transaction removes the Story (with its 幕 / 集 /
场 and script), the 作品集 entry (and its divisions), the link and the bound 角色库合集, then reads back that nothing of
the work is left; any failure rolls everything back. The right-click menu of a work row offers 删除作品…; it first
checks, shows a warning that lists exactly what goes (the 幕 / 集 and 场 counts, the 作品集 entry, the collection) and
"删除后无法恢复", and deletes only on confirmation. The 写作台 and the 角色库 re-read their lists at once.

**Protections kept (the framework's own rule).** The work is NOT deletable while (a) the 作品集 holds production content for
it (segments, shots, bindings …) — production history is never discarded; or (b) its collection still holds characters.
The dialog then names the reasons (and points to 复制为独立副本 → 通用角色库 for characters). To make (a) coherent the
history guard got one precise exception in the same spirit as the existing empty-division one: a work that is only a
name and empty divisions carries no history and may be removed; a work with any content is still protected (tested).

**Limits.** A work kept in another internal project (the "其他作品" rows) cannot be deleted from here (its menu says to open
its project first); only one project exists in the user's data. The 角色库's own 删除合集 is unchanged (still keeps the
work). The Story is really deleted (the Story Engine's delete), not soft-deleted, hence the "无法恢复" wording.

## Item 3 — 作品简介 proportions

Logline is removed from both entrances (its stored value is untouched and nothing writes it). The poster is 320px wide
(was 240); the right-hand cells are at most 220px (were half the page). 在写作台修改 left the 完整简介 row: it closes the
right-hand column, so its bottom edge is the poster's bottom edge (measured: 594 = 594). The 写作台 shows the same page
without that button.

## Item 4 — work rows

作品集 and 角色库 work / 合集 rows use the 写作台 row form: a thumbnail square (the poster when the work has one, else the
centred letter) plus the name — no folder icon, count, arrow or 电影 / 短剧 label. The 角色库 rows show the bound work's
poster; a 合集 without a work and works of other projects get the letter tile. The cover and row styles moved out of the
写作台 stylesheet into the shared `work-intro` module.

## Item 5 — U1 reorder

Long-press (≈ 0.35s) a module and drag it up or down: the tile follows the pointer, a line shows where it lands, the order
is kept on release (device-local) and survives a restart. 总设置 is outside the reorderable group and stays at the bottom.
The native link drag is switched off for every module (`draggable=false`, `dragstart` prevented): in the real window a
long press and a full drag produced zero `dragstart` events. A bare long press changes nothing and counts as one click;
moving before the long press elapses is an ordinary gesture. Keyboard: Alt + ↑ / ↓ on a focused module.

## Tests

Node ABI: desktop 259 files / 2617 tests; `@hairuibo/portfolio-production` 100/100 (new: bound deletion, each blocker,
rollback, unlocked work, project isolation); `@hairuibo/ipc-contracts` 73/73; `@hairuibo/error-codes` 10/10; typecheck and
ESLint clean. New renderer tests: first screen and row form (角色库), row form + delete flow (作品集), U1 reorder
(`U1Nav.test.tsx`), intro layout / no Logline. Old tests changed on purpose: the 功能 list order and index-based
selectors, the 作品简介 button placement and Logline assertions. Real Electron: `scripts/m14/merged-fixes-smoke.mjs` (all
five items) passes with 0 page / console / fatal errors; screenshots `.tmp/m14/screenshots/merged-*.png`.
Not run: the older milestone smokes and the full multi-package regression.
