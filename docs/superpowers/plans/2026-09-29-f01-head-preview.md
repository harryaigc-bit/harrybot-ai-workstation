# F01 Head Preview

Baseline: integration/3d at 69236a128a6468b0c41198a6e348f1b7f8a9603d.

User-approved scope: renderer, safe existing-asset reads, minimal Expression UI, lifecycle tests. No AU mapping, playback, save changes, new Domain, production head selection, or mainline synchronization.

## Implementation

1. Add a typed asset read-model IPC returning bytes and relative resources, never filesystem paths. Main resolves the active session and AssetService record; validates active asset, extension, JSON/GLB header, relative resource containment, real paths and bounded file size. Test missing/invalid/unsupported assets, traversal, external URLs and session changes with temporary files.
2. Wire Asset handlers to the Project handler's active session. Add preload method and renderer types without changing existing request fields.
3. Use Three.js GLTFLoader and OrbitControls. Own scene/camera/renderer/controls in one mounted preview controller, with ResizeObserver, default framing and demand rendering. On replacement clear old resources; dispose late asynchronous loads. Track loader resources even on parse failure; revoke object URLs, close image bitmaps, dispose materials/geometries/textures/skeletons and WebGL context.
4. Add a collapsible preview above the existing Expression list. Select an existing project asset; no automatic production asset. Keep empty/loading/error states localized. Lazy-load the preview renderer. Test fixtures are generated only by tests.
5. Verify targeted Main/IPC/preload/loader tests plus real-browser renderer controls, resize and repeated replacement/mount/unmount. Run typecheck/build and changed-file lint. Record existing full-suite worker and project-core lint failures separately.

## Acceptance

Renderer-ready requires safe read, real GLTF parsing, orbit/zoom/reset/resize, stale-load handling and cleanup checks. Production head remains unapproved. No formal FACS mapping is established.

## Execution notes

Proceed inline under the explicit implementation authorization. Internal wiring choices do not require another scope approval. Keep verification artifacts in .tmp. Existing Asset IPC has a separate session instance; share the already-open Project session for the affected asset path.

## Takeover notes (F01 continuation)

- Fixed WIP reader: `for (const entry: unknown of ...)` (TS2483) and split failure states into `missing-asset` / `unsupported-asset` / `invalid-model` / `missing-resource` / `rejected-resource`. Containment is checked lexically against the addressed root and again after realpath (junction/symlink escape).
- Project session sharing kept minimal: `getProjectSessionService()` is passed to `registerAssetHandlers` and `registerModelAssetHandler`; regression test `project-session-sharing.test.ts`.
- Renderer: `model-loader.ts` (GLTFLoader, resources served as blob URLs from Main bytes, `ModelResources` disposal), `head-preview-controller.ts` (one Scene/Camera/Renderer/Controls per mount, load tokens for stale loads, on-demand frames), `head-preview-runtime.ts` (WebGLRenderer + OrbitControls, ResizeObserver), `HeadPreview.tsx`, `ExpressionHeadPreviewPanel.tsx` (collapsible panel above the Expression list, lazy-loaded).
- CSP: `blob:` added to `img-src` and `connect-src` for GLB-embedded textures and Main-supplied resources (no `data:` fetch, no remote hosts).
- Test fixtures (GLB/glTF) are generated in memory or in temp dirs by tests only; no production head asset is selected or committed.
