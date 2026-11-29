# Character profile cards and editor

## Design and implementation plan

The user requested cards and popup editing for the character library's basic profile, followed by opening the updated application. This is a renderer-only change using existing React, dialog, field definitions, validation, and character-save APIs. No dependencies or database changes.

Use seven cards for the seven existing sections and preserve all 33 fields. Display compact saved values on the cards; open the corresponding section in a dialog. The dialog has explicit Save and Cancel controls, validates before writes, retains a failed draft for retry, and closes only after successful writes. Read-only projects permit viewing without editing. Changing character/state must not carry a previous draft into the new character. Keep story relationships and timeline records available. Do not add explanatory section subtitles.

Alternatives: retaining all inline inputs would not provide the requested card/popup interaction; individual popups for each of the 33 fields would require excessive opening and closing. Use one popup per existing section.

- [x] Adapt existing character-profile tests to card navigation and explicit dialog saving; add cancel, retry, and character-isolation coverage. Observe the new interaction fail before implementation.
- [x] Replace the long inline form in `tabs/BaseTab.tsx` with cards and a section editor; add scoped styles in `characters.css`. Preserve previous subtitle removals.
- [x] Run character tests, renderer suite, desktop typecheck, lint, renderer build, and isolated Electron checks at normal and narrow widths. Verify saved changes after reopening.
- [x] Commit the scoped changes and open the updated source review program, as authorized in this request. Ask about the requested push destination: this checkout has no Git remote.

## Delivery

Implementation commit: **`7a08441`**, `feat(desktop): edit character profiles in card dialogs`, branch `integration/m14`. No GitHub push, merge, or tag. The checkout has no Git remote; the accessible connected repositories did not include a software-source repository. An asynchronous question about whether "push" means local update or GitHub publication remains unanswered. The local update and application launch were completed without waiting on that distinction.

The source review application was opened on its existing profile, process **22328**, CDP port **9340**. It displays **韩立 → 基础资料**, **7 cards**, and loads the verified renderer asset `main-B1YDfGPW.js`. The prior source review window was already closed. No user character data was changed for verification. The installed executable/installer was not replaced.

## Files

- `apps/desktop/src/renderer/characters/tabs/BaseTab.tsx`: seven summary cards and section-specific draft dialogs using existing read/validate/save functions. Explicit Save and Cancel; read-only viewing; errors keep the draft open. Editor instances reset for both character/state and section changes.
- `apps/desktop/src/renderer/characters/characters.css`: card grid, compact saved-value previews, responsive layout, scrollable editor body with visible footer, and validation styling.
- `apps/desktop/src/renderer/characters/CharacterBase.test.tsx`: adapt prior inline/autosave tests to the new interaction; add cancellation, retry, stale-section isolation and keyboard coverage.
- `apps/desktop/src/renderer/shell/Dialog.tsx` and `Dialog.test.tsx`: keep keyboard focus in the dialog; only the topmost modal handles Tab/Escape, preserving nested confirmations and returning focus to the opener.
- `apps/desktop/src/renderer/characters/profile-sections.ts`: include the previously requested removal of explanatory section subtitles.
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`, `ExpressionTab.tsx`, `MovementTab.tsx`, `TimelineTab.tsx`: preserve and commit the earlier removal of redundant page headings/subtitles. No other functionality changed in those tabs.
- This delivery document and the three screenshots under `docs/m14/assets/character-profile-*.png`.

## Verification and limits

- Before: **33 inline inputs** across a long page; the new card-navigation regression failed because there were no cards. After: **7 cards**, **0 inline inputs**, and **33 fields** accessible in their corresponding dialogs (**6 / 8 / 5 / 6 / 4 / 3 / 1**).
- Profile interaction tests: **16/16 passed**. Nested-dialog regression: **1/1 passed**. The draft-isolation, focus and nested-confirmation regressions were each observed failing before their corresponding changes.
- Complete renderer run before the final keyboard refinements: **162 files / 1,897 tests passed**, **413.99 s**. After the final production changes, all non-FACS renderer tests passed again: **134 files / 1,560 tests**, **62.96 s**. FACS UI checks were also repeated; the three unchanged geometry-heavy suites were not repeated after the modal-only adjustment.
- Final FACS UI check: **25 files / 245 tests passed** initially; the remaining **15 tests** could not start because that command omitted the existing test-only Node SQLite binding and encountered Electron ABI **130** versus Node ABI **137**. Re-running just that suite with the existing binding passed **15/15**, **10.16 s**, leaving no skipped tests in the checked FACS UI set. The production Electron native binary was not rebuilt or replaced.
- Desktop typecheck, lint of every changed TS/TSX file, renderer build (**8.62 s**), `git diff --check`, and the repository-wide Prettier commit hook passed. Existing duplicate `testTimeout`, React test and large-chunk warnings remain.
- Actual Electron checks used a separate test profile and test character **林见月**. At **1440×1000**, all seven editors opened with the expected field counts. Cancelling a height change retained **168 cm**; saving **170 cm** survived a renderer reload. At **960×760**, the card grid used one column, had **no horizontal overflow**, and the editor fit within the viewport. Actual Tab wrapping passed. **0 renderer page errors**, **0 model-generation calls**.
- Save uses existing per-field APIs. If a later field write fails, earlier successful writes remain; the dialog retains its draft for retry. No new batch transaction or schema was introduced.

Evidence logs and scripts are local under `.tmp/m14/profile-cards-*`, `.tmp/m14/verify-profile-cards.cjs`, and `.tmp/m14/open-profile-cards-review.cjs`; temporary test data was not committed.

## In-app review

The updated source program is already open. In the character library, select 基础资料, click any card, and review the popup. Change a value and Cancel to discard the draft; reopen, change and Save to update its card. Check 外貌 and 服装 at the current window size, scroll to 性格/语言/行为/故事, and confirm that all existing information is reachable. Escape should close an idle popup and return focus to its card.

Visual approval remains the user's verdict.
