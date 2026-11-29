# Phase 2B engineering decisions

Parent: 75d524e9247be2940df27f2af00aad148fa278d8 (contains b3ddc378).
No production route, persistence, database or protected source changes.

1. Extend the in-memory session with atomic patch submission. A pointer path is collected until pointerup; cancellation discards it, and a concurrent edit invalidates its original session token. Each gesture produces exactly one undo entry. No frame-dependent painting and no live height preview before commit.
2. Compute brushes from distance to the entire polyline, once per sample, with radial falloff. Smooth uses the original valid 3x3 neighbourhood. Bound path length and changed sample count with explicit failures.
3. Build disposable tile snapshots with a one-sample normal halo, SW–NE triangles, valid-only faces, globally aligned contour levels, consistent finite-difference normals. Both contour and hillshade derive from those same triangles. Float64 world math; Float32 display coordinates relative to the terrain origin.
4. A bounded worker queue builds one tile at a time. Every job/result carries document/project/world-map identity, epoch and revision. Maintain pending dirty tiles across supersession. Retag unchanged tiles only after changed tiles finish. View versions advance only when uploaded/drawn.
5. Isolated Vite development harness, Canvas2D and Three.js surfaces, shared session and editing controller, provisional owned orbit controls. Explicit context loss recovery and disposal.
6. Focused geometry, brush, revision/lifecycle tests, compatible V1 tests, lint/type/build, actual browser captures and measurement where available. Independent code review before commit. Separate report commit references implementation hash.

Visual design remains BLOCKED_BY_DESIGN_HANDOFF. Slope/control-point editing is deferred: requires a constraint/handle interaction contract and a multi-point solver; no existing accepted contract specifies these.
