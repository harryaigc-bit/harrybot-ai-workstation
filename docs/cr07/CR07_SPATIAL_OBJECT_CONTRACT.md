# CR-07 — unified spatial object contract (Phases B, C, I)

Source of truth: `packages/shared-types/src/spatial-object.ts` (types, limits, validation, transform math, edit operations). Used by Main (authoritative validation on save) and by the Renderer (draft, immediate feedback). No Three.js dependency.

## Coordinate frame and conversions

- **Map frame** (storage and all math): x EAST, y NORTH, z UP, meters, right-handed (same as `WORLD_MAP_COORDINATE_FRAME`).
- **3D display frame** (renderer only): X east, Y up, Z = −north, rebased by the session display origin `(E0, N0, H0)`: `display = (x − E0, z − H0, N0 − y)` — the same rule as the terrain placement adapter. Display coordinates are never persisted.
- **2D view** shows the plan projection: world x/y of an object, world yaw, footprint `size.x × size.y`. 2D tools only change x, y, yaw and the footprint size; **z, pitch, roll and size.z are never touched by a 2D operation** (tested).
- Rotation: degrees, intrinsic order **Z-X-Y** (yaw about up, pitch about the local east axis, roll about the local north axis). Normalized: yaw, roll in (−180, 180], pitch in [−90, 90].

## SpatialObject (schema version 1)

`id` (stable, `^[A-Za-z0-9_-]{8,64}$`), `projectId`, `worldMapId`, `kind`, `name` (1–80), `parentId | null`, `transform {position{x,y,z}, rotation{yaw,pitch,roll}}` **local to the parent**, `size {x,y,z}` (meters, 0.01–100000; resizing does not scale children), `representation`, `sortOrder`, `schemaVersion: 1`.
Limits: |position| ≤ 1e6 m, ≤ 5000 objects per map, depth ≤ 4, river ≤ 256 points.

### Kinds and hierarchy (Phase C)

| kind                                                                                                                                                                                                                                                                                                                                                                                | parent                | default representation                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------- |
| `OBSTACLE`, `MOUNTAIN`, `RIVER`, `BUILDING`                                                                                                                                                                                                                                                                                                                                         | none (WorldMap level) | `BOX`/`CYLINDER`, `CONE`, `PATH`, `BOX` (translucent) |
| `FLOOR`                                                                                                                                                                                                                                                                                                                                                                             | `BUILDING`            | `BOX` slab                                            |
| `ROOM`                                                                                                                                                                                                                                                                                                                                                                              | `FLOOR`               | `ROOM_SHELL` (open-top walls)                         |
| `FURNITURE`                                                                                                                                                                                                                                                                                                                                                                         | `ROOM`                | `BOX`/`CYLINDER`                                      |
| Rules enforced by validation (client and Main): parent exists in the same map/project, parent kind allowed, no cycles, unique ids, finite values within limits. Deleting an object deletes its subtree. Re-parenting is allowed only to another valid parent and, by default, **keeps the world transform** (the local transform is recomputed); it can also keep the local values. |

### Composed transforms

`world(child) = world(parent) · local(child)` (rigid, no scale). Moving a parent changes descendants' world transforms without rewriting their stored local transforms (tested). World-space editing (3D drag, 2D drag) converts the desired world transform back to local through the inverse parent world transform.

## Geometry representation (Phase I: replaceable, separate from identity)

`representation` is data, not identity:

- `{type:'PRIMITIVE', shape:'BOX'|'CYLINDER'|'CONE'|'ROOM_SHELL', color:'#rrggbb', opacity?}`
- `{type:'PATH', points:[{x,y}…], width, color}` (river polyline, local plan coordinates)
- `{type:'ASSET_MODEL', assetId, assetVersionId, fallbackShape, color}` — **contract only**: validated and persisted (soft refs `asset_id`/`asset_version_id`), rendered as the fallback primitive until a model loader is wired through the CR-01 exact-byte reader.
  `replaceRepresentation(id, rep)` changes only the representation: id, kind, parent, transform and size are preserved (tested). Renderer meshes are keyed by object id, so a representation change rebuilds the mesh, not the object.

## Shared editing state (Phase D)

One `SpatialDraftStore` per page: objects (by id), selection, tool, saved baseline + revision, dirty flag (deep comparison with the baseline), identity `(projectId, worldMapId, readOnly)`. 2D and 3D read and mutate the same store; every mutation is validated; nothing is persisted until Save. Switching map/project: dirty drafts are never saved or discarded silently — in-page map change asks (save / discard / cancel); an external project change drops the draft **visibly** (notice) and never leaks it; leaving the page parks the draft in memory keyed by project+map and restores it on return (optimistic `expectedRevision` rejects a save over a changed scene). Read-only projects refuse every mutation in the store and in Main.

## Persistence summary

Table `t_world_map_spatial_object`, scene revision table `t_world_map_spatial_scene`, additive migration, whole-scene replace in one transaction on Save, `expectedRevision` check. Details: CR07_PERSISTENCE_AND_MIGRATION.md.
