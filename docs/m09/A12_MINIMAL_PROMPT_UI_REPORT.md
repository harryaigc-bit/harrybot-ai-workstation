# A12 minimal Prompt Workspace connection

Date: 2026-10-09. Branch: `integration/m09`. Base: A11 `f82c18237029375e94565ab8448954f28345ff93`.

The existing application navigation/layout now exposes 提示词工作区. Typed Preload operations connect authored requirements, Script/Scene/Character/state/Location/media selections, explicit MOVIE/SHORT_DRAMA/legacy, independent depth/token/generation/target/version/output controls, generation, compilation, structured results, final prompt, history, adoption, manual editing, staleness, save and restore. Unsupported compiler/version/mode/media/unknown execution limits display a disabled control or explicit reason. Renderer owns only an editable selection/control draft; Main remains the owner of facts, IR, history, scope and persistence.

One additional bounded `SOURCE_OPTIONS` operation returns actual scoped public-service IDs/labels. It does not expose filesystem paths or replace facts. Existing Main/Preload parity remains exact. LOAD can restore an existing saved revision without requiring the caller to guess that revision; subsequent mutations keep revision checks.

## RED and GREEN

- `a12-navigation-red.log`: actual application lacked Prompt navigation before implementation.
- `a12-restore-revision-red.log`: first LOAD rejected the persisted revision; corrected only LOAD's revision bootstrap.
- `a12-store-red.log`: late cancelled generation could publish and trigger compilation; view epoch/session checks now reject it.
- `a12-model-switch-red.log`: model-only save rebuilt source context; it now recompiles accepted IR and saves without rebuilding Script facts or generation.
- `a12-story-race-red.log`: earlier Story's late scene choices overwrote the current selection; selection/session/epoch matching now protects publication.
- Final focused tests: 14/14 (`a12-focused-final.log`): actual navigation, six state tests, six profile/source/history/capability view tests and actual scoped source-options test. Manual edit/adoption route to Main without generating facts. UI transport fixtures are explicitly UI-only; they do not claim Core validation.
- Complete Desktop: 389/389 (`a12-desktop-all-final.log`), failures zero. Complete IPC: 26/26 (`a12-ipc-all-final.log`).
- Affected typecheck: `a12-desktop-typecheck-pass.log`; final lint/build and format evidence are recorded with this checkpoint. Production private Core imports remain zero, Renderer has no runtime Core/Node/SQLite import.

`MINIMAL_PROMPT_UI_PASS=YES`, `M14_SCOPE_LEAK=NO`.

A13 owns fixed same-facts profile E2E. A14 still owns actual production Electron/restart smoke and final integrated closure; no runtime/final-completion claim is made here.
