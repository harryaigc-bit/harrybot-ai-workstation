# M11-A07 project-owned persistence and lifecycle

Start: A06 `e3750a5`. Append-only Project migration `m11_a07_workflow` adds template identities, immutable template revisions and export records. No Global/AppRegistry table, parallel Portfolio repository or modification of historical SQL. New public `WorkflowRepository`, `createWorkflowRecord`, `WorkflowLifecycleContributor`.

Templates are project-scoped, retain original JSON/hash and approved mapping, save optimistic versions transactionally and append revision rows. Reads reanalyze original bytes, derive capability rather than trusting stored support flags, and check identity/version ownership. Records capture successful physical publication or an actual failed write attempt with source identities, strategy, counts/skips, exact templates and package hashes. Record insertion is synchronous/transactional for A06 publication rollback.

Lifecycle uses the existing public contributor/remap mechanism. Template/revision/record ownership is rekeyed on clone/import. Immutable exported source snapshots, template references and package digests remain origin history. `locationAuthority=HISTORICAL_ORIGIN` prevents cloned/imported records from granting access to the original project's external output folder. A fresh source selection and re-export are required to grant new output authority. Restore retains same-project archive facts. M11 does not import M10's private JSON remap or guess its live ID mapping.

Actual native tests: original-format import/approval → real DB save/version reuse and stale/cross-project rejection; no Workflow tables in Global; actual public Core/Prompt/Portfolio adopted packages → real physical archive + completed record; existing-output rejection → failed record; independent native reopen; real ProjectDuplicateService and ProjectExport/ImportService with the existing Story/M09/M10 plus M11 contributors; live WAL backup and restore; unchanged origin snapshots/hashes and original source; SQLite integrity `ok` and zero foreign-key violations. Fixture files and authored transport are explicitly tests, not supplier execution evidence.

Evidence:

- `a07-red.log`: 2/2 fail on missing public persistence boundaries.
- Initial `a07-green.log`: one pass; lifecycle test correctly rejected a nonexistent original Project in a clone instead of returning a misleading empty result. Corrected test expectation to ownership rejection without weakening the repository.
- `a07-verified.log`: **2/2** native tests, exit **0**, 48.543s.
- `a07-database-checks.log`: **1322/1322**, 44 files, exit **0**, 28.95s; database typecheck/lint exit 0.
- `a07-typechecks.log`, `a07-production-checks.log`: database/domain builds and production typecheck/build/lint exit **0**; lint errors/warnings **0**.
- `a07-migration-audit-verified.log` and `.tmp/m11/artifacts/a07-migration-audit.json`: original sealed definitions byte-identical: Registry **3→3**, Global **15→15**, Project **30→31**, only new M11 Project definition. The builtin registration file changes only its new import and list entries. Initial root-level tsx-resolution diagnostic retained; verified command runs in the package declaring tsx.

All disposable outputs remain `.tmp/m11/`. No M11 seal tags. File availability is a Main-derived fact at A08, never a stored assertion that an external archive will always exist.
