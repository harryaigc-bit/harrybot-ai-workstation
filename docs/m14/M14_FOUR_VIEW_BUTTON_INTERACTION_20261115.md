# Four-view generation button interaction

## Design and plan

The current toolbar button expands a textarea and generation controls inside the same flex toolbar. Status/errors also occupy that row, and the renderer blocks a blank description even though the existing backend already loads the saved character profile. The user requested better interaction and previously requested no explanatory UI subtitles and direct launch after verification.

Use the existing Dialog, AssetMedia, feedback toast and generation API. The toolbar remains compact; click opens a modal with a real reference preview/checkbox and optional supplementary requirements. Only an explicit Start action calls generation. While running, lock submission and inputs, show an indeterminate status, and prevent cancelling a job the API cannot cancel. Failure keeps the draft and displays its error. Success closes the modal, notifies the user and refreshes asset bindings. Keep all image-generation, model, cropping/upscaling, billing and credential code unchanged. No new dependencies.

An inline popover would still crowd the toolbar and is unsuitable for the long-running operation. Direct generation on the first click would remove the chance to adjust reference use and could create unintended paid requests. The modal follows the existing profile editors and keeps generation explicit.

- [x] Adapt and extend meaningful generation-control tests: opening/cancelling makes no request; saved-profile-only generation is allowed; an unchecked reference stays disabled; double submission is blocked; failures retain drafts; success refreshes; read-only prevents requests. Observe failures first.
- [x] Refactor `ThreeViewControl.tsx` and its CSS, using an existing SlotAsset for the reference preview. Pass that existing asset from `tabs/AssetsTab.tsx`; retain the original backend.
- [x] Run the character renderer suite, desktop typecheck, changed-file lint and renderer build. Verify the modal, toolbar stability, reference controls and narrow layout in an isolated Electron profile without paid generation.
- [x] Review, commit locally, and open the updated source program directly. Record results below; do not publish or replace the installed app.

## Implementation and verification

The implementation commit introduces this report and five code/test files on `integration/m14`; use `git log --oneline -- docs/m14/M14_FOUR_VIEW_BUTTON_INTERACTION_20261115.md` to identify it. No push, merge or tag; no remote is configured. The unrelated Gemini delivery document remains untouched.

- `apps/desktop/src/renderer/characters/ThreeViewControl.tsx`: compact primary toolbar action, existing Dialog and AssetMedia preview, optional supplementary requirements, explicit reference toggle, synchronous pending guard, busy status, draft/error retention, success toast and scoped asset refresh. Only Start/Regenerate submits a generation request. There is no automatic retry or fake progress percentage. Cancel/Escape are disabled while a request is pending because the existing API has no cancellation command.
- `apps/desktop/src/renderer/characters/three-view-control.css`: scoped dialog/reference/progress styles using existing design tokens and reduced-motion support; removes the obsolete inline-panel styles.
- `apps/desktop/src/renderer/characters/tabs/AssetsTab.tsx`: pass the selected existing image record and prevent opening/submitting until references have loaded. This prevents an early paid request accidentally bypassing a portrait that is still loading. Deliberate checkbox clearing still disables backend automatic picture selection.
- `apps/desktop/src/renderer/characters/ThreeViewControl.test.tsx`: six interaction tests covering opening/cancelling without a request, reference opt-out, saved-profile-only generation, duplicate-submit locking and successful refresh, failed-draft retention and manual regeneration, and read-only behavior.
- `apps/desktop/src/renderer/settings/AgentSection.test.tsx`: adapt the existing generation-controls integration case to the modal and saved-image notification. Media rendering is covered separately by existing media tests and actual Electron verification.

Before implementation, the revised control suite reported **5 failures / 1 existing read-only pass**. Afterward, **6/6 passed**. The complete affected checks passed: **9 files / 84 tests**, **4.56 s** (**77 character renderer**, **2 settings**, **5 unchanged generation-service** tests). After the final test-only generic type correction, the generation/settings subset passed again: **8/8**, **1.60 s**. Desktop typecheck, changed-file ESLint, renderer build (**5.52 s**), whitespace checks and Prettier checks passed. The existing duplicate `testTimeout` and Vite chunk-size warnings remain.

An independent read-only review found the reference-loading race; the loading guard was included before the final review, which reported no remaining actionable findings.

Actual built Electron checks used `.tmp/m14/gemini-adapter/ui-profile`, CDP **9342**. The reference image decoded; toolbar height stayed **30 → 30 px** when the modal opened. Cancelling/reopening retained the draft and unchecked reference state. At **960×760**, the dialog and primary action fit within the viewport; Escape returned keyboard focus to the toolbar action. **0 renderer page errors, 0 paid generation calls, 0 project-data writes.** Success/failure/pending behavior was tested with controlled API results; this UI task did not generate new paid images or claim a new live API end-to-end generation result. No model/billing/credentials/backend generation code changed.

The updated source review program was opened directly on its existing profile, process **30492**, CDP **9340**, renderer **`main-DGlx8pDY.js`**. It displays **韩立 → 角色资产 → 生成四视图** with the new dialog open, without submitting generation. Approximate original **1280×800** window proportions remain. The installed executable/installer was not replaced.

Evidence stays local under `.tmp/m14/four-view-interaction-*`; screenshots `four-view-interaction-modal.png` and `four-view-interaction-narrow.png` were visually inspected. Visual acceptance remains the user's in-app verdict. To review: adjust supplementary requirements/reference use, cancel and reopen; explicitly Start to use the existing generation service, check the pending lock and final saved image, or check the retained draft if the service reports an error.
