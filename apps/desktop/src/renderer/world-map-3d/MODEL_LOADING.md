# WM-R02A controlled model loading

This is a display-module API, not a WorldMap/Terrain/AssetVersion business port.
`renderer.loadModel({ data, resources }, limits?)` accepts a copied ArrayBuffer
and optional exact-name resource Map. It resolves to ready/failed/cancelled;
`getModelStatus()` returns a deep copy. `cancelModelLoad()`, `unloadModel()` and
`focusModel()` do not expose Three objects. Loading requires a mounted renderer.
Unmount/destroy invalidates pending requests and releases current model resources.

One model is displayed at a time. Successful replacement attaches the new model
then releases the old one. Failure/cancellation retains the previous valid model.
Each new request cancels the old request immediately; late results are disposed.
Browser image decoding itself cannot be interrupted, but its late bitmap is closed
and can never replace the active model. Synchronous validation/parsing is bounded
but is not a worker job and cannot be preempted mid-JavaScript operation.

Supported: core glTF 2.0 GLB/JSON, static triangle meshes, hierarchy and original
matrix/TRS, core metallic/roughness materials, PNG/JPEG textures, embedded buffers
and images, exact mapped relative external resources. No vertex recentering,
scaling or axis conversion. World bounds use actual decoded geometry and world
matrices. Display-only focus fits a bounding sphere to the camera's narrower FOV,
adjusting clipping/control distances without changing model transforms.

Explicitly rejected: all glTF extensions (including optional Draco, Meshopt,
KTX2 and extended materials), skins, animations, morph targets, sparse accessors,
non-triangle primitives, unsupported image encodings/texture coordinate sets.
This is a deliberately bounded static subset, not complete glTF conformance.

`model-input.ts` validates container/version, references, accessor ranges/indices,
finite data, graph cycles, transforms, resource counts and sizes. Relative URI
keys allow ASCII letters/digits, underscore, dash, dot, spaces and path separators;
empty/dot/dot-dot segments, percent encodings, backslashes, schemes, absolute paths,
query/fragment and drive syntax are rejected. Supported base64 data URIs are decoded
locally. Missing resources fail closed. No URL or file path is passed to loaders.

The pinned Three 0.180 GLTF parser's buffer/texture dependencies are replaced by
owned in-memory dependencies; LoadingManager rejects every attempted URL. Images
are decoded first to prevent Three's silent missing-texture fallback. No object
URLs, fetch, filesystem, IPC, Repository or database API is used by the model module.
Future AssetVersion integration must supply authorized bytes through a separately
approved adapter; it is not implemented here.

Default configurable limits are conservative preview budgets, not glTF limits:
64 MiB per file; 128 MiB total supplied/embedded bytes and separately 128 MiB
materialized buffer/view/image copies; 128 buffers+images/textures/materials and
mapped resources; 4096 nodes/accessors/views/primitives; 2 million accessor elements;
16,777,216 pixels per image and 33,554,432 pixels total. JSON text is capped at
8 Mi characters and graph/JSON nesting at 64. PNG/JPEG dimensions are inspected
before decode and decoded dimensions checked again. These are not a promise of
total process heap/driver memory usage; decoded geometry and GPU overhead also exist.

Each parse has a separate `ModelResourceOwner`: geometries/materials/textures and
ImageBitmaps are deduplicated within that parse, never shared across loads. Partial
and late allocations join the same owner and are disposed/closed even after abort.
All returned glTF scenes are owned, including inactive scenes. Upgrade Three only
after reviewing the parser hooks and existing OrbitControls cleanup workaround.

The independent TEST_ONLY harness reads known fixtures in its Node test runner or
explicit user-selected Files in its browser page. It does not expose arbitrary
disk paths to the renderer. See the harness README for reproduction.
