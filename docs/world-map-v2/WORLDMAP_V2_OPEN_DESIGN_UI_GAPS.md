# Open Design and production UI handoff gaps

Final safety source: `6cdd435ae82be5e6523723d005c34af6758c657b`.
[FINAL_SAFETY_INTEGRATION_HANDOFF.md](FINAL_SAFETY_INTEGRATION_HANDOFF.md) adds actual
checkpoint/seed progress, verified recovery, chunk/quota errors and safe cleanup
states for the existing Promote/Resume/Save controls. Larger supported assets now
use bounded Main-owned chunks. Final Open Design controls and visuals still need
external approval; `workstation.html` has not been changed.

`WMV2_TOPOEXPORT_VISUAL_APPROVAL=PENDING_EXTERNAL_APPROVAL`.
No approved final Open Design package or authenticated TopoExport measurement set was supplied.
Candidate captures come from the actual isolated workbench; none is a claimed screenshot match.
No Open Design files, M14 page, FACS or Director Core were modified.

Unified engineering source: `c2d0fa078915f451569652ee32f7b13f3a65bcf4`, branch
`codex/worldmap-v2-unified-world`. Direct paths/polygons, vertex/object handles and
export-region selection now work in the standalone normal and unified paged workflows.
The unified document shares terrain/scene revision, history and manual Save; viewport
navigation streams bounded tiles instead of changing business bounds. Exact current
control/API mapping: [UNIFIED_WORLD_INTERFACE_ATLAS.md](UNIFIED_WORLD_INTERFACE_ATLAS.md).
None of these engineering controls modifies or self-approves the final `workstation.html`.

## Connected engineering controls

| Workbench surface                 | Connected operation / state                                                                                                                                                                                        | Required final design work                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 2D mode selector                  | Contours / triangle hillshade, configurable global range/interval                                                                                                                                                  | Approved palette, line weights, legend, labels, contrast, selection feedback                            |
| 3D Navigate mode                  | Owned orbit/pan/zoom/tilt, reset and object focus                                                                                                                                                                  | Final pointer/keyboard bindings, camera parameters, focus framing and affordances                       |
| Brush controls                    | Raise/lower/flatten/smooth; radius/strength/height; one undo per spatial stroke                                                                                                                                    | Cursor/radius preview, pressure/accessibility, cancel/preview feedback                                  |
| Numeric readout                   | Authoritative East/North/height and explicit NoData/outside                                                                                                                                                        | Numeric entry/readout format, units, validation positioning                                             |
| Terrain sources                   | Blank/seeded proposal, accept/reject; raw interpretation for PNG/model conversion                                                                                                                                  | Import dialogs, origin/spacing/unit editing; coverage/loss diagnostics layout                           |
| Expansion                         | Direction/extent, natural/flat, authorized edit footprint                                                                                                                                                          | Boundary preview, budget indication and explicit consent presentation                                   |
| Contour controls                  | Interval/min/max/auto range                                                                                                                                                                                        | Professional legend and dynamic scale behavior                                                          |
| Layer panel                       | Initialize/select/show/hide/lock/unlock/order/active layer                                                                                                                                                         | Layer tree, categories, icons, row selection and bulk operations                                        |
| Object selector / pointer mode    | Select/place/move from either view; focus                                                                                                                                                                          | Visible handles, snapping, multi-selection and production picking feedback                              |
| Object transforms                 | Parent-local E/N/Up, degrees, scale and attachment modes                                                                                                                                                           | Inspector, hierarchy navigation/reparent validation feedback                                            |
| Road/water geometry               | Direct paths/polygons and vertex handles plus numeric/JSON, width/length/curvature, atomic grade/carve, physical road presets; same controls in paged mode                                                         | Approved direct gestures/handle styling, supported road template cards and professional feedback        |
| Building/interior inspector       | Direct footprints, mass height, stable floor identities/count approval, parent-local rooms/furniture, detailed model replacement; unified paged session                                                            | Approved floor/room graph navigation, layout/containment feedback and cutaway styling                   |
| Cutaway/floor controls            | Non-destructive cutaway/floor visualization, restore full building                                                                                                                                                 | Dollhouse controls, visual selection and occlusion styling                                              |
| Precision                         | Slope endpoints/grade, control-point JSON, validated preview/accept/reject                                                                                                                                         | Interactive control placement, constraint preview and conflict messages                                 |
| Scale                             | Display METER/KILOMETER/ABSTRACT vs physical uniform rescale                                                                                                                                                       | Clear preview/dependency confirmation; external references remain blocked                               |
| Undo/redo / revisions             | Exact undoable commands; current/updating applied revisions                                                                                                                                                        | Disabled states, command labels, error recovery and sync indicators                                     |
| Manual Save                       | Saved/unsaved indicator, immutable history, exact retry                                                                                                                                                            | Final Save states, dirty marker and user-visible revision summaries                                     |
| Leaving document                  | Save / Don't Save / Cancel across isolated window and map/project remount                                                                                                                                          | Production route/project/app integration and approved dialog behavior                                   |
| History                           | List/open/full restore; saved selective source and dependency preview                                                                                                                                              | Timeline/revision browser, object/layer/region selector and compare visuals                             |
| Native package / global templates | Full saved history or explicit current-only; new project import/copy                                                                                                                                               | Import/export progress, library browser, independent-copy disclosure and conflict reporting             |
| Model export                      | GLB/glTF/OBJ, local/global, merge/separate, geometry-only/materials, direct rectangle/polygon/vertex selection and retained-building preview, cancel, verified publication; async complete snapshots in paged mode | Approved selection styling, file destination workflow and resource/material limitation disclosure       |
| Scene generation                  | OFFLINE MOCK prompt/seed/region/mode, preview summary, accept/reject/cancel; live NOT_CONFIGURED                                                                                                                   | Approved generation dialog, visible scene difference preview and live-provider settings when authorized |
| Errors/progress                   | Structured failure text; no partial mutation; cancel/stale handling                                                                                                                                                | Consistent nontechnical copy, actionable recovery, focus/keyboard/screen-reader behavior                |

The controls include functional direct drawing and manipulation, with numeric/JSON fallbacks.
Their engineering gestures are provisional and do not constitute final Open Design approval
or a full CAD gesture system. Road templates currently cover three bounded
physical presets. Buildings use validated polygonal masses and independently editable contained
objects, not a full architectural solver. Export materials cover the documented static subset.

## External decisions needed

- Verified design source/version, reference images, viewport/DPR and comparison acceptance criteria.
- Approved color/contour/hillshade/elevation palette, typography, density, panel and overlay layout.
- Final camera and editing gesture mappings, conflict resolution, shortcuts and accessibility.
- Inspector/hierarchy/floor-room navigation, direct path/footprint manipulation, region selection UX.
- Save/history/import/export/generation dialogs, progress/cancellation and empty/error states.
- Production project/route ownership and IPC registration by Claude under separate authorization.
- Performance budget and representative hardware/fixtures. Current larger benchmark exceeds100ms;
  final visuals cannot assume that target has passed.

Additional actual unified states must be mapped accurately: loading/previous coverage,
per-view applied revision, display-budget overflow (not CURRENT), PENDING terrain,
temporary recovery versus explicit saved head, pending Save retry, promotion rejection,
temporary page maintenance and conservative recovered dirty state. Maximum display16
tiles and resident8 owner pages are engineering budgets, not a promise that the entire
world is resident. Encoded temporary scene/assets currently have a512KiB payload cap;
oversized promotion is rejected without silently dropping assets/history.

Keep one document/session and disposable projections when replacing controls. UI remount, context
loss, cancelled jobs and stale replies must retain their tested lifecycle behavior. No automatic Save
or camera-triggered business expansion may be introduced during design integration.
