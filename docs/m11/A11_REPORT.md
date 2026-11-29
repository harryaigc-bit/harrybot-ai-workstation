# M11-A11 — Full regression, runtime and independent review

Starting commit: `bf900e33f73a18847cdcdc506641e57ddf333308`. This stage verifies actual results and closes two bounded independent-review findings. No M11 final seal is authorized.

The fresh read-only whole-branch reviewer checked sealed M10 through A10, found no Critical/Important issues and identified two Minor issues. Root fixed both: the full-scope source dialog now enumerates all actual business intervals and truthful readiness/reasons before confirmation; Project-owned history queries now apply SQLite LIMIT/OFFSET and scoped record-by-ID lookup. No upstream fact, historical record or migration definition changes. Review and root rulings are retained at `.tmp/m11/artifacts/a11-independent-review.md`.

Behavioral evidence:

- `a11-dialog-review-red.log`: **2/2 failed** because the full-scope interval list was absent.
- `a11-dialog-review-green.log`: **15/15** Workflow UI tests, exit **0**, after enumeration in both scope modes.
- Initial paging fixture attempted malformed JSON and correctly hit the existing SQLite json_valid CHECK; that setup diagnostic is retained, not claimed as behavioral RED.
- `a11-records-review-behavior-red.log`: both paging/identity assertions fail against unbounded reads and missing getRecord using valid JSON with an unrelated invalid identity.
- `a11-records-review-green.log`: **2/2** native SQLite tests, exit **0**; stable ordered pages, bounds, unrelated invalid rows and foreign-project isolation.

History audit: `a11-final-audit.json` and corresponding log verify all **36** historical tag objects, M10 ancestry, exact pinned TGZ/ZIP hashes, **14** genuine source-template hashes, all **48** historical migration definitions, **23** unchanged historical migration files, both pnpm YAML documents' dependency package/snapshot sections, public Core and Renderer boundaries, and clean M09/M10/Core sealed worktrees. Project migrations are append-only **30 → 31**, Registry **3**, Global **15**. No M11 tags exist. The first lock audit accidentally compared through the second YAML document's importer additions; the corrected audit compares both dependency sections independently, retaining the diagnostic and leaving the actual lock untouched.

`a11-main-pagination.log`: **1/1** actual Main/native SQLite test, exit **0**; 55 explicitly failed test records yield pages of **50 + 5**, correct hasMore, no lost 51st row and no foreign/failed path opening. The full M11 production suite includes this case.

`a11-core-tests.log` / `.exit.txt`: **1483/1483**, no failures/skips, exit **0**, **1455170.4296 ms**, from the exact sealed source commit `2df804412b0e81545490d063aab87f96df449896` declared by the pinned archive. Core typecheck and AST lint exit **0**, **321 authored files / 0 errors**. No Core rebuild, dependency mutation or archive regeneration. Tests use command-local compatible Windows PowerShell modules and D-drive TEMP/TMP; Core worktree remains clean.

`a11-cold-reference.log`: **1/1**, fresh Node/public Core i2v cycle with real SQLite/public Asset owner, actual PNG bytes, genuine template, physical package and tamper/deletion refusal, exit **0**, **85307.5177 ms**. Authored planning/capability fixture provenance remains explicit; no vendor generation claim.

The first forced complete workspace attempt (`a11-workspace-first-failed.log`) ended at **60 successful / 70 scheduled tasks**, exit **1**, **13m6.455s**, with Database Entry **1094 passed / 1 failed**. Its old scene fidelity test treated every table name containing `template` as Global authority and falsely included the new Project-owned `t_workflow_template`. The test now checks actual Project and Global schema ownership and retains foreign-key integrity checks; no production copy logic or old SQL is changed. `a11-scene-fidelity-final.log`: **36/36**, exit **0**. A new full force/no-cache run supersedes the failed run; no pass is inferred from the focused correction.

`a11-visual-final.log` / `.exit.txt`: **6 actual views / 24 screenshots**, three window sizes (1024×768, 1280×800, 1600×1000), both Movie and Short Drama, exit **0**, page/console/fatal errors **0**. Covers the five-card empty-source page, full-scope interval list, individual selector and restored template/history navigation. Geometry proves no horizontal overflow and dialog containment. Root inspected actual rendered screenshots for Chinese text, status lists and controls; formal Open Design approval provenance remains unverified.

Final fresh full regression: **5216/5216 tests**, **96/96 forced tasks**, **0 cached**, **24m55.838s**, exit **0**. Workflow Production **56/56** native and Desktop **467/467**. All typecheck, lint and production builds pass; lint errors/warnings **0**. Complete format check exits **0**. Counts are derived from the complete log, not predicted from earlier stages; full package-level results and commands are in `M11_FINAL_REGRESSION_REPORT.md` and `.tmp/m11/artifacts/a11-regression-results.json`.

The final migration re-audit initially ran without the package's required tsx loader and failed module resolution; the diagnostic is retained at `a11-migration-loader-diagnostic.log`. The verified package-scoped `node --import tsx` command exits **0** and reconfirms all 48 sealed definitions unchanged. This invocation error changed no source or dependency.

Root manually inspected six representative actual screenshots across both Work types and all three desktop sizes: empty-source five-card page, full and individual scope dialogs, and restored records. Chinese controls and interval reasons are readable, with no horizontal clipping in these views; normal vertical page scrolling remains available. `.tmp/m11/artifacts/a11-manual-ui-inspection.json` records the exact inspected files. Formal design approval and live target execution remain unverified.

Changed production boundaries: Project repository history reads are bounded and scoped; Main consumes those public reads; the source dialog enumerates intervals in both modes. Existing public fact owners and immutable source data remain unchanged. Other changes are behavioral verification, the old schema-ownership assertion correction and evidence scripts. All remaining unsupported target/runtime capabilities are carried into A12, not marked PASS.
