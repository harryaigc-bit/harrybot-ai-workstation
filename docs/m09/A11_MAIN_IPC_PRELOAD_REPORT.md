# A11 Main, IPC and Preload integration

Date: 2026-10-09. Branch: `integration/m09`. Base: A10 `c3f4e58b3fe0610253471f270923629b46d30ca7`.

## Public path

Twelve whitelisted `hairuibo:prompt:*` operations now cover load/restore, context, neutral generation, model compilation, save, adoption, editing, stale evaluation, execution-package construction, provider capability resolution, model options and cancellation. Preload exposes the typed `promptWorkspace` namespace. Renderer submits business selections and controls; it cannot submit a Director IR, saved Core history, SQL or credential.

Main reuses `getSharedProjectSession()` and the existing Global/AppRegistry accessors. A per-session working snapshot delegates all planning, compilation and version operations to the existing Core public-root bridges. The guard captures Project/session/request/revision and a disposal epoch. It checks before and after asynchronous work. Save also checks current selected facts and origin inside the actual repository transaction after asynchronous validation. Closed/switched/reopened/cancelled/superseded requests cannot publish or commit a late result.

Pure shared envelopes now live in Prompt Domain to avoid an actual TypeScript-reference cycle through the M08 domain packages and IPC Contracts. The old engine/workspace exports remain type aliases to those same definitions; every public IR, Version and execution package remains a Core type. No planning implementation or knowledge was copied.

## Sources, configuration and transport

Main calls actual public M08 getters for Project, Story, Scene, Script, selected Character state, Location/environment/spatial facts, Asset/Version and library materials. It wires ActionInteractionService into the real timeline reader. Project-bound Action, Dialogue and Expression snapshots take precedence over subsequent Global edits and remain readable after Global removal, with Project/binding/snapshot provenance and original units.

The existing DatabaseEntry binding store receives additive full entry metadata and an Expression payload contributor using its existing resolver. Default binding composition supplies the existing Action/Dialogue services when omitted. This fixes incomplete portable payloads without a new store or migration. Existing snapshot/checksum conventions remain distinct from the host's observed JSON digest; explicit fork naming updates both legacy and full entry representations. Old incomplete snapshots are not silently reconstructed or auto-synchronized from Global.

M02 remains the owner of provider, model and credential references. Planning uses the one canonical `AICapabilityGateway.executeTask` interface and a small HTTP implementation for explicitly supported OpenAI-compatible protocols. Native JSON is distinguished from native schema enforcement. Unknown limits are omitted, unsupported video/audio input is rejected, HTTP body/error handling is bounded, redirects are rejected and cancellation uses an AbortSignal.

Credential access accepts a verified `hairuibo-safe-storage:<UUID>` handle for OS-encrypted files under userData, with containment/size/encryption checks. Only the Main-private reader sees decrypted bytes. Other secure-store handle formats are reported unavailable rather than treated as configured. No credential value is sent to Renderer, Project DB or logs.

Execution capability overrides come only from the selected M02 model's declared `limits.videoCapabilityProfile`, with exact target/model version and `host_override` provenance. Nullable bundled capability data remains unknown. Provider compatibility uses the existing public registry/resolver/validator; model compilation availability is separate from live provider execution. No external provider execution is claimed.

Protocol implementation references: [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [LM Studio compatible endpoints](https://lmstudio.ai/docs/developer/openai-compat).

## Verification

- Real Main registration RED: `a11-public-ipc-red.log` exposes missing public operations. Portable-read RED: `a11-portable-reader-red.log` exposes Global-only lookup after source removal.
- Registration/session/request/error/preload focused coverage: 25/25, `a11-boundary-first.log`; real local HTTP transport: 5/5, `a11-http-gateway-first.log`.
- Real scoped portable Action/Expression/Dialogue reads, removal/update/fork/units/ownership: 3/3, `a11-portable-reader-expanded.log`.
- Real Main service/context/repository/transaction and six pending-generation race cases: 8/8, `a11-service-races-first.log`. The deferred planning transport is test-only; these race tests do not claim a live model response.
- Secure-handle and package configuration checks: 3/3, `a11-package-credential-green.log`; config test rerun1/1 after correcting its TypeScript project boundary, `a11-package-contract-final.log`.
- Complete Desktop: 375/375, `a11-desktop-all-final.log`; complete Database Entry: 1095/1095, `a11-db-entry-all-first.log`; pure Domain14/14 and IPC26/26, `a11-pure-contracts-all.log`.
- Engine66/66 plus native35/35, `a11-engine-all-final.log`; workspace7/7 plus native7/7, `a11-workspace-all-final.log`; all zero failures/cancelled/skipped/todo.
- Affected typecheck succeeds (`a11-typecheck-current.log`, final config-boundary repair `a11-desktop-typecheck-fixed.log`, final build `a11-type-build-final-fixed.log`). Lint succeeds without errors/warnings after formatting fixes (`a11-lint-final-fixed.log`, `a11-options-lint-final.log`). Production Desktop build succeeds (`a11-desktop-build-first.log`).
- The actual CJS chunks preserve `import("@prompt-skills/h3-prompt-director")`; Core is an explicit host dependency and external to the bundle, preserving sealed knowledge paths. Production private Core imports=0. Existing M08 IPC surfaces remain, including exact updated Main/Preload parity and single-session ownership.

## Flags and continuation

`IPC_SECURITY_PASS=YES`, `PRELOAD_CONTRACT_PASS=YES`, `PRIVATE_CORE_IMPORTS=0`.

H05/H06/H07/H08 retain their stage ownership until final same-facts E2E and actual production Electron/restart/restore evidence. A12 connects this service to the existing application layout. This report does not claim `ELECTRON_RUNTIME_PASS` or final M09 completion.
