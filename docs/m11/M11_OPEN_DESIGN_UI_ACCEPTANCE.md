# M11 Open Design and Production UI Acceptance

Actual production behavior/navigation/Chinese text and bounded layout inspection pass locally. Formal approval provenance and pixel-perfect Open Design fidelity remain **UNVERIFIED**. Accessible prototype source was inspected but never used as production business data.

## Inspected design source

Local Open Design project: `C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4`. `workflow.html`: 90,853 bytes, observed modification 2026-10-10 14:52:45. A00/A09 inspected it and actual `m11-ui-01-hotfix-default.png`, `m11-scope-film.png`, `m11-scope-drama.png`. Prototype templates/history/prompts are excluded. Frozen master requirements govern conflicting older mockups.

Production preserves U1 `工作流`, compact U2 `工作流导出` / `工作流模板` / `导出记录`, five vertical cards and one primary CTA. Rounded white source dialog with blurred backdrop has real Work/Act-or-Episode selectors, left full division/right business segment, all intervals in both modes, truthful status/reasons and summary. New M11 UI/README are Chinese; official external terms retain spelling.

## Actual runtime and manual inspection

Built production file URL uses real Main/Preload/Renderer, isolated persisted SQLite Projects and genuine Windows dialogs. No iframe/postMessage/localStorage business source, fake IPC or injected dialog response. Test fixture source/capability provenance is explicit, not live vendor output. A10 exercises native import, save/reuse, scopes, override refusal, export, history/missing path and complete restart.

A11 actual outer BrowserWindow sizes: 1024×768, 1280×800, 1600×1000; both Work types. Client viewport differs due to window chrome. Geometry proves no horizontal page/dialog overflow and dialog containment; vertical scrolling is normal. **6 views / 24 screenshots**, exit **0**, page/console/fatal errors **0**. Fresh selection is empty; a saved template does not auto-select source. Movie/Drama records restore 2 each; i2v Project restores 1.

Each size and Work type has four actual screenshots: empty-source page, full-scope dialog, individual dialog and records. Root directly viewed six representative files across all sizes/types:

- [1024 Movie full scope](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1024x768-MOVIE-division.png)
- [1024 Drama individual scope](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1024x768-SHORT_DRAMA-scope.png)
- [1280 Drama individual scope](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1280x800-SHORT_DRAMA-scope.png)
- [1280 Movie empty-source page](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1280x800-MOVIE-page.png)
- [1600 Movie empty-source page](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1600x1000-MOVIE-page.png)
- [1600 Drama restored records](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-1600x1000-SHORT_DRAMA-records.png)

Chinese interval status/reasons and controls are readable; no horizontal clipping observed. Full-page screenshots include scrollable content and do not prove all cards fit simultaneously in a small viewport. Not all 24 screenshots were manually inspected. Exact geometry/list: [a11-visual-runtime-proof.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-visual-runtime-proof.json); manual scope: [a11-manual-ui-inspection.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a11-manual-ui-inspection.json).

| Area                             | Evidence / bounded acceptance                                                  |
| -------------------------------- | ------------------------------------------------------------------------------ |
| Empty source                     | Actual page, disabled check/export, five cards; PASS                           |
| Act versus Episode and intervals | Actual labels/selectors, all interval reasons in both modes; PASS              |
| Unfinished and partial           | Individual cannot confirm; full scope explicitly skips; native/UI/runtime PASS |
| Loading/change/cancel/stale      | Ephemeral scoped epochs; native session races and UI interactions PASS         |
| Import/advanced settings         | Native picker before analysis/mapping; technical controls subordinate; PASS    |
| Override                         | Accessible Chinese selects invalidate checks; precise adaptation blocker; PASS |
| Packaging/success                | Actual publication + Project commit before success; PASS                       |
| Failure/retry                    | Chinese sanitized registered errors and native rollback/UI tests; PASS         |
| History/navigation/restart       | Actual templates/records, Chinese actions, moved path missing; PASS            |
| Renderer                         | Typed Preload and sandbox/import authority audits; PASS                        |

No formal design sign-off or pixel-perfect comparison is claimed. New M11 Chinese flows and shared shell changes are verified, not exhaustive translation of unrelated historical modules. UI truthfully displays target-load/dependency-installation limits; live target execution remains NOT_TESTED.
