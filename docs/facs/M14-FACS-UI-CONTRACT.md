# FACS workspace contract for M14

This contract implements the requirements in `FACS_3D_SPECIAL_FINAL_SEAL_WITH_M14_UI_CONTRACT` (2026-10-08). The supplied field list and exclusions are the design input. No separate final Open Design file was available during this task; no layout was inferred from the temporary development pages. This document specifies behavior and data, not M14 visual design.

## Ownership

The workspace belongs to **Database → Expression Library**. There is one Expression Library, one GLOBAL persistence chain and one FACS morph runtime. Canonical data remains read-only. Preview edits change an Expression draft; they never write Canonical definitions.

`HeadPreview.onWorkspaceReady` supplies `FacsWorkspaceController` from `apps/desktop/src/renderer/facs/ui-contract`. Mount one real Three.js preview and retain its action surface. Call `loadFacsWorkspace()` and use `subscribe()` to read fresh snapshots. A host using this handoff owns the draft and must not also supply a competing `facialState` prop. The temporary runtime control panel is hidden for this handoff. The host disposes the preview normally; pending loads/saves cannot replace a newer draft after disposal.

The controller owns the existing `HeadPreviewController` privately. UI consumers receive only business actions and copied, serializable data. No Scene, Mesh, Material, morph array, shape-key index or corrective selector is part of the UI surface. Correctives remain automatic runtime internals. Camera rotation uses the existing OrbitControls; camera persistence uses numeric position/target tuples.

## Actions and snapshots

| Capability                 | Existing or extended action                                                    |
| -------------------------- | ------------------------------------------------------------------------------ |
| Initialize, observe        | `loadFacsWorkspace`, `subscribe`, `getCapabilities`                            |
| Browse Canonical cards     | `getCanonicalAUs`, `getAUState`, `selectAU`                                    |
| Exact continuous intensity | `setAU(auId,value)`                                                            |
| Independent left/right     | `setAUSide(auId,left,right)`                                                   |
| Active AU collection       | `getActiveAUs`, `removeActiveAU`, `resetAU`, `resetAll`                        |
| Preview                    | `getPreviewState`, `restoreCameraState`                                        |
| Create/edit draft          | `createExpressionDraft`, `updateExpressionDraft`                               |
| Dynamic phase              | `selectPhase`, `setPhaseDuration(phase,durationSeconds)`                       |
| Expression Library         | `loadExpression`, `saveExpression`, `getExpressionList`, `getExpressionDetail` |
| System/user ownership      | `duplicateSystemExpressionToUser`, `deleteUserExpression`                      |
| Navigation restoration     | `getWorkspaceState`, `restoreWorkspaceState`                                   |

Synchronous mutation methods return success/failure and expose a diagnostic `error` in preview/workspace state. `loadExpression` and restore/delete return promises of success/failure. Save returns a persisted record or null. List/detail are asynchronous reads and may reject with a diagnostic error; the calling list/detail host should present that error. Load status, empty state, dirty state and interrupted operations are explicit. Invalid values do not overwrite the previous valid morph state.

The 31 AU ViewModels derive IDs, names, descriptions, facial region and side support from the existing sealed Canonical data transported with the runtime asset contract. They include current/left/right values, enabled, available, active, dirty and `canonicalReadOnly`. They do not derive 132 user controls from the GLB. AU46 supports a single active side; both nonzero values are rejected. AU43/AU45 share the formal closure targets; their composition and the 46 correctives are computed by the existing runtime.

All intensities use domain numbers in [0,1], including precise input such as 0.123456. Explicit bilateral mode and independent paired L/R mode remain distinct: equality of the two side values does not change morph topology or driver selection. A reset removes active values from every phase and base composition and zeros automatic correctives.

## Expression data and persistence

The existing `ExpressionDraft` and `ExpressionDraftContentDto` are the editable and persisted formats. Professional detail includes name, description, category, STATIC/DYNAMIC mode, AU composition, intensity/laterality, facialRegion, gaze/blink/lips/jaw fields, emotion/narrative context, acting notes (`performanceDescription` in storage), prompt description, tags and asset references. Reference roles use existing `FACE_REFERENCE` and `PERFORMANCE_VIDEO` associations and Asset IDs; arbitrary filesystem paths are rejected. Created/updated metadata comes from the domain service. Source and editable state derive from persisted identity; callers cannot set built-in status.

STATIC stores base composition. DYNAMIC uses the existing ordered ONSET, PEAK, HOLD, RECOVERY phase schema. `createExpressionDraft('DYNAMIC')` initializes four phases. Existing partial phase records remain readable. Duration is stored as REAL seconds in the existing `duration` column; detail maps it explicitly to `durationSeconds`. Each phase stores AU overrides and independent side pairs. Enabled phase AUs override base AUs; a muted phase override falls back to the base. Draft-only muted entries are excluded from persistence.

Nullable `left_value`/`right_value` columns are added to the existing `t_expression_au` and `t_expression_phase_au` tables by `m08c_facs_final_expression_side_values`. Both absent preserves legacy scalar/laterality behavior; both present preserves independent values. The database rejects incomplete pairs and out-of-range values. One-row-per-AU uniqueness is unchanged. The existing Expression resolver also returns paired values. No new FACS table or second library is created.

The existing authoring preload/IPC load/save routes invoke `ExpressionAuthoringService` and `ExpressionService`. Main validates the clean payload, then saves metadata, AU composition, phases, existing DatabaseEntry tags and existing Expression asset references in one transaction. There is no selectable target database. System rows are guarded in the domain; system knowledge records have no write route. Knowledge descriptors without intensities are shown as read-only references; only an explicit user copy receives the existing editable default intensities.

## State restoration

Version 1 snapshots contain the existing workspace reducer state, draft and baseline, current Expression identity, selected AU/phase, all phase edits/durations, camera state, dirty/loading/error. No Three.js objects are serialized. Restore validates the draft, selection and camera and rechecks persisted identity. System content is refreshed from its read-only source. An interrupted save becomes editable dirty state; an interrupted read is diagnosed/retried. Late asynchronous responses cannot replace a newer draft.

The application shell retains unsaved sessions in its existing React-owned state across page navigation, including U1/U2 return. Saving a new expression preserves its identity; a subsequent New Expression entry does not overwrite it. These unsaved sessions are not silently written to the library and are not promised across process termination. Explicitly saved expressions reload after desktop restart.

## Exclusions

No M14 layout, card styling, navigation redesign, import/export entry, second preview, SVG head, head pose, manual corrective controls or production-asset edits are included. Future M14 consumers should use the public contract rather than the temporary panel's React implementation or runtime internals.
