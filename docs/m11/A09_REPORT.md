# M11-A09 — React Workflow UI

Starting commit: `698f0aeab7f2b287507353460e8b17afbe0f5ea6`. Scope: real typed Preload views in the existing Desktop shell. No new upstream fact owner or browser persistence.

Added Workflow U1 navigation and the U2 Export / Templates / Records pages. Export shows five concise cards, real source selection, inherited configuration, session-only overrides, saved templates, readiness issues and one physical export action. The white rounded source dialog follows the actual Open Design export inspected at A00: Movie selects actual Work/Act; Short Drama selects actual Work/Episode; individual export requires a specific business segment. Unfinished intervals remain visible; no 15-second business cap, generation-unit picker, whole-film shortcut or example project is introduced.

External JSON selection goes through Main before any analysis dialog. Approved inputs are retained, unknown inputs require explicit mapping and parameter selection, and success offers use / inspect / done. Advanced details expose typed IDs, versions, dependencies and hashes; graph JSON and filesystem authority remain in Main. Records distinguish missing and historical files and retain actual failures. Project-close and configuration epochs discard late responses; cancellation never fabricates success, and read-only projects disable publication and template writes. Project load failure has a real reload action. New visible copy and shared shell navigation are Simplified Chinese.

Behavioral evidence under `.tmp/m11/logs/`:

- `a09-red.log`: missing UI Store/source component, 5 failures.
- `a09-retry-red.log`: failed context lacks retry action, 1 failure / 4 passes.
- `a09-final-focused.log`: **14/14**, 3 files, exit **0**. Covers Movie/Drama dialog hierarchy, actual 600-second interval, no fabricated defaults, import ordering/save/reuse, read-only controls, missing package records, reload, cancellation/retry, stale checks and project-close responses.
- Intermediate typing and UI test-port diagnostics are retained. The two cancellation fixture failures were corrected to return the declared Promise; the import DOM helper now targets the active modal, matching the real overlay.

These UI tests use explicitly labeled transport fixtures and are interaction-contract evidence only. Actual Electron Main/Preload/Renderer, native dialogs and screenshots are A10/A11 work; no prototype-only visual PASS or ComfyUI execution is claimed.

`a09-desktop-final.log` and `.exit.txt`: fresh forced Desktop test/typecheck/lint/build with all dependent builds, **466/466** tests, **51/51** files, **24/24** tasks, **0 cached**, exit **0**, **3m34.144s**. Lint reports no errors/warnings. Main, Preload and Renderer production builds all pass. Compatible Windows PowerShell module path and D-drive TEMP/TMP are command-local, as proven at A08; sealed Core checks remain enabled. Formatting and git diff checks pass. Actual Electron visual/runtime acceptance remains the next stage.
