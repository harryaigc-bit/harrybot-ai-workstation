# Related character asset cards

## Design and plan

The user wants default clothing/item image areas under the four-view sheet, with Add creating a card. Use two default empty cards (clothing and item); click a card to import an image. Add directly creates an empty image card with an inline type selector. Keep existing images, preview, duplicate handling and read-only guards. No explanatory subtitles.

Persist card descriptors in the existing character-state metadata through the existing state API, preserving other metadata. Keep image bindings in the existing asset-reference engine. Reading an old character must not write data; old image references populate appropriate default cards or additional cards. Empty cards survive reopening. Adding/deleting cards must not delete asset files or modify another character. Avoid a new table, migration, dependency or browser-only layout store.

- [x] Adapt existing asset tests to direct card import and add card creation/persistence, metadata preservation, per-card replacement and character isolation checks; observe failures first.
- [x] Reuse the asset-import hook, returning the attachment identity so each card points to its exact reference. Implement card rendering and metadata persistence in a focused component; simplify the parent assets page.
- [x] Run affected renderer tests, typecheck, lint, build and actual isolated Electron save/reload checks. Review scoped changes and commit locally.
- [x] Open the updated source program directly after verification; retain the original user profile/window proportions and leave paid APIs untouched.

## Delivery

The local implementation commit introduces this report on `integration/m14`; identify it with `git log --oneline -- docs/m14/M14_RELATED_ASSET_CARDS_20261115.md`. No push, merge or tag; no remote is configured. The unrelated Gemini delivery document remains outside this change. No files were renamed, moved or deleted; no schema, backend, API, credential or dependency changes.

- `apps/desktop/src/renderer/characters/RelatedAssetCards.tsx`: default clothing/item cards; Add creates an empty image card. An empty card's native selector offers clothing, item, accessory and image types. Import, preview, replace and delete operate on the exact card/reference. Empty cards and their types persist in `CharacterState.metadata.relatedAssetCards`, preserving unrelated metadata. Existing image references populate defaults/additional cards without writes on page load. Generated/legacy view cards remain derived from references rather than turning into empty slots when the master sheet appears.
- `apps/desktop/src/renderer/characters/use-state-assets.ts`: return the actual attachment identity from existing import/assign operations. Related-card imports append first; replacement saves the new binding before detaching only the selected old reference. Duplicate handling and cancelled imports remain in the existing hook.
- `apps/desktop/src/renderer/characters/CharacterAvatarDialog.tsx`: accept the hook's attachment return value while preserving cancel/default/avatar behavior.
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`: delegate the related-assets section to the card component; remove the Add-type menu and per-image ellipsis controls from that section. Keep the four-view sheet and generator unchanged.
- `apps/desktop/src/renderer/characters/character-assets.css`: empty-card import targets, native type selector and compact direct replace/delete buttons; existing image previews and grid remain.
- `apps/desktop/src/renderer/characters/CharacterTabs.test.tsx`: adapt previous import/removal tests and cover empty-card persistence/deletion, unrelated metadata, character isolation, sibling replacement, stale-save conflict and overlapping saves across tab remounts.

An independent review identified overlapping local metadata writes. Saves now serialize the full read/compare/write sequence per project/state across tab remounts and reject changed card settings rather than overwrite them. A regression first observed **2 writes instead of 1**, then passed with one write and the conflict shown. This is local renderer ordering and change detection; the existing metadata API does not provide a cross-process compare-and-swap transaction. The final scoped review reported no remaining actionable findings.

## Verification

- Initial revised asset tests: **6 failed / 15 passed** against the old menu-based UI. Additional regressions demonstrated the ghost legacy card, stale metadata overwrite and overlapping write before their changes.
- Final affected renderer checks: **8 files / 83 tests passed**, **4.73 s**, including avatar, four-view, general-library and related-card behavior. After the final test-only character-isolation assertions, the asset/tab suite passed again: **23/23**, **2.39 s**.
- Desktop typecheck, changed-file ESLint, renderer build (**5.66 s**), whitespace and formatting checks passed. Existing duplicate `testTimeout` and Vite large-chunk warnings remain. Production better-sqlite3 stays Electron **ABI 130**.
- Actual Electron checks used only `.tmp/m14/gemini-adapter/ui-profile` on CDP **9342**. Default clothing/item cards each appeared once. This fixture also contains one legacy face image, so total cards changed **3 → 4**, and remained **4** after reload. Editable saved descriptors numbered **3** (two defaults plus the added card); its accessory type and unrelated metadata survived reload.
- A real existing test-project image was bound to the clothing slot through the native reference API and decoded in its card. Removing that populated card removed the clothing reference while preserving FACE_CLOSEUP. The original image remained readable in full: **845,821 bytes**. The fixture was restored afterward.
- **0 renderer page errors, 0 paid generation calls, 0 live-user-data writes.** Component tests cover native-picker cancellation/import/duplicate paths; the actual native file picker was not automated. Actual Electron verification covered metadata persistence and native asset binding/removal without a new image-generation call.

Local evidence: `.tmp/m14/related-cards-{red,legacy-red,conflict-red,overlap-red,green,tests,final-tests,typecheck,lint,final-lint,build}.log`, `related-cards-ui-evidence.json`, `related-cards-ui.png`, `verify-related-cards.cjs`.

## Opened program and user review

The source review program was opened directly on its existing profile, process **45532**, CDP **9340**, renderer **`main-JV5RxSWp.js`**. It displays **韩立 → 角色资产**, scrolled to the related-assets section, with **1 clothing card and 1 item card**. Opening made **0 data writes**. Original approximate window proportions were retained. The installed app/installer and the separately opened Google Gemini CLI terminal were not replaced or stopped.

Check the default cards, click their import areas, then Add: a new empty card should appear immediately without a type menu or file picker. Choose its type, leave/reopen the page and verify it remains. Upload two outfits and replace/delete one: the other and its original file should remain. Switch characters and confirm their card layouts remain independent. Visual verdict remains the user's review.
