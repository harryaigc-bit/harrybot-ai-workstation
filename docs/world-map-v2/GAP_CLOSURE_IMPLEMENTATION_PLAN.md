# WorldMap V2 gap-closure implementation plan

Source: `a30cee88b6445b9130d3445512d5893860a5d21b`; isolated branch
`codex/worldmap-v2-gap-closure`. Protected worktrees and production UI are outside
this implementation. No merge, push, migration of user databases or live provider calls.

| Requirement           | Existing capability / exact gap                                                                              | Implementation / modules                                                                                                                                                              | Verification and risks                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Large-world latency   | Original Electron benchmark exists; full snapshot comparison and contour-range scans occur after small edits | Reproduce original benchmark first; instrument session, coordinator and views; exact incremental dirty comparison, local derived caches, reuse existing immutable projection identity | Same 768×768 fixture, twelve alternating gestures, unchanged convergence definition; exact undo/save comparisons; watch cache bounds and extrema removal                                    |
| Async paging          | Sparse unique-owner blocks, bounded resident LRU, immutable memory backing; no asynchronous disk reads       | Main-only `database/world-map-v2/draft-page-*`; portable `core/v2/async-paged-terrain*`; identity/hash/CAS/quotas, explicit pending, dirty flush, cancellation/recovery               | Fault injection, wrong scope, stale replies, corruption/quota, negative/corner/exterior ownership, restart and undo over unloaded pages; temporary draft must never acknowledge manual Save |
| Paths and water       | Validated scene/construction commands, atomic grading/carving, templates; JSON/numeric creation only         | Renderer `direct-*` preview/commit controllers, reuse SceneEditor and construction planning; wire both authoritative map inputs                                                       | Preview cancellation, vertex edits, length/width, invalid geometry, one undo per gesture, both-view actual Electron interactions                                                            |
| Buildings/interiors   | Validated building/floor/room hierarchy and stable floors; essential direct geometry manipulation missing    | Same direct controller, world-to-parent-local transforms, floor/room/furniture selectors, cutaway and retained floor identity                                                         | Exact undo, containment, locked/read-only/hidden rejection, no double scaling, explicit destructive floor approval                                                                          |
| Export regions        | Tested clipping/export formats; no direct region selection                                                   | Separate ephemeral rectangle/polygon selection controller; existing region exporter and whole-building intersection rules                                                             | Vertex preview/confirm/cancel, actual included-object preview, parser regressions                                                                                                           |
| Integration readiness | Standalone sandboxed Electron and Claude atlas exist                                                         | Functional engineering controls only; supplement API/control atlas and reports                                                                                                        | Typecheck/lint/format/build, focused core/renderer/Main/database and V1 regressions, real Electron screenshots; final Open Design and Claude integration remain external                    |

Execution order: reproduce baseline; implement independent controller/storage source
batches while profiling; optimize measured rendering/session costs; connect disk paging;
connect direct controls; run focused tests, then consolidated relevant regressions and
actual Electron workflows; repeat identical benchmark; write reports and commit.

Bounds remain explicit: no unlimited terrain, paging or disk claims. The 100 ms p95
is a candidate target. CPU render submission is measured separately from dual-view
revision convergence. No GPU-presentation latency is inferred from CPU submission.
Live provider remains NOT_CONFIGURED. Final visual design and production integration
require external approval and are not implemented here.

## Verified implementation and remaining closure

Source implementation commit: `07ac4addc28e3d537b6add4a9ebff39b6302cbdb`. Initial plan was recorded before source changes; final evidence is in the adjacent performance, streaming and direct-editing reports. Exact resource/history gates pass. Candidate100ms acceptance and live semantic-session promotion into disk paging remain PARTIAL. Structural mutation outside the paged session is rejected; the frozen reader prevents pointer code from bypassing commands. Open Design, provider credentials and production integration remain separate external dependencies.
