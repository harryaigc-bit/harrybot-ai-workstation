# FACS final seal / M14 contract implementation plan

**Goal:** Seal the existing FACS 3D subsystem and its Expression Library workspace contract without implementing M14 visuals.

**Specification:** User task FACS_3D_SPECIAL_FINAL_SEAL_WITH_M14_UI_CONTRACT (2026-10-08). The supplied field list, navigation ownership and exclusions are authoritative. No separate Open Design artifact has been located; its location has been requested. Do not infer a design from the temporary UI.

**Architecture:** Extend the existing ExpressionAuthoringService → ExpressionService → GLOBAL database chain. Extend the existing draft/reducer and FacialPreviewDriver; expose a serializable facade under renderer/facs/ui-contract. Keep Three.js ownership in HeadPreviewController and the single FacsRuntimeController.

**Constraints:** Frozen CF01 bytes and Canonical source remain unchanged. No second Expression Library, Runtime, database, fake preview, head-pose feature or M14 visuals. All temporary evidence in .tmp/facs-final. Ignored previous temporary artifacts are nonblocking. Continue the user-specified branch from b55e30ddb74811158fe74ac26d723409d8089d18; one final independent commit, no merge.

## Tasks

- [x] Audit existing persistence, runtime, IPC and workspace state. Record actual gaps: AU side pairs currently unsupported in persisted rows; duration units unspecified; authoring DTO omits region/media/tags; no serializable UI facade or navigation restoration.
- [x] Extend existing AU and phase-AU storage with nullable left/right intensities in one GLOBAL migration, preserving existing one-row-per-AU uniqueness. Extend shared/IPC/domain/draft mappings with paired side values and validate atomically. Pin durationSeconds to existing duration storage in seconds. Preserve all existing professional fields, use existing Expression asset references and DatabaseEntry tags.
- [x] Add a typed UI facade with canonical-derived AU ViewModels, Active AU, sanitized runtime capabilities, preview/camera snapshots, readonly system detail and editable user drafts. Reuse authoring load/save and existing list/delete/knowledge reads. No raw morph names/indices or Three.js objects leave this facade.
- [x] Reuse draft reducer for lifecycle and serialize a versioned workspace snapshot (draft, baseline, identity, selection, phase, camera, status). Restore after navigation; interrupted asynchronous operations settle into a recoverable state. Protect system identity and reject malformed snapshots.
- [x] Tests: real migrated DB STATIC/DYNAMIC roundtrip incl .25/.80, four phases and fractional seconds; rollback/readonly/copy; IPC validation; real GLB contract-to-runtime; 31 cards only; snapshot JSON roundtrip; errors; lifecycle and reference immutability.
- [x] Run Canonical focused, persistence, Runtime/UI/IPC tests, typecheck/lint, desktop build/package/smoke. Rehash asset, review diff and contract, write gates report and commit only task files.

## Review focus

- Unknown or partially specified side pairs reject without mutating draft or database.
- Old expressions preserve single-value semantics; explicit B and paired L/R never silently swap at equality.
- Saving after an async request must not overwrite newer edits or a different current expression.
- Unsaved restoration preserves readonly identity and never saves workspace state as Canonical data.
- System reference copying uses the existing user-copy path and retains media/professional metadata; no writes to system content.
