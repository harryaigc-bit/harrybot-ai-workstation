# Codex floating assistant: data-scope switching

Date: 2026-11-15. Branch: `integration/m14`.

This report records Codex's implementation and checks. The user's in-app verdict is pending. The installed application and installer were not updated; the existing review window was not restarted.

## Scope and terminology

The user identified the floating assistant's `当前项目 / 通用角色库` dropdown. This control selects application data and conversation scope. It is not an arbitrary filesystem folder picker.

`agentProject()` resolves the selected project to its data root; `registerCodexAssistant()` passes that root as the Codex session's `cwd`. General-library selection resolves to `<userData>/general-library`. An open project resolves to its own `projectRoot`. No source-folder selection or broader filesystem write permissions were added.

The user subsequently pointed out that a workspace normally means a folder. This is a valid distinction: the current control provides data-scope switching only. A separate folder-selection feature remains unimplemented.

## Before and implementation

The live source review window's read-only probe showed Codex `ready`, two scope options, and `disabled: true`. Opening the panel automatically connects, while the dropdown used `busy || connected || pending`; consequently it remained disabled during an idle connection.

Sending also rebuilt page context from the open project and reconnected to that project even after General was selected. Cached character-page context did not check the requested project ID.

Changes:

- `apps/desktop/src/renderer/codex/CodexAssistant.tsx`: permit switching during an idle connection; connect the selected scope; retain the connected scope when sending. Connection and running states still disable switching.
- `apps/desktop/src/renderer/codex/page-context.ts`: include cached character selection only when its project matches the requested scope.
- `apps/desktop/src/renderer/codex/CodexAssistant.test.tsx`: regression covering idle switching, a General send without reconnecting to the open project, excluded cross-project character context, and disabled switching while running.

No explanatory text was added to the application UI. Existing unrelated character-page changes were preserved.

## Verification

The new regression failed before the implementation: the ready-state dropdown was disabled (`expected true to be false`). After the changes, the assistant suite passed **7 tests in 1 file**, duration **1.52 s**.

Actual built Electron renderer, separate test profile, CDP port 9342:

- Three selections: project → General → project; **3/3 ready**, dropdown enabled after each selection, selected IDs matched connected IDs.
- Codex → Gemini → Codex retained the project selection. Gemini remained ready with its existing **3 messages** and no scope dropdown.
- The test profile's Codex conversations contained **0 messages** and no thread IDs. Returning to the same empty state was checked; this does not establish restoration of populated Codex histories.
- **0 model-generation calls**, no image generation, no live-profile changes. Only the isolated test window was closed.

Desktop typecheck, lint of all three changed files, and renderer build passed. Renderer build: **6.60 s**, existing chunk-size warning. Full renderer suite: **162 files / 1,896 tests passed**, **437.93 s**. The existing duplicate `testTimeout` configuration warning and React test warnings remain; no test failed.

Evidence is local under `.tmp/m14/gemini-adapter/`: `workspace-red.log`, `workspace-green.log`, `workspace-renderer.log`, `workspace-typecheck.log`, `workspace-lint.log`, `workspace-build.log`, `workspace-ui-evidence.json`, and `workspace-ui.png`. These temporary files are not committed.

## User checks

After explicitly approving a source review-window restart:

1. Open the Codex floating panel and wait for connected status. The scope dropdown should be enabled.
2. Select General and send a query about a known General character. The selection should remain General.
3. Select the current project and query a character belonging to that project. The selection and conversation should follow the project.
4. During a running task, scope switching should be disabled; after completion it should be enabled.
5. Visit Gemini and return to Codex; the selected Codex scope should remain selected.

These steps validate application data scope. They do not select a source-code folder.

## Commit and delivery

Implementation commit: `e5a6cff` (`fix(desktop): allow idle Codex data-scope switching`). The commit hook's repository-wide Prettier check passed. No push, merge, or tag. Loading this build into the user's live source review window requires a new restart approval under the user's existing instruction.
