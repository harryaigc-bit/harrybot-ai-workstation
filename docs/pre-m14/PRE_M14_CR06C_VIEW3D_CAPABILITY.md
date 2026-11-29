# CR-06c — the `view3d` capability

Decision DEC-09b (CR-06c-A, 2026-10-17): the World Map functionality is completed before M14, and a **read-only 3D
terrain preview** is part of it. It lives inside the existing World Map page (`2D 地图` | `3D 预览（只读）`), adds no U1
entry and is not a 3D editor.

## What `capabilities.view3d` means

`hairuibo:worldmap:renderer-load` answers `capabilities.view3d: 'NOT_IMPLEMENTED' | 'READY'`.

| Level | Meaning                                                                                            | Reported as                                      |
| ----- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| L1    | Engine / controller / secure readers work                                                          | not a capability                                 |
| L2    | A development flag could force the switch (removed in CR-06c-B6)                                   | never `READY`                                    |
| L3    | An ordinary user of the production build can reach the read-only preview inside the World Map page | `view3d: 'READY'`                                |
| L4    | 3D terrain editing (picking, sculpting)                                                            | `terrainEditing3d: 'NOT_IMPLEMENTED'` **always** |

`READY` does **not** claim: 3D editing, model sources, GIS, B14 portability, or that every terrain is previewable.
Per-terrain readiness remains `terrainData`, `validation` and the preview's own states (unsupported MODEL-only source,
missing SamplingRecipe, missing historical Placement, unavailable source, ...).

## Authority and consumers

- Main decides: one constant `VIEW3D_READONLY_PREVIEW` in `packages/database/src/services/world-map-integration-service.ts`.
  It is never computed from, or exported to, the Renderer. Rollback = set it back to `'NOT_IMPLEMENTED'` (the switch
  disappears at the next renderer-load; no Renderer change).
- The World Map page reads `capabilities.view3d` once per (project, map) identity through the typed
  `loadWorldMapRendererView` adapter (`renderer/world-map/worldMapApi.ts`) and offers the switch only for an explicit
  `'READY'` with an open project and an active map. A rejected, malformed, pending or foreign-identity answer means no
  switch. No URL, storage, shortcut or developer-flag bypass exists.
- The host chunk is always emitted but requested only when the user first chooses 3D; the main renderer chunk contains
  no Three.js (checked by `apps/desktop/tests/world-map-3d/cr06c-bundle-audit.mjs`).

## Commits (integration/cr06c-public-preview)

Contract preparation (type widening, constant still `NOT_IMPLEMENTED`) -> B3 renderer visibility -> B6 removal of the
development gate -> **B4 activation (one constant line plus pinned tests / smokes / docs)**. The activation commit is
independently revertible.
