# A10 Prompt Workspace persistence and project lifecycle

Date: 2026-10-09. Branch: `integration/m09`. Base checkpoint: `543726dedef9fd94c683efb892d9b77dbb032380`.

## Storage and ownership

The appended `m09_a10_prompt_workspace` migration belongs only to Project DB. `t_prompt_workspace` has one foreign-key-owned row per Project, nullable explicit creative profile, schema version, revision and a JSON snapshot. No existing migration SQL was changed. Global and AppRegistry receive no M09 table or profile backfill.

The snapshot contains host selection/configuration/input/provenance and the existing public Core context, neutral planning result, key/2 Version history and GenerationExecutionPackage contracts. It introduces no Planner, public IR, canonical fact library or M10 portfolio binding. Existing Core history validation enforces Version/Variant and adoption contracts inside the atomic snapshot; SQL enforces Project ownership and one workspace per Project.

The repository captures input before its first asynchronous boundary, validates Core contracts and credential exclusion, protects existing Version payloads/origins and execution packages, and checks revision again inside its write transaction. Concurrent or late saves cannot replace a newer revision. Invalid/corrupted state is rejected without dropping history. Only lifecycle remapping can establish clone provenance.

## Lifecycle behavior

The existing public ProjectCloneContributor/ProjectImportContributor extension remaps the live selection and row owner. Immutable source context/IR/edited text/execution snapshots retain original provenance. Copied history becomes stale and requires fresh generation. Existing Project backup/restore/export/relocate/delete services carry the whole Project DB; no second backup or fact system was introduced.

Actual Windows deletion initially failed because the verified SQLite handle still held the project directory open. The minimal ProjectService fix releases that handle after identity/path preflight and before quarantine. Caller/session cleanup remains Main-owned. Restore interruption preserves the target and original edited history.

## RED and verification

- Meaningful migration/repository/lifecycle RED logs: `a10-migration-red.log`, `a10-repo-red.log`, `a10-lifecycle-red.log`.
- Save-boundary RED: 2 failures exposing post-request mutation and forged clone provenance, `a10-save-boundary-red.log`.
- Actual populated-history RED: borrowed context was accepted, `a10-populated-real-red.log`. Subsequent native lifecycle RED exposed Windows deletion, `a10-populated-green-first.log`.
- Workspace GREEN: 7/7 Vitest plus 7/7 native Node tests, no failed/cancelled/skipped/todo, `a10-workspace-all-final.log`. Supplemental actual history test also rejects duplicate adopted descriptors, 1/1, `a10-history-uniqueness-final.log`.
- Native tests generate real neutral IR and H3 output with a workstation-owned deterministic transport, create/adopt a manual edit, and persist a real public execution package. Live Provider execution is not claimed. The 61-second source Shot remains intact; the test-only confirmed capability bounds generation segments to 15 seconds.
- Fresh and populated M08 upgrade tests: 2/2. Legacy project facts remain identical and no workspace/profile is synthesized. Historical M04 test now excludes later M09 migrations from its frozen-era fixture; its original migration/count checks remain.
- Full affected database: 1322/1322 (`a10-database-all-final.log`); Project Core: 243/243 (`a10-project-core-all-final.log`); Desktop: 331/331 (`a10-desktop-affected.log`); engine: 66/66 Vitest plus 35/35 Node (`a10-engine-all.log`). All zero failures.
- Affected typecheck, build, lint and formatting pass: `a10-typecheck-final.log`, `a10-type-build-final.log`, `a10-lint-final.log`, `a10-prettier-final.log`. Lint reports no warnings/errors. Diff review confirms migration changes are new DDL plus registration, and `git diff --check` passes.
- Actual Project DB checks after copy/import/restore/relocate: `foreign_key_check=[]`, `integrity_check=ok`; borrowed Project/context and stale revision rejection preserve the original state. Production Core imports use package root only.

Vitest on this Windows host uppercases `PSModulePath`, defeating the sealed Core's existing PowerShell environment cleanup. The same installed Core knowledge/planning path succeeds in native Node. Populated integration tests therefore use the existing native Node/TSX test method; Core package contents and sealed assets remain unchanged. Diagnostic evidence: `a10-knowledge-env-diagnostic.log`, `a10-node-knowledge-check.log`.

## Flags and continuation

`PROMPT_PERSISTENCE_PASS=YES`, `PROJECT_LIFECYCLE_PASS=YES`, `HISTORICAL_MIGRATIONS_CHANGED=NO`.

H07 and H08 remain stage-owned until Main session races and actual production Electron evidence pass in A11/A14. A11 will register the new contributor alongside the existing five owners and clear shared-session state after deletion. This report does not claim final M09 completion.
