# M11-A08 Main / typed IPC / Preload

Start: `5355edf` (A07). Ten allowlisted typed Workflow channels, scoped requests and narrow Renderer DTOs; Main-owned session capability store, native file/destination dialogs, lifecycle registration and Preload API. Workspace dependency additions contain only local links; vendor pins/resolutions are unchanged. Registered M11 wire error codes are additive.

The existing shared ProjectSession is the only session/DB authority. Main captures Project/session IDs, rechecks close/switch/read-only/cancellation/DB-open state across awaits, and validates closed request shapes/UUIDs. Renderer cannot supply arbitrary paths, raw JSON, generation-unit selections or runtime code. Imports use actual native file selection, UTF-8 fatal decoding, bounded reads before allocation, graph analysis and per-session approval tokens. Junctions/symlinks and path changes reject. The file handle closes even if a session changes after open.

Original JSON/graphs/media/path authority remain in Main. Renderer receives source counts, exact business scope, model/mode summaries, typed slots/dependencies and versioned template identities. One source and one current plan are retained; four pending imports maximum and 30-minute session expiry. Source replacement rejects late results; model strategy/template changes invalidate previous plans. Compiler expansion is bounded to 2048 units and 64MiB estimated graph/Prompt content before cloning; this is a host capacity bound, not a 15-second business duration cap.

Publication rechecks source/asset witnesses and exact current template revisions. Only physical package publication plus synchronous DB record insertion returns success. Cancellation of directory selection produces no record. Actual attempted failures preserve a failed record when the same live writable project still owns the request; authority loss causes rollback and never writes into a different/read-only project. Records return real file availability, no filesystem paths. Open-folder/manifest accepts a record identity, verifies checksums against persisted digests and rejects historic clone/import path authority. Unknown errors become registered Chinese messages without raw SQL, paths, tokens or stack.

Native Main proof uses real ProjectSessionService open/close/read-only reopen, real SQLite/public M09/M10/Core/Asset owners and physical local files. Dialog/shell callbacks are explicit test ports rather than evidence of actual Electron GUI dialogs; actual Main/Preload/Renderer GUI proof remains A10/A11. The proof is freshly Vite-built from production Main on every test run, with native SQLite and the exact declared pinned Core **public import export** external, matching app Main bundling. No upstream private implementation or generated replacement Core archive is used. Initial Node TS mixed CJS/ESM loader and Windows URL diagnostics are retained, then corrected by this real build step.

Evidence:

- `a08-red.log`: 3 failures at absent request/session/Preload functions.
- `a08-green.log`: initial 3/3 focused boundary and Preload tests.
- `a08-native-main-built.log`: initial real native session chain passes, including import/save/reuse/600s source/override blocker/old-plan refusal/directory cancel/physical export/records/open/missing package/template update/invalid UTF-8/junction/cancel/close/readonly/old session/error sanitization.
- `a08-plan-bounds-red.log`: expanded graph plan initially incorrectly reports ready; `a08-plan-bounds-green.log`: 3/3 parameter/bounds tests after pre-allocation guard.
- Final broad/focused/build counts and exits are appended after completed verification. Diagnostics do not replace final results.

## Final diagnostics and verification

The broad forced run `a08-checks.log` passed error codes **7/7**, IPC **37/37**, production **51/51**, all builds/types/lint, then failed **3 of 450** Desktop assertions that enumerated only old namespaces/contributors. Their exact allowlist assertions were extended for the ten Workflow channels and new clone/import owner, retaining existing security checks. `a08-parity-verified.log`: **32/32**, exit 0.

`a08-final-validation.log` then passed IPC **37/37** and all package checks/builds but exposed four unchanged Core extraction failures. `a08-powershell-env-audit.log` independently reproduces Node → Windows PowerShell 5.1 inheriting the Codex PowerShell 7 module directories and failing Get-FileHash. `a08-powershell-env-verified.log` proves the compatible 5.1 module search path restores the real Microsoft cmdlet. No Core script, dependency archive, capability or hash check was modified or bypassed. Verification subprocesses set this compatible PSModulePath and redirect TEMP/TMP under `.tmp/m11/os-temp/`.

`a08-desktop-verified.log`: **450/450**, **48 files**, exit **0**, **83.09s**, including original canonical refresh and actual model/close/configuration integration. `a08-production-final.log`: **5/5** native/parameter tests plus typecheck/build/lint exit **0**. Additional genuine-graph mapping test prevents user mapping an unrelated model/expression widget from inheriting audited capability; exact recognized bindings are required. `a08-mapping-capability-red/green.log` retains RED and **4/4 GREEN**.

Concurrent INHERIT and replacement model checks initially allowed the old check to return; `a08-check-race-red.log` reproduces it. A request epoch now invalidates old plans before awaits and rejects late checks. `a08-check-race-green.log`: real native session chain **1/1**, then Desktop typecheck/build/lint exit **0**.

The Workflow wire protocol uses a typed success/error envelope and the existing canonical error serializer. Preload unwraps it into the named API, retaining the precise Chinese Main reason; transport failures become a Chinese connection message rather than forwarding internal English/SQL/path text. `a08-wire-red.log` reproduces the raw transport failure; final wire/parity result is recorded in `a08-wire-green.log`. This avoids relying on Electron's thrown-object serialization.

No product examples are seeded. No Desktop files, final tags, cloud calls or ComfyUI execution. New Main/Preload are not described as GUI runtime-verified until the real Electron proof is completed.

Final wire/parity: **33/33**, exit **0**; IPC and Desktop typecheck/build/lint pass with zero lint errors/warnings. `a08-completion-checks.log`: final canonical serializer boundary/Preload **7/7**, Desktop typecheck/lint and Main build exit **0**. A08 GUI runtime remains an A10/A11 gate.
