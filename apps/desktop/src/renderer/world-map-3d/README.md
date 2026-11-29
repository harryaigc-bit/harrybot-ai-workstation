# Independent World Map display renderer (WM-R01)

This module is not mounted into the production app. The render core has no database,
repositories, network providers or persistence. The default scene
contains only lighting; procedural geometry is opt-in through `testing/` and is
always **TEST_ONLY**, never Terrain or a production WorldMap.

`createWorldMapRenderer()` returns the plain-data port in `types.ts`. `mount(host)`
initializes one WebGL2 backend and starts drawing; mounting the same host twice
is idempotent. `pause()` stops RAF and camera input; `resume()` schedules one RAF.
`unmount()` disposes the current scene/backend but preserves camera and pause
intent for reuse. `destroy()` is terminal and idempotent. Mutating operations
after destruction throw; diagnostics and camera snapshots remain readable.

Context loss cancels RAF and input. Restoration reuses the Three backend and
honors pause intent. Initialization/draw failures release resources and enter
`error`; a later mount can retry. An externally detached canvas/host is detected
on the next running frame. While paused there is no polling: call `unmount()`
before removing its host, or use the React wrapper, which destroys on cleanup.

Orbit: left drag. Pan: right drag. Zoom: wheel/middle drag. Reset is explicit.
Camera snapshots are copied arrays; restore validates finite values, distance
2–200 display units and polar angle 0.05–π/2−0.02. The display uses Three Y-up
coordinates. The optional terrain placement adapter follows the existing sealed
TerrainPlacement math; it does not define a new coordinate standard or GIS frame.
ResizeObserver/window resize and DPR changes update projection and drawing
buffer; DPR is capped at 2 and zero-sized hosts use a 1×1 buffer.

`SceneAdapter` is an internal Three-facing factory, not a shared Domain contract.
It transfers exclusive ownership of its root, geometries, materials and textures
to the renderer. Each mount must return fresh resources. List every owned GPU
resource; shared resources are deduplicated during disposal. A factory that
throws before returning must clean up its own partial allocation. The controlled GLB/glTF loader is isolated
from business access. Future adapters must translate immutable display snapshots
without retaining mutable business entities.

Cleanup cancels RAF, disconnects resize observation, removes context and camera
listeners, disposes owned GPU resources and backend, releases the WebGL context,
and removes the canvas. `orbit-controls.ts` contains a narrowly scoped workaround
for two listener cleanup defects in pinned Three 0.180.0; its private callback
names and listener-accounting tests must be reviewed before a version upgrade.

`WorldMapViewport` is an optional React host with effect cleanup. Keep its adapter
and `onReady` callbacks stable. Real drawing and mouse behavior are verified by the
isolated Electron harness in `apps/desktop/tests/world-map-3d/`.

## PNG height bytes and placement (WM-R02B-2B-I)

`decodePngHeightSamples(ArrayBuffer, limits?)` returns **raw lossless** gray samples
only: PNG color type 0, depth 8 or 16, noninterlaced, compression/filter method 0,
scanline filters 0–4. PNG16 is decoded big endian into Uint16Array, never through
Canvas or the R16 little-endian decoder. Dimensions 1–257 are valid for decoding;
TerrainHeightGrid still requires at least 2×2. Signature, chunk sequence/lengths,
every chunk CRC, IHDR, consecutive IDAT, terminal IEND, exact inflated length,
zlib/Adler integrity and compressed trailing data are checked. Ancillary metadata
is ignored after CRC validation and never changes grayscale samples. Unknown
critical chunks, transparency, APNG, Adam7 and other color/depths are rejected.

Default ceilings (caller can only tighten): file 4 MiB, 66,049 pixels, 132,355
inflated bytes, 1,024 chunks, estimated decoder working allocation 16 MiB. These
fit the sealed 257×257 terrain quota. Allocation preflight includes three file
copies, three inflated-sized buffers, samples and 1 MiB native-stream allowance.
Native DecompressionStream receives at most 256 compressed bytes per pull and
output is copied into a fixed-size destination; an overlong expansion is canceled.
The budget concerns decoder buffers/stream allowance, not an exact browser-heap
or driver-memory measurement. Requires native DecompressionStream (`deflate`);
unsupported environments fail explicitly. No new dependency was added.

`testing/png-height-grid.ts` is **TEST_ONLY**, excluded from production entrypoints.
It requires explicit positive heightScale, heightOffset, spacingX/Z, source-first
origin, row direction and `terrain-local-relative-to-grid-origin` semantics.
Sample height is `raw*heightScale+heightOffset`, then grid origin Y is added by
the existing builder. Negative-Z source rows reverse and adjust grid origin Z;
no negative spacing, terrain mirroring, inferred meters/pixel or datum is used.
Float32 conversion occurs only during explicit calibration/geometry generation;
the decoder's integer samples are lossless. This is not a production SamplingRecipe.

`setTerrain(grid, {placement, displayOrigin})` snapshots and validates the existing
formal placement shape. `TerrainPlacementDisplayAdapter` is pure data with point
forward/inverse operations preserving unknown elevation as null. Its transform is
`T(E0-OE,H0-OH,ON-N0) * Ry(+rotationDegrees) * uniformScale`.
Only a terrain-owned Group receives it; original mesh vertices/grid are untouched.
Unplaced terrain remains supported. Actual transformed vertices determine world
min/max/size/center for focus; minElevation/maxElevation remain local input sample
statistics. Replacement failure retains the previous terrain/bounds; success
disposes its geometry/material and parent, without touching models. Unmount and
destroy reuse the existing cleanup. No display coordinate is persisted.

The PNG/Placement primitives above do not own IPC, business entities or persistence.

## Read-only production binding (WM-R02B-2B)

`TerrainBindingController` consumes the existing formal CR-01 / CR-02a reads through
`createTerrainBindingApi`. It owns no repositories, paths, SQLite or persistent cache.
The API adapter exposes only current session identity (stripping paths), renderer-load,
terrain-get and exact AssetVersion bytes; it adds no channel or Preload method.

Select an explicit project/map/terrain, CURRENT_LIVE or HISTORICAL_VERSION, exact
historical version when applicable, and display origin. Historical rendering uses
only historicalView's version-owned source pins, recipe and Placement snapshot.
Missing availability/recipe/snapshot/integrity is a failure with no guessed data.
CURRENT_LIVE obtains the exact current version's recipe/source via historical-get,
then rechecks the current version and uses its latest live Placement. It never uses
live ElevationMapping to replace that immutable recipe.

`production-recipe.ts` derives the existing axis-aligned grid using CR-02a's explicit
meters, source-first origin, +/-Z layout and TERRAIN_LOCAL_Y mapping. Pixel center
and pixel edge labels do not add a half-pixel shift: origin already names vertex
(0,0). Placement elevation is applied only by the existing display parent.

Each byte read verifies the exact IDs, size, SHA-256 field and actual byte digest.
PNG bytes are capped before requesting them. Busy retries are limited to three total
attempts with 75/150ms abortable waits; expired sessions do not retry. Every await is
invalidated by selection token; session identity is rechecked after decode. No
automatic current-version fallback occurs. Failed refresh may retain a previous
display, explicitly labelled with displayed identity and stale=true. Project/map
owner changes clear both scene owners. Same-map terrain switching leaves independent
pending/loaded models alone.

**Host lifecycle contract:** call `binding.clear()` before project close/switch,
and `binding.dispose()` on component unmount, before destroying the renderer.
It does not monkey-patch global project APIs or poll the database. A future official
viewport must wire these hooks. `snapshot()` is a copied plain-data requested vs
displayed state; no display coordinates are persisted.

`testing/production-harness.ts` is a separate TEST_ONLY entry using the ACTUAL built
Main/Preload/SQLite/Asset pipeline. Its self-contained GLB path also uses exact secure
bytes. External glTF dependency packages have no approved production reader and
remain unsupported; controlled TEST_ONLY R02A glTF regression remains intact.
This engine adds no formal UI, B14 repair, GIS, provider or editing. The public read-only preview
(Main capability `view3d: READY`, CR-06c) is the separate host in `../world-map-3d-host`.
