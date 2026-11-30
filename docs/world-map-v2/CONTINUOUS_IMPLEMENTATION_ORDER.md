# Harrybot AI Workstation — WORLDMAP V2

# ONE-SHOT CONTINUOUS ENGINEERING IMPLEMENTATION ORDER

**Scope:** Phase 2C → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Final Engineering Consolidation

**Executor:** Codex
**Product Owner:** User
**Independent Acceptance Owner:** ChatGPT
**Future Integration Owner:** Claude Code

**Execution Mode:** ONE USER INSTRUCTION / AUTONOMOUS SEQUENTIAL DEVELOPMENT / INTERNAL QUALITY GATES

---

# 0. MISSION AND AUTHORIZATION

The user has explicitly authorized changing the previous one-phase-at-a-time development workflow into one continuous WorldMap V2 engineering assignment.

Your objective is to complete the remaining independently developable WorldMap V2 engineering work without requesting a new instruction after every phase.

Execute the following sequence:

1. Phase 2C — Persistent saving and history.
2. Phase 3 — Terrain creation, imports, procedural generation and world expansion.
3. Phase 4 — Semantic layers, rivers, roads, buildings, indoor editing and precision tools.
4. Phase 5 — Editable map packages, global map library and 3D model export.
5. Phase 6 — Natural-language generation of complete fictional scenes.
6. Final engineering verification, documentation and Claude Code integration handoff.

At each internal phase:

- Implement the approved scope.
- Run focused verification.
- Fix problems.
- Run the required regression, typecheck, lint and build gates.
- Commit a verified checkpoint.
- Produce a completion report.
- Automatically continue to the next phase if the required integrity and security conditions pass.

**Do not stop merely to request routine intermediate approval.**

This instruction supersedes the previous Phase 2C stop-and-wait condition. All security, compatibility, preservation, integrity and testing requirements remain mandatory.

A single instruction does not guarantee completion in one model response or without resource limits. Maintain resumable Git checkpoints.

## Primary success criteria

Deliver a substantial, independently runnable and test-backed WorldMap V2 implementation containing:

- Shared authoritative 2D/3D terrain editing.
- Professional topographic terrain rendering.
- Explicit manual saving.
- Reliable immutable history.
- Terrain expansion and importing.
- Semantic scene layers.
- Rivers, roads and buildings.
- Floor, room and furniture editing.
- Editable native map packages.
- Actual GLB, glTF and OBJ exports.
- Natural-language scene generation workflows.
- A standalone engineering workbench.
- Complete technical integration documentation.

## Strict prohibitions

Do not:

- Modify or merge into protected `main` or `integration/m14`.
- Rewrite sealed WorldMap V1 history.
- Modify FACS or Director Core branches.
- Modify actual user project databases.
- Perform destructive migrations.
- Introduce unauthorized features.
- Claim final TopoExport visual approval without an approved design reference.
- Replace the production M14 WorldMap UI.
- Implement first-person or free-flight navigation.
- Implement photorealistic rendering prematurely.
- Implement automatic saving of V2 business state.
- Invent working AI provider credentials or unsupported model APIs.
- Report untested functionality as PASS.

Claude Code remains responsible for final workstation integration after a separate user-authorized handoff.

---

# 1. VERIFIED STARTING POINT AND GIT PROTECTION

Previously completed engineering work:

**Phase 1 architecture**

`D:/hairuibo-worktrees/hairuibo-worldmap-v2-phase1/WORLD_MAP_V2_PHASE1_ARCHITECTURE_REPORT.md`

**Phase 2A implementation**

`b3ddc378e764195937158ce354be2473a9e94916`

**Phase 2A documentation HEAD**

`75d524e9247be2940df27f2af00aad148fa278d8`

**Phase 2B verified implementation**

`4f03f4a9a63cc974b3b1f36a02e54b646cfdd56b`

**Phase 2B documentation HEAD**

`bb5ff04252dadd536bd56d2d9adb36074785ea1e`

**Protected main**

`7c661e5955fe4b13396ba2565bc9ba6f601c453b`

**Protected M14**

`integration/m14 @ e5e3e4dccd6521bf3a9e690c44864fea17d8410d`

**Sealed WorldMap V1 tag**

`CR08-FINAL-SEALED`

Phase 2B reportedly passed 873 tests, typechecks, lint and builds. Its 11 browser screenshots and approximately 28.792 ms p95 measurement came from a small fixture, not a large-world benchmark or final product acceptance.

These are historical reported states. Verify actual Git references before development.

## Workspace preparation

Create a new isolated continuation worktree if one does not already exist:

`D:/hairuibo-worktrees/hairuibo-worldmap-v2-full`

Suggested branch:

`codex/worldmap-v2-full`

Base it on the verified Phase 2B documentation HEAD, or an existing validated continuation of that branch.

Before creating it:

1. Check all relevant worktrees.
2. Check for existing Phase 2C or later work.
3. Preserve existing commits and uncommitted changes.
4. Do not overwrite or reset a worktree.
5. Verify ancestry and repository cleanliness.
6. Read all relevant repository instructions and Phase 1–2B reports.
7. Record the starting Git state.

If existing Phase 2C work is compatible, preserve and continue it. If ancestry is divergent and cannot be reconciled safely, stop and report the conflict.

Never restart from sealed main while discarding completed V2 work.

## Desktop temporary-file restrictions

All development temporary files must stay within the independent worktree.

Use:

`.tmp/`

for:

- Test logs.
- Build output.
- Screenshots.
- Coverage.
- Temporary databases.
- Error diagnostics.
- Benchmark results.
- Browser automation artifacts.

Do not create development temporary files on the Windows Desktop root.

Follow the existing Desktop temporary-file restriction rules.

---

# 2. APPROVED WORLDMAP V2 PRODUCT REQUIREMENTS

WorldMap V2 is a fictional-world editor for film and short-drama production.

TopoExport provides the reference for professional terrain visualization and map-oriented interactions. Hairuibo-specific filmmaking features extend beyond TopoExport.

## 2.1 Shared 2D/3D terrain

Implement one authoritative WorldMap document.

The 2D and 3D views must consume the same terrain data and revision.

Both views must support editing.

The 2D view must provide:

- Topographic contour display.
- Shaded bird's-eye terrain display.
- Terrain selection and editing.
- Coordinate and elevation feedback.

The 3D view must provide:

- Professional terrain surfaces.
- Orbit, pan, zoom and tilt.
- Camera reset.
- Focus on selected objects.
- Terrain selection and editing.

Editing either view must update the other.

Immediate visual synchronization must not automatically persist the document.

## 2.2 Terrain creation and editing

Support:

- Blank terrain creation.
- Procedural terrain generation.
- Terrain import from heightmaps.
- Imported 3D terrain models.
- Numerical elevation editing.
- Raise/lower brushes.
- Flatten brushes.
- Smooth brushes.
- Precise slope editing.
- Control-point elevation editing.

All editing must change authoritative terrain samples.

## 2.3 Imported terrain models

For compatible imported models, provide two choices:

**Independent asset mode**

Keep the imported model as a separate transformable scene object.

**Editable terrain conversion mode**

Attempt explicit mesh-to-heightfield conversion.

Preserve the original imported asset.

Disclose:

- Missing surface coverage.
- Holes.
- Multiple elevations at the same horizontal coordinate.
- Vertical geometry.
- Overhangs.
- Cave geometry.
- Resampling losses.
- Coordinate and unit conversion effects.

Do not pretend an arbitrary mesh can always be converted losslessly into a 2.5D heightfield.

## 2.4 Expandable world

Support:

- Manual expansion.
- Selection of expansion direction.
- Selection of expansion extent.
- Automatic expansion triggered by editing beyond existing terrain boundaries.
- Procedural natural continuation.
- Flat-land continuation.
- Seamless terrain boundary handling.

**Camera movement must never trigger business terrain expansion.**

Implement bounded sparse storage and loading.

The world should be expandable in principle, but must respect practical memory, disk and coordinate budgets.

## 2.5 Semantic scene layers

Provide independent editable layers for relevant categories including:

- Terrain.
- Water.
- Roads.
- Buildings.
- Obstacles and vegetation.
- Furniture and indoor objects.

Support:

- Show/hide.
- Lock/unlock.
- Selection.
- Editing.
- Layer ordering.
- Direct object manipulation.

Layer membership and parent-child scene hierarchy must remain separate concepts.

## 2.6 Rivers and lakes

Allow drawing rivers and lakes in 2D or 3D.

Support two modes:

- Non-destructive water layers.
- Water construction that modifies terrain, including riverbeds and lake basins.

Terrain modification and water creation must be reversible together.

## 2.7 Roads and paths

Support:

- Drawing paths.
- Editing path control points.
- Curved paths.
- Road templates.
- Adjustable road dimensions.
- Road length measurement.

Roads may follow existing terrain or optionally grade/cut/fill terrain.

Do not confuse V1 navigation routes with physical road geometry.

## 2.8 Buildings and interiors

Support:

- Drawing building footprints in 2D.
- Extruding editable 3D building masses.
- Building height controls.
- Floor-count controls.
- Imported building models.
- Per-floor editing.
- Room editing.
- Furniture placement.
- Cutaway/dollhouse visualization.

Required hierarchy:

**WorldMap → Building → Floor → Room → Furniture**

Cutaway must be a visualization mode, not a destructive deletion of building content.

## 2.9 Scene objects

Support:

- Placement of models and primitives.
- Trees.
- Fences.
- Obstacles.
- Furniture.
- Generation of repeated objects along paths.
- Generation of objects inside selected areas.

Every object should remain independently editable where appropriate.

Support:

`FOLLOW_TERRAIN`

and

`FIXED_WORLD`

elevation modes.

Replacing a geometric placeholder with a detailed model must preserve stable object identity and relevant hierarchy.

## 2.10 Saving and history

Implement:

- Manual Save.
- Unsaved-changes indicator.
- Save / Don't Save / Cancel when leaving dirty documents.
- Undo/redo.
- Complete immutable saved history.
- Full-map historical restoration.
- Selective object restoration.
- Selective layer restoration.
- Terrain-region restoration.

Historical restoration must never silently overwrite an older immutable revision.

## 2.11 Units and scale

Default to meters and kilometers.

Allow user-defined abstract scale.

Distinguish between:

- Display-only unit conversion.
- Actual uniform geometry rescaling.

Geometry rescaling must propagate consistently through terrain, objects, roads, waterways, buildings, floors, rooms, furniture and appropriate anchors.

Preview the operation and make it undoable.

## 2.12 Exporting

Support:

- Native editable WorldMap package.
- GLB.
- glTF.
- OBJ.
- Whole-map export.
- Selected-region export.
- Global-coordinate export.
- Local-scene-coordinate export.
- Merged geometry export.
- Separate-object export.
- Geometry-only export.
- Supported colors, materials and textures.

Terrain and continuous paths must be clipped to the selected region.

Buildings intersecting a selected region must be retained whole with their descendants and relevant dependencies.

Disclose format limitations honestly.

## 2.13 Natural-language scene generation

The user approved generating a **complete fictional scene**, not merely terrain.

A prompt may describe:

- Mountains.
- Valleys.
- Rivers.
- Lakes.
- Roads.
- Buildings.
- Trees.
- Obstacles.
- Scene layout.

Generated output must contain independently editable semantic elements.

Default building and object representations may be editable geometric placeholders.

Important elements may later be replaced with detailed models.

Require preview and explicit acceptance before applying generated changes.

Accepted generation must form one undoable operation or atomic command batch.

Saving remains manual.

---

# 3. PHASE 2C — RELIABLE PERSISTENCE AND HISTORY

## Objective

Implement the complete foundational persistence mechanism for WorldMap V2.

The result must support:

**Edit → Explicit Save → Close → Reopen → Restore**

without losing data or compromising V1.

## 3.1 Database migration preflight

Inspect existing database migrations and the M14 migration state.

Identify potential migration number or registration collisions.

Use additive, namespaced V2 schema changes.

Do not alter already executed migrations.

Do not modify actual user databases.

Use isolated test databases and verified project copies.

If a safe migration registration path cannot be established, stop with:

`DATA_INTEGRITY_BLOCKED`

## 3.2 Authoritative saving

Use the existing single authoritative document session.

Implement explicit manual saving only.

Dirty state must compare actual content with the last acknowledged saved snapshot.

Undoing changes back to saved content must clear dirty state.

A Save acknowledgment for draft revision N must not incorrectly clear later edits at revision N+1.

## 3.3 Immutable storage

Implement:

- Versioned document manifests.
- Immutable terrain chunks.
- Content hashing.
- Verified resource sizes.
- Project-scoped guarded storage.
- Staging before publication.
- SQLite expected-revision compare-and-swap.
- Save idempotency.
- Historical dependency retention.

Filesystem and SQLite must not be treated as a single atomic transaction.

Implement safe ordering, rollback and recovery.

No committed revision may point to missing chunks.

## 3.4 Concurrent sessions

Two sessions editing the same saved revision must not silently overwrite one another.

Use explicit revision conflicts.

A losing session must retain its unsaved draft.

Use unique operation IDs for idempotent retry.

The same operation ID with a different payload must fail.

## 3.5 Complete saved history

Each explicit Save creates a complete immutable snapshot of all fields implemented at that stage.

Support:

- Listing revisions.
- Inspecting revisions.
- Loading revisions.
- Reopening historical revisions.
- Restoring historical content into a new draft.

Restoring revision A while B is current must not delete B.

A new explicit Save creates revision C.

Historical revisions must remain unchanged.

## 3.6 Unsaved exit protection

Implement lifecycle contracts for:

- Map switching.
- Project switching.
- Route changes.
- Project closing.
- Electron window closing.
- Application quitting.

Required decisions:

**Save / Don't Save / Cancel**

A failed Save must preserve the draft and prevent an unsafe exit.

Avoid duplicate close handlers and recursive close loops.

Do not destroy the project session before the decision completes.

If final production host integration cannot be implemented without touching protected M14 code, provide a validated adapter and mark final host integration as pending Claude.

## 3.7 Failure injection

Test at minimum:

- Wrong project.
- Read-only session.
- Stale epoch.
- Revoked sender.
- Forged filesystem path.
- Path traversal.
- Oversized data.
- Missing chunk.
- Hash mismatch.
- Save conflict.
- Lost acknowledgment.
- Duplicate operation IDs.
- Staging failure.
- Blob publication failure.
- Database rollback.
- Crash before commit.
- Crash after publication but before DB commit.
- Repeated recovery.
- Historical dependency retention.
- Garbage collection reachability.

No failed operation may leave a falsely committed complete document.

## Phase 2C acceptance

Demonstrate:

1. Create a map.
2. Edit real elevations.
3. Explicitly save.
4. Close.
5. Reopen.
6. Verify exact persisted elevation and validity values.
7. Create multiple revisions.
8. Restore an older revision.
9. Save the restoration as a new revision.
10. Verify all prior revisions remain unchanged.

Preserve V1 data and packages.

Run relevant native tests, focused regressions, typechecks, lint and builds.

Commit the verified implementation.

Generate:

`docs/world-map-v2/PHASE2C_GATE_REPORT.md`

Automatically proceed to Phase 3 only when storage integrity and security gates pass.

---

# 4. PHASE 3 — TERRAIN GENERATION, IMPORT AND EXPANSION

## Objective

Create the complete terrain sourcing and expansion foundation.

## 4.1 Procedural terrain

Implement deterministic seeded terrain generation.

Record:

- Seed.
- Algorithm version.
- Generation parameters.
- Coordinate system.
- Generated authoritative samples.
- Provenance.

Saved terrain must not depend on future algorithms reproducing an identical output.

## 4.2 Manual expansion

Implement a terrain expansion API supporting:

- Selected direction.
- Selected extent.
- Target bounds.
- Flat extension.
- Natural continuation.

Maintain seamless shared boundaries.

Do not overwrite existing edited terrain.

## 4.3 Automatic expansion

Trigger automatic expansion only when an authorized editing footprint exceeds existing terrain bounds.

A camera movement must never:

- Expand terrain.
- Create a business tile.
- Change the saved document revision.
- Mark the document dirty.

An expansion and its triggering edit must form one reversible command.

## 4.4 Sparse terrain storage

Phase 2A imposed an initial bounded sample allocation.

Do not simply remove the limit or increase it to an arbitrary enormous value.

Implement a validated sparse, paged or streamed storage model appropriate for larger worlds.

Requirements include:

- Negative tile coordinates.
- Shared boundary ownership.
- Seam continuity.
- Memory budgets.
- Disk budgets.
- Tile loading.
- Derived cache eviction.
- Safe cancellation.
- Revision-aware async work.
- Floating display origin where necessary.

## 4.5 Flat and natural continuation

For natural continuation:

- Preserve old boundary elevations.
- Use deterministic continuation.
- Avoid editing old terrain unexpectedly.

For flat continuation:

- Handle non-flat existing borders explicitly.
- Support a documented transition method.
- Do not silently introduce elevation discontinuities.

## 4.6 Heightmap import

Support validated heightmap raster input.

Inspect actual existing format support before implementation.

Where supported, handle relevant 8-bit and 16-bit data with explicit interpretation.

Require:

- Resolution.
- Pixel spacing.
- Units.
- Elevation mapping.
- Axis orientation.
- NoData handling.
- Import bounds.
- Resource budgets.

Do not assume grayscale values represent meters.

## 4.7 Model import

Support the approved GLB, glTF and OBJ workflows through secure existing import facilities where possible.

Allow the user to:

- Retain an independent model.
- Request conversion to editable terrain.

For conversion, validate:

- Transforms.
- Units.
- Coordinate axes.
- Surface coverage.
- Multiple intersections.
- Holes.
- Overhangs.
- Quantization.
- Precision loss.

Never overwrite the original asset.

## 4.8 Contour and performance improvements

Remove the provisional Phase 2B restriction that only visualizes a fixed elevation band.

Implement configurable contour range and interval behavior.

Preserve triangle-consistent contour geometry.

Test materially larger terrain fixtures.

Measure memory, GPU resources and edit convergence.

Do not extrapolate small-fixture performance to the entire world.

## Phase 3 testing

Cover:

- Four-direction expansion.
- Negative coordinates.
- Diagonal/corner expansion.
- Expansion-order consistency.
- Boundary continuity.
- Terrain normal continuity.
- Expansion undo.
- Editing across new boundaries.
- Deterministic generation.
- Invalid imports.
- Model-conversion diagnostics.
- NoData behavior.
- Budget rejection.
- Cancellation.
- Stale sessions.
- Camera-only navigation not modifying terrain.

Commit and generate:

`docs/world-map-v2/PHASE3_GATE_REPORT.md`

Automatically continue after the required integrity tests pass.

---

# 5. PHASE 4 — COMPLETE SEMANTIC SCENE EDITOR

## Objective

Extend the terrain editor into a structured filmmaking environment editor.

All scene changes must use the unified V2 document, command, revision, undo and Save mechanisms.

## 5.1 Semantic layers

Implement editable layers for the approved scene categories.

Required interactions:

- Create an appropriate layer.
- Select a layer.
- Show/hide.
- Lock/unlock.
- Set active editing layer.
- Order layers where supported.
- Select associated objects.
- Edit eligible contents.

A hidden layer must not lose data.

A locked layer must reject unauthorized edits.

## 5.2 Scene object graph

Implement stable object identities.

Support:

- Parent-child relationships.
- Layer membership.
- Position.
- Rotation.
- Scale.
- Representation.
- Asset references.
- Object dependencies.
- Project containment.

Do not double-apply parent scaling.

Do not import V1 object-count or hierarchy-depth limits as unexplained universal V2 limits.

New limits must be explicit, validated and tested.

## 5.3 Terrain attachment

Implement:

`FOLLOW_TERRAIN`

`FIXED_WORLD`

Root objects attached to terrain must respond to elevation changes correctly.

Floors, rooms and furniture must maintain appropriate local transformations relative to parent objects.

Missing height samples must produce explicit unresolved attachment behavior.

## 5.4 Roads

Implement:

- Road path creation.
- Editable control points.
- Curved or segmented paths.
- Width adjustments.
- Terrain-following placement.
- Optional terrain grading.
- Length measurement.
- 2D and 3D editing controls.

Terrain grading and road creation must be undone together.

## 5.5 Rivers and lakes

Implement:

- River path creation.
- Lake area creation.
- Width and elevation editing.
- Non-destructive overlays.
- Optional riverbed carving.
- Optional lake-basin creation.

Water construction and terrain modification must be part of an atomic reversible operation.

Do not introduce unrelated fluid simulation.

## 5.6 Obstacles and vegetation

Support primitive/model placement for trees, fences, obstacles and relevant objects.

Also support arrangement generation using:

- Points.
- Paths.
- Areas.
- Explicit density or spacing parameters.

Generated objects must remain addressable and editable where required.

Enforce resource budgets.

## 5.7 Buildings

Support polygon footprints.

Convert valid footprints into adjustable 3D building masses.

Provide:

- Building height.
- Floor count.
- Position and rotation.
- Terrain attachment.
- Imported building representations.

Preserve stable building identities.

## 5.8 Floors, rooms and furniture

Implement:

**WorldMap → Building → Floor → Room → Furniture**

Required capabilities:

- Select individual floors.
- Edit floor geometry or supported layouts.
- Create and edit rooms.
- Place and transform furniture.
- Preserve floor-relative coordinates.
- Show cutaway/dollhouse views.
- Restore complete building visibility.

Cutaway is a visualization operation, not content deletion.

## 5.9 Slope and control-point editing

Complete the approved terrain-editing requirements still missing after Phase 2B.

Implement:

- Precise slope constraints.
- Elevation control points.
- Validated deterministic solver behavior.
- Preview before committing.
- Exact undo/redo.
- Integration with explicit Save.

If final Open Design controls are unavailable, provide functional engineering controls without claiming visual approval.

## 5.10 Selective history restoration

Extend Phase 2C history to support:

- Individual objects.
- Object subtrees.
- Entire layers.
- Selected terrain regions.

Preview affected dependencies.

Handle missing parents and assets explicitly.

Reject unsafe stale-revision operations.

Apply restoration as one reversible command.

Persist only after explicit Save.

## 5.11 Units and world rescaling

Implement display-unit conversion independently from actual geometry rescaling.

Geometry rescale must handle:

- Terrain horizontal spacing.
- Elevation.
- Object positions.
- Object dimensions.
- Roads.
- Rivers and lakes.
- Building geometry.
- Floor spacing.
- Rooms.
- Furniture.
- Relevant anchors.

Preview the scope and effects.

Avoid double scaling nested objects.

If external Place/Location references cannot be safely updated, block or require an explicit supported detachment procedure.

Do not modify sealed domain modules without authorization.

## 5.12 Standalone engineering workbench

Create functional engineering UI controls for:

- 2D contour/shaded switching.
- 3D terrain navigation.
- Terrain brushes.
- Numeric elevation.
- Slope/control-point editing.
- Layer management.
- Object selection.
- Object transforms.
- Roads and waterways.
- Buildings and interiors.
- Cutaway.
- Undo/redo.
- Manual Save.
- History preview.

This remains a standalone WorldMap V2 engineering workbench.

**Do not replace the M14 production WorldMap interface.**

## Phase 4 testing

Test:

- 2D and 3D editing.
- Layer locking and visibility.
- Object picking.
- Parent-child transforms.
- Terrain-following behavior.
- Fixed elevation behavior.
- Road terrain grading.
- Riverbed carving.
- Building creation.
- Floor/room/furniture containment.
- Cutaway without deletion.
- Asset replacement.
- Selective history restore.
- Dependency conflicts.
- Geometry rescale and undo.
- V1 regression.
- Actual browser interactions and screenshots.

Commit and generate:

`docs/world-map-v2/PHASE4_GATE_REPORT.md`

Continue automatically when required integrity tests pass.

---

# 6. PHASE 5 — MAP PACKAGE, GLOBAL LIBRARY AND 3D EXPORT

## Objective

Complete portable editable map data and actual 3D model exporting.

## 6.1 Native editable WorldMap package

Implement a versioned V2 package.

Include:

- Terrain data.
- Terrain chunks.
- Semantic layers.
- Objects.
- Paths.
- Coordinate contracts.
- Units.
- Materials.
- Asset dependencies.
- Historical revisions.
- Provenance.
- Hash and resource size validation.

Default full packages must include retained saved history and required dependencies.

An optional current-revision-only package must disclose that historical content is omitted.

Do not mislabel V1 package 1.0/1.1 as V2.

## 6.2 Package import

Support importing the V2 package into a fresh independent project.

Required behavior:

- Validate package structure.
- Validate resource hashes.
- Validate references.
- Remap internal IDs.
- Preserve correct project isolation.
- Reject path traversal.
- Reject malicious archives.
- Reject unsupported mandatory schema.
- Reject over-budget resource expansion.
- Reject dangling references.
- Avoid partial commits.

Verify offline round-trip behavior.

## 6.3 Global map library

Implement a reusable global map template system.

A template must contain the necessary map content and dependencies.

When inserted into a project:

- Create independent project-local identities.
- Preserve exact required assets.
- Avoid shared mutable state.
- Ensure edits to the copy do not affect the original.
- Ensure edits to the original do not alter earlier copies.

Test independent project copies.

## 6.4 GLB / glTF / OBJ export

Implement actual geometry export.

Supported formats:

`GLB`

`glTF`

`OBJ`

Output must be parseable by an independent compatible parser.

A JSON metadata file alone is not a valid geometry export.

Include supported geometry, coordinates, normals and materials.

Provide accurate loss or limitation reporting.

## 6.5 Export region selection

Support:

- Entire world.
- Rectangle selection.
- Polygonal selected region.

Terrain and continuous paths must be geometrically clipped at the selected boundary.

Any building intersecting the selected region must be retained whole, including floor, room and furniture dependencies.

Explain if the final exported bounds exceed the selected boundary because of retained buildings.

## 6.6 Coordinate modes

Support:

- Original global world coordinates.
- Independent local scene coordinates.

Record reversible source-to-export transforms.

Do not confuse a temporary GPU floating display origin with authoritative world coordinates.

## 6.7 Scene organization

Support:

- Combined geometry.
- Separate named objects.
- Layer or hierarchy preservation where the format supports it.

Provide an appropriate sidecar mapping where necessary.

Disclose OBJ hierarchy limitations.

## 6.8 Materials and textures

Support:

- Geometry only.
- Geometry with supported colors/materials.
- Geometry with supported textures.

Ensure glTF external resource references and OBJ companion materials/textures are bundled correctly.

Never silently claim unsupported material features were preserved.

## 6.9 Export job safety

Implement:

- Progress reporting.
- Resource budgets.
- Cancellation.
- Temporary staging.
- Verified final publication.
- Failure cleanup.

A cancelled or failed operation must not produce a misleading completed output.

## Phase 5 testing

Test:

- Full native package round-trip.
- Historical revision retention.
- Fresh-project offline import.
- Asset pinning.
- Project isolation.
- Global library copy independence.
- Package corruption rejection.
- Path traversal protection.
- Terrain clipping.
- Road and river clipping.
- Whole-building preservation.
- Local/global coordinate consistency.
- Merged/separate outputs.
- Texture dependency completeness.
- Independent GLB parsing.
- Independent glTF parsing.
- Independent OBJ parsing.
- Cancellation and failure recovery.

Commit and generate:

`docs/world-map-v2/PHASE5_GATE_REPORT.md`

Continue automatically when portability, security and parsing gates pass.

---

# 7. PHASE 6 — NATURAL-LANGUAGE COMPLETE SCENE GENERATION

## Objective

Enable the user to describe a complete fictional location and obtain editable WorldMap content.

The result must not be a static screenshot or a single uneditable mesh.

## 7.1 Generation contracts

Implement validated, versioned contracts equivalent to:

`GenerateSceneRequest`

`ScenePlan`

Include:

- Prompt text.
- Project and map identities.
- Target region.
- Document revision.
- Units.
- Allowed scene elements.
- Resource budgets.
- Generation provenance.
- Provider capability information.

## 7.2 Provider integration

Use the existing secure API configuration and Main-process provider boundaries wherever genuinely supported.

Do not change Director Core.

Do not expose API keys in the renderer.

Do not invent credentials, model names, vendor SDK functionality or guaranteed generation quality.

Inspect the actual available provider integrations.

Implement a real provider route only when a supported interface and the necessary authorization exist.

If no live provider is available:

- Implement a deterministic offline mock.
- Return explicit NOT_CONFIGURED for unavailable live execution.
- Mark live provider E2E as NOT_TESTED or NOT_CONFIGURED.
- Do not represent mock generation as live AI functionality.

## 7.3 ScenePlan validation

Treat all provider output as untrusted data.

Reject:

- Executable code.
- SQL.
- Arbitrary filesystem paths.
- Invalid hierarchy.
- Parent cycles.
- Invalid asset references.
- Excessive geometry.
- Invalid units.
- Unsafe transforms.
- Over-budget content.
- Wrong-project results.
- Stale-session results.

Invalid generation must never partially modify the map.

## 7.4 Complete generated scenes

A valid generated scene may contain:

- Terrain.
- Mountains and valleys.
- Rivers.
- Lakes.
- Roads.
- Building footprints.
- Floors and rooms where supported.
- Trees.
- Obstacles.
- Furniture placeholders.
- Semantic layers.

All supported generated elements must remain independently editable.

## 7.5 Preview and acceptance

Support:

- Generate a new map.
- Add content to an existing map or selected region.
- Replace selected content only with explicit confirmation.
- Preview generated differences.
- Accept.
- Reject.
- Cancel.

Generation must not automatically overwrite the existing scene.

Accepted content must enter the same authoritative document through validated commands.

Apply as one undoable batch.

Manual Save is still required for persistence.

## 7.6 Model replacement

Allow important generated placeholders to be replaced by detailed imported models.

Preserve:

- Stable object ID.
- Parent and child relationships.
- Terrain anchoring.
- Relevant transforms.
- Existing dependencies.

## 7.7 Async lifecycle safety

Handle:

- Provider timeouts.
- Network failures.
- Cancellation.
- Project switching.
- Map switching.
- Stale responses.
- Resource limits.
- Invalid results.

Detached asynchronous generation must never mutate the wrong document.

## Phase 6 testing

Test:

- Offline deterministic scene generation.
- Scene schema validation.
- Complete editable layer creation.
- Invalid provider output.
- Malicious data rejection.
- Excessively large responses.
- Missing assets.
- Parent cycles.
- Cancel and timeout.
- Stale sessions.
- Project switching.
- Preview/accept/reject.
- Atomic rollback.
- Undo.
- Manual Save and historical recovery.
- Independent editing after generation.
- Detailed model replacement.

Test real providers only if they are actually configured and authorized.

Commit and generate:

`docs/world-map-v2/PHASE6_GATE_REPORT.md`

Then proceed to final engineering consolidation.

---

# 8. FINAL ENGINEERING CONSOLIDATION

After completing the safe independent engineering phases, perform a combined audit of WorldMap V2.

## 8.1 Complete workflow verification

Verify that the delivered components work together within one V2 document/session.

Required representative workflows:

1. Create a new map.
2. Edit terrain in 2D.
3. Verify 3D synchronization.
4. Edit terrain in 3D.
5. Verify 2D synchronization.
6. Add roads, water, buildings and objects.
7. Perform undo/redo.
8. Explicitly save.
9. Close and reopen.
10. Inspect saved revisions.
11. Restore selected historical content.
12. Expand terrain.
13. Import a heightmap and model.
14. Export an editable WorldMap package.
15. Import that package into a fresh project.
16. Export actual GLB, glTF and OBJ models.
17. Generate and accept an editable fictional scene.
18. Verify cancellation, error and rollback behavior.

If any workflow depends on unfinished production integration, label that exact boundary as pending rather than pretending it passed.

## 8.2 Performance verification

Test scenarios materially larger than the Phase 2B 65×65 sample fixture.

Record:

- Hardware.
- OS.
- CPU.
- GPU.
- Viewport and DPR.
- Terrain dimensions.
- Tile count.
- Object count.
- Memory use.
- GPU resource counts.
- Editing convergence.
- Frame/presentation metrics when measurable.
- Save and load time.
- Export time.
- Resource cleanup.
- Repeated mount/unmount behavior.

Do not claim full-size performance requirements are satisfied based only on a small fixture.

## 8.3 Actual visual evidence

Capture reproducible screenshots showing:

- 2D contour terrain.
- 2D shaded terrain.
- 3D terrain.
- Mountain and valley.
- 2D edit reflected in 3D.
- 3D edit reflected in 2D.
- Roads.
- Rivers and carved terrain.
- Building layout.
- Floor and room editing.
- Cutaway view.
- Layer visibility.
- History restoration.
- Selected export region.
- Generated fictional scene.

Store captures within the worktree:

`.tmp/evidence/`

Provide reproduction commands.

## 8.4 Electron verification

Attempt safe isolated Electron verification where compatible with repository architecture.

Use disposable test project/user-data contexts.

Do not modify existing real user data.

If final M14 integration is required to exercise a specific workflow, document it as:

`PENDING_CLAUDE_INTEGRATION`

Do not make unauthorized production changes to force the test to pass.

## 8.5 Final lint and regression

Address relevant remaining Phase 2B lint warnings when touching those modules.

Do not disable rules to hide defects.

Run:

- Focused feature tests.
- Cross-module regression.
- Required native DB and IO tests.
- Typechecks.
- Lint.
- Builds.
- Applicable runtime tests.

Run broader regression once after the consolidated changes, not after every source edit.

Record actual commands, counts and exit codes.

---

# 9. OPEN DESIGN DEPENDENCY

The final TopoExport-style UI design is separately owned by Open Design.

Its approved final handoff was not available in the most recently accepted Phase 2B report.

Therefore:

1. Implement functional engineering controls.
2. Label provisional UI clearly.
3. Do not pretend temporary styling is the final design.
4. Do not invent TopoExport shortcuts or visual measurements.
5. Produce a complete inventory of controls and their connected operations.
6. Document every UI integration requirement for Open Design and Claude Code.

The inventory must include:

- 2D modes.
- 3D navigation.
- Brush controls.
- Numeric and slope editing.
- Control points.
- Layer panel.
- Object selection.
- Object hierarchy.
- Building/floor/room editing.
- Save and dirty state.
- History.
- Import.
- Export.
- Natural-language generation.
- Error and progress states.

If an approved design package is available during execution, verify its provenance before applying it.

Do not modify M14 production UI without a separate authorization.

If the design is unavailable, report:

`WMV2_TOPOEXPORT_VISUAL_APPROVAL=PENDING_EXTERNAL_APPROVAL`

Continue safe independent engineering.

---

# 10. QUALITY CONTROL AND AUTOMATIC CONTINUATION

For each phase:

1. Verify the starting branch and commit.
2. Inspect the required contracts.
3. Write a short implementation plan.
4. Implement coherent development batches.
5. Run focused tests after meaningful batches.
6. Fix failing tests.
7. Run required static checks and builds.
8. Validate failure and rollback behavior.
9. Record actual evidence.
10. Commit the verified result.
11. Write the phase report.
12. Continue automatically when mandatory integrity requirements pass.

**Do not request another user instruction for routine progression from Phase 2C to Phase 6.**

## Failure severity

**P0 — Mandatory stop**

Examples:

- Data loss.
- Corrupted historical revisions.
- Cross-project data leakage.
- Path traversal vulnerability.
- Committed missing blobs.
- Unauthorized real database changes.
- Protected Git history modification.

**P1 — Mandatory stop when unsafe to continue**

Examples:

- Unresolved incompatible schema.
- Unsafe migration conflict.
- Central persistence failure.
- Unbounded data corruption risk.
- Essential authorization missing for the dependent operation.

**P2 — Document and continue where safe**

Examples:

- Noncritical visual mismatch.
- Nonblocking lint warning.
- Large-world performance not yet measured.
- Final Open Design approval pending.
- Live AI provider not configured.
- Production integration reserved for Claude Code.

A missing final UI design is not permission to falsify visual completion.

A missing live provider is not permission to claim mock results as a live generation success.

If an independent reviewer is unavailable, disclose that rather than claiming independent review passed.

---

# 11. REQUIRED REPORTS AND DELIVERABLES

Create durable reports in the independent continuation worktree.

Required reports:

`docs/world-map-v2/FULL_CONTINUOUS_IMPLEMENTATION_PLAN.md`

`docs/world-map-v2/PHASE2C_GATE_REPORT.md`

`docs/world-map-v2/PHASE3_GATE_REPORT.md`

`docs/world-map-v2/PHASE4_GATE_REPORT.md`

`docs/world-map-v2/PHASE5_GATE_REPORT.md`

`docs/world-map-v2/PHASE6_GATE_REPORT.md`

`docs/world-map-v2/UNIFIED_WORLD_INTERFACE_ATLAS.md`

`docs/world-map-v2/WORLDMAP_V2_OPEN_DESIGN_UI_GAPS.md`

[WorldMap V2 engineering and verification report](ENGINEERING_VERIFICATION.md)

## Each phase report must include

- Worktree.
- Branch.
- Starting commit.
- Implementation commit.
- Changed files.
- Implemented interfaces.
- Actual completed functionality.
- Partial functionality.
- Unimplemented functionality.
- Tests and exit codes.
- Build results.
- Runtime evidence.
- Data compatibility.
- Security and rollback results.
- Performance observations.
- Remaining risks.
- Protected repository verification.

Use truthful statuses:

`PASS`

`PARTIAL`

`FAIL`

`BLOCKED`

`NOT_IMPLEMENTED`

`NOT_TESTED`

`NOT_CONFIGURED`

`PENDING_EXTERNAL_APPROVAL`

## Final report

The final report must include:

**A. Engineering status**

ENGINEERING_COMPLETE / PARTIAL / BLOCKED.

**B. Full requirements matrix**

Every approved WorldMap V2 requirement mapped to source files, tests and its actual status.

**C. Export validation**

Real GLB, glTF and OBJ parser results and native map-package round-trip evidence.

**D. Persistence verification**

Save/reopen/history integrity, concurrent sessions and fault injection.

**E. Rendering verification**

Shared revisions, cross-view editing, larger-world performance and lifecycle evidence.

**F. Standalone workbench**

Exact startup command and screenshot paths.

**G. Scene generation**

Real-provider versus offline-mock capabilities and verification status.

**H. Remaining external work**

Open Design approval and Claude integration requirements.

**I. Git state**

Exact final commit hashes, clean worktree status and protected branch verification.

**J. Claude Code integration handoff**

Required APIs, IPC/preload/Main registration, migrations, lifecycle hooks, route boundaries, UI integration and regression tests.

## Required final status flags

WMV2_PHASE2C_PERSISTENCE

WMV2_PHASE2C_EXIT_GUARD

WMV2_PHASE3_IMPORT_AND_EXPANSION

WMV2_PHASE4_SEMANTIC_EDITOR

WMV2_PHASE4_SLOPE_AND_CONTROL_POINTS

WMV2_PHASE4_SELECTIVE_HISTORY

WMV2_PHASE5_EDITABLE_PACKAGE

WMV2_PHASE5_GLB_GLTF_OBJ

WMV2_PHASE5_GLOBAL_LIBRARY

WMV2_PHASE6_SCENE_PLAN

WMV2_PHASE6_LIVE_PROVIDER

WMV2_2D_3D_SHARED_REVISION

WMV2_LARGE_WORLD_PERFORMANCE

WMV2_REAL_ELECTRON_STANDALONE

WMV2_TOPOEXPORT_VISUAL_APPROVAL

WMV2_M14_INTEGRATION

WMV2_MAIN_MERGE

WMV2_FINAL_ENGINEERING_STATUS

Do not set M14 integration or main merge to PASS because they are not authorized in this assignment.

---

# 12. FINAL STOP CONDITIONS

After completing all safely executable phases, verification, clean commits and technical documentation:

**STOP.**

Do not:

- Merge into main.
- Merge into M14.
- Push without authorization.
- Release.
- Deploy.
- Rewrite sealed history.
- Start Claude integration automatically.
- Modify Director Core.
- Modify FACS.
- Replace the final production UI.

Return a concise final report containing:

1. Exact branch and final commit hash.
2. Overall engineering status.
3. Status of each phase.
4. Number of passed, failed and skipped tests.
5. Verified saved-history integrity.
6. Export results.
7. Real runtime evidence.
8. Workbench startup command.
9. Paths to all reports and screenshots.
10. Remaining Open Design requirements.
11. Remaining Claude integration requirements.
12. Confirmation that protected branches and worktrees are unchanged.

If all required independent engineering integrity and security gates have passed, conclude with:

**READY FOR CHATGPT ACCEPTANCE REVIEW AND USER-AUTHORIZED CLAUDE INTEGRATION HANDOFF**

If mandatory gates are blocked, conclude with:

**BLOCKED — USER OR ARCHITECTURE DECISION REQUIRED**

If only a subset is implemented and verified, conclude with:

**PARTIAL — REMAINING WORK DOCUMENTED**

Do not misrepresent incomplete functionality as engineering completion.

---

# FINAL EXECUTION DIRECTIVE

Begin immediately with the Git and migration preflight.

Continue through Phase 2C, Phase 3, Phase 4, Phase 5 and Phase 6 without requesting another routine instruction.

Maintain resumable checkpoints and complete evidence at every gate.

Stop only when a mandatory safety blocker occurs or after all safe independent engineering work and reporting are complete.

The final WorldMap V2 must remain isolated from the protected production workstation until ChatGPT acceptance review and a separate user-authorized Claude Code integration task.

**END OF ONE-SHOT CONTINUOUS DEVELOPMENT INSTRUCTION.**
