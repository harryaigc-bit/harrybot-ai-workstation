# M10 A11 — Main / IPC / Preload

Base: `59397d40ff702e6c4e88e6964f227046138176f2`.

Ten typed Portfolio channels expose the A02–A10 public services through the existing shared ProjectSession. The Renderer receives IDs and resolved views; Main resolves actual database parents, canonical Prompt references, accepted Director results, model configuration, public Provider capability validation and contained media. No second session, Planner, Prompt archive or package owner was introduced.

The discriminated mutation contract rejects undeclared fields, invalid UUIDs, malformed archive IDs, borrowed parents and credential/path input. Every request checks session/read-only/database state before and after asynchronous work and inside publication. Model operations additionally compare the actual M02 model/provider configuration before publication. Errors sent across IPC contain registered codes and generic messages.

RED evidence: `a11-channels-red.log` (ten missing root channels), `a11-request-red.log` (ten missing nested validations), `a11-parity-old-red.log` (old Preload namespace parity). The full affected run also exposed an outdated Main whitelist expectation and an invalid node-label draft fixture; `a11-parity-draft-fixed.log` proves both corrected with strict validation retained, 12/12.

Actual native Main/public Core integration: `a11-model-integration-rerun.log`, 3/3. Accepted IR compiles through a configured capability, creates GenerationSegments and creates a Provider-validated canonical package. Closing the shared session or changing configuration while awaiting the target publishes neither a new Version nor a business binding. Director facts, earlier Versions and the 600-second business segment remain unchanged.

Harness corrections are excluded from functional RED: the initial Node/CJS fixture was moved into the existing Desktop Vitest host; inherited PowerShell 7 module paths were replaced in the test process with the Windows PowerShell module directory so the unchanged sealed Core ZIP verifier could load Get-FileHash. Core sources, metadata and the sealed tgz remain unchanged.

Electron runtime, UI, decoded video and restart verification belong to A12–A14 and are not claimed by these unit/integration checks. Live Provider execution remains `NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`.

Final forced affected run: `a11-gates-final.log`, 28/28 tasks, cached0, exit0, 3m41.138s. Production81/81, IPC37/37, Desktop417/417, failed0. Typecheck and build PASS; lint0 errors/0 warnings. Prettier, diff whitespace and new source/test files below300 lines PASS.
