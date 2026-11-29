# Character portrait, label, and timeline entry points

## Findings and implementation plan

The user requested usable character thumbnails, labels and timeline configuration, reusing capabilities already present rather than requiring them to find hidden UI. Existing Avatar draws only initials; the character portrait resolver and FACE_CLOSEUP/PORTRAIT assets are available but unused by it. A roleLabel editor exists inside the base-profile section, while visible header/list badges are passive. Character timeline rendering only lists records despite existing create/update/participant APIs.

- Wire library thumbnails to the existing portrait resolver, preferring face closeups. Click the header avatar to upload or select an existing character image. Notify other visible thumbnails after asset changes and retain initials if media cannot load.
- Make header and list labels direct entry points to the existing single roleLabel value, accepting custom labels and clearing. Keep 50-character validation and read-only guards.
- Add visible Add/Edit actions and ordered event cards to the character timeline, using existing engine records. Creation must also associate the current character; failure must not leave an orphan event. Preserve shared-event participants when removing a node from one character. Surface failed saves with drafts intact.
- Use existing dialogs and asset import/binding APIs; no image-generation calls, schema changes, explanatory subtitles or dependencies.
- Verify meaningful renderer regressions, native timeline integrity, package typechecks, builds and isolated in-app save/reload. The user's running review app must not be restarted without authorization for this new build.

## Delivery and root causes

Implementation commit: **`5056079`**, `feat(desktop): expose character avatar label and timeline editors`, branch `integration/m14`. No push, merge or tag. This checkout has no Git remote. No files were renamed, moved or deleted; no dependencies, migrations or model/API changes were added. The unrelated Gemini delivery document remains outside this commit.

These were missing connections to existing capabilities, rather than features requiring an enable switch:

| Feature       | Before                                                                                                                                   | Implemented behavior                                                                                                                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thumbnail     | Header/list Avatar only rendered initials, ignoring existing portrait assets and resolver.                                               | Header and sidebar load a real image. Default priority is FACE_CLOSEUP, PORTRAIT, HALF_BODY, FULL_BODY. A custom AVATAR reference takes precedence. Click the header avatar to choose an existing bound image, upload an image, or restore the default. |
| Label         | The existing single `roleLabel` field was editable inside the basic profile editor, but its visible badges were passive.                 | Header label and list label open the same custom-text editor; the character menu also provides an entry. Empty values can be cleared; the existing 50-character limit remains. Name and label occupy separate lines in the sidebar.                     |
| Timeline      | Renderer only called the list API and offered no writer. Creating an event alone also leaves it absent from the character-filtered list. | Add/Edit/Remove are visible in the timeline. New events and current-character participation are created in one native transaction. Title, type on creation, story time, calendar date, content and order are configurable.                              |
| Event details | TIMELINE_GET returned a raw event despite the declared `{ event, participants }` contract.                                               | It now returns the declared shape. Removal unlinks only the current participant, retaining the event and other characters.                                                                                                                              |

Custom avatar selection never replaces FACE_CLOSEUP or other four-view references. Restore Default removes only AVATAR references. Missing/unreadable images fall back to initials. Object URLs are revoked when changed/unmounted; asset changes refresh other visible thumbnails. The avatar reference is excluded from the related-assets grid to avoid duplication.

There are no new explanatory UI subtitles. Existing read-only restrictions remain in all three editors. Save errors retain the dialog/draft for retry. Labels remain the existing single role-label value; this change does not introduce a multi-tag schema.

## Changed files

All paths below are relative to the project root, `C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`.

- `apps/desktop/src/renderer/characters/CharacterAvatar.tsx`, `CharacterAvatarDialog.tsx`, `asset-events.ts`: thumbnail resolution, choice/upload/default modal and scoped refresh events.
- `apps/desktop/src/renderer/characters/AssetMedia.tsx`, `use-state-assets.ts`, `asset-slots.ts`: share the existing exact-version media reader; assign existing images using existing references; reserve the custom AVATAR role.
- `apps/desktop/src/renderer/characters/CharactersU2.tsx`, `CharactersU3.tsx`, `CharacterDialogs.tsx`, `CharactersProvider.tsx`, `characters.css`: visible avatar/label/menu entries, existing-field saving, name/label layout and timeline/dialog styling.
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`: omit AVATAR from related assets.
- `apps/desktop/src/renderer/characters/tabs/TimelineTab.tsx`: event editor, date/order validation and participant-only removal.
- `apps/desktop/src/renderer/hairuibo-character-api.d.ts`: expose existing preload methods and their declared contracts to the renderer.
- `apps/desktop/src/main/ipc/character-handlers.ts`, `packages/ipc-contracts/src/requests.ts`: optional creation-time character ID, atomic linkage, scope validation and contracted event-detail response.
- `apps/desktop/src/renderer/characters/CharacterEntryPoints.test.tsx`, `testing/fake-characters-api.ts`: meaningful entry-point and persistence/error tests with the existing harness.
- `apps/desktop/src/main/ipc/m14-character-timeline.native.test.ts`: eight native SQLite/IPC cases, including invalid/foreign characters, transaction rollback and shared participant preservation.
- This report and `docs/m14/assets/character-entry-profile.png`, `character-entry-timeline.png`: isolated review evidence.

## Verification

| Check                                        | Evidence / result                                                                                                                                                                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry-point regression before implementation | Initial **5/5 failed**: images and edit actions were missing. The additional full-body-preview regression later failed **1/6**, then passed after matching the resolver fallback order.                                                                                                      |
| Final character renderer suite               | **7 files / 72 tests passed**, **6.13 s**, including all **6** new entry-point tests. Covers upload without replacing source references, selecting an existing image, restoring the default, label editing/clearing, event create/edit/unlink, failed-save retry and read-only restrictions. |
| Broad renderer suite                         | **164 files / 1,905 tests passed**, **457.81 s**. This run preceded the final fallback, cancellation-guard and styling refinements. The final 72-test character suite was repeated after those refinements; unchanged geometry-heavy FACS tests were not repeated.                           |
| Native timeline/profile/library              | **8 + 7 + 7 = 22 tests passed**. Native transaction tests force a real participant-insert failure and verify that no event survives it; shared-event removal retains the other participant.                                                                                                  |
| IPC contracts                                | **9 files / 75 tests passed**, **1.62 s**; package typecheck and build passed.                                                                                                                                                                                                               |
| Desktop                                      | Typecheck and lint of all modified non-declaration TS/TSX files passed. Declaration changes are covered by typecheck. Main/preload/overlay/renderer build passed; final renderer rebuild passed in **3.62 s**.                                                                               |
| Repository checks                            | `git diff --check` and the repository-wide Prettier pre-commit check passed for the implementation commit.                                                                                                                                                                                   |
| Native runtime                               | `pnpm native:ensure-electron` confirms production better-sqlite3 remains Electron **ABI 130**. Node native tests use the existing test-only binding for Node **ABI 137**; production native binaries were not replaced.                                                                      |

Existing warnings: duplicate `testTimeout` in Vitest config, React test warnings during the broad suite and Vite's large-chunk warning. These did not prevent the listed checks from passing.

### Actual Electron save/reload checks

Used only the isolated profile `.tmp/m14/gemini-adapter/ui-profile`, CDP **9342**, test character **林见月**. An existing face image was read through the source review app's API and imported into the isolated project through the real AssetImportService; no writes were made to the user's live character/project data.

- Header and sidebar: **2 real thumbnails decoded**, replacing the previous initials-only display. Choosing an existing image produced roles `[AVATAR, FACE_CLOSEUP]`; both remained after renderer reload. Restore Default produced `[FACE_CLOSEUP]`, preserving the source image.
- Label: `女主 · 调查记者` saved and remained in the header/sidebar after renderer reload.
- Timeline: created `重返雾港 · 入口验证`, edited it to `开始追查 · 入口验证`, saved date **2026-11-15**, and reloaded. Character-linked events changed **0 → 1 → 0** through create/save/remove. Removing the participant intentionally retains the engine event.
- **0 renderer page errors; 0 model/image-generation calls.** All verification writes were to the isolated profile. Final screenshots were visually inspected after removing native button borders and separating sidebar name/label lines.
- Native file-picker selection itself was not automated. Component tests exercise the upload entry and source-reference preservation; actual Electron verification exercised an image imported by the real service plus existing-image selection, default restoration and persistence. User should still check the native upload picker.

Local logs/scripts: `.tmp/m14/character-entry-{red,fallback-red,characters,renderer,native,general-native,contracts,typecheck,lint,build,renderer-build}.log`, `character-entry-ui-evidence.json`, and `verify-character-entries.cjs`. Test-only scripts/profile data are not committed.

## Exact in-app review

The user subsequently instructed: **以后不要向我确认，修改完直接给我打开新的程序**. This supersedes the earlier restart-confirmation requirement: after changes and verification, open the updated source program directly. Preserve user data and the window proportions; do not interrupt an active agent operation.

The source review app was reopened on its existing profile, process **48916**, CDP **9340**, with renderer **`main-C46tNKey.js`**. It is on **韩立 → 基础资料**. Live checks found **1 avatar editor entry**, **1 header label editor entry**, and a visible **新增节点** action in 角色时间线. The approximately **1280×800** window proportions were retained. This launch verification made **0 character-data writes**. The installed executable/installer was not replaced. Evidence: `.tmp/m14/character-entry-live-evidence.json`.

After loading the updated source program:

1. Open 角色库 and select an existing character. Check both the sidebar thumbnail and the large header thumbnail. Click the header thumbnail, choose an existing image, and Apply. Reload/reopen the character; verify the choice remains. Upload another image with the native picker, then Restore Default; confirm the original four-view/face assets remain in 角色资产.
2. Click 添加标签/the current label under the character name, enter a custom value and Save. Verify the sidebar updates without squeezing the name onto a single character. Click its sidebar label, clear it and Save. Confirm that editing one character does not change another.
3. Open 角色时间线 → 新增节点. Enter a title, story time, valid date, content and order; Add. Click the node title/edit icon, change the title and Save. Reload/reopen and check persistence and ordering. Remove the node and verify it disappears from this character's timeline.
4. In a read-only project, confirm these actions cannot write. Review the existing basic-profile cards and four-view/related-assets layout for unintended changes.

These are Codex implementation and test results. Final visual verdict remains the user's in-app review.

## Follow-up: simpler assets toolbar and inline list labels

The user subsequently requested removing the extra menu next to Import and placing the U2 label beside the name. Removed the four-view toolbar's ellipsis/menu, retaining direct Import and image-click preview. Existing per-image context actions and stored legacy views remain available. Sidebar name and label now share one flex row, with constrained label width and ellipsis for long values.

Changed `tabs/AssetsTab.tsx`, `characters.css` and existing `CharacterTabs.test.tsx`. Asset tests now use direct Import; legacy-view coverage seeds pre-existing references instead of using the removed toolbar. No new dependencies, data changes or backend changes. Final character tests: **7 files / 72 passed**, **4.07 s**; desktop typecheck, changed-file lint, renderer build (**4.48 s**) and `git diff --check` passed. The isolated actual Electron check measured name/label on the same row with **0 overflow**, **0 extra import-menu buttons**, **1 direct Import button**, working click-preview, **0 page errors** and **0 data writes**. Evidence: `.tmp/m14/character-ui-simplify-{evidence.json,tests.log,typecheck.log,lint.log,build.log,png}`.
