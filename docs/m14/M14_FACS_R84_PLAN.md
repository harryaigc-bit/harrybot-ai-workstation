# FACS r84 implementation plan

Goal: complete the supplied r84 directive on integration/m14, preserving the r83 reference likeness.

Architecture: retain the sealed 132-target GLB contract for existing facial AUs, add explicitly identified authoring drivers for additional actions, and use the same catalog through selection, persistence and runtime. Scoring/visibility codes must not be misrepresented as muscles.

Spec: user attachment 538912ac-d3c9-47ee-add3-1c5cff8a1f1c, FACS r84 Directive.

- [x] Record the starting seven-file Claude patch (.tmp/m14/r84-takeover/claude-start.patch).
- [x] Reproduce the actual GLB AU27 failure; measure corners, lower rim, teeth and baseline topology in AU25/26/27, smile and combinations.
- [x] Repair ownership and deformation at the source in facial-deformation.ts / reauthor-reference-detail.py; retain zero-intensity invariance and correct lower oral tracking.
- [x] Audit all 86 reference entries against knowledge and runtime; document code semantics and each driver.
- [x] Extend the authoring catalog, IPC contract, selector and saved-expression validation; add deterministic facial, tongue, eye and head drivers with round-trip and zero/reset tests.
- [x] Capture actual Electron textured/clay views at 0/25/50/75/100% and new-action contact sheets; verify short edges/inversions against r83.
- [x] Run desktop and facs-knowledge-core tests and all touched-package typechecks; fix regressions.
- [x] Document evidence and limits, commit r84, synchronize release source, rebuild and install the installer; no push/merge/tag.

Review focus: explicit AU28 zero must preserve geometry; eye/head transforms must reset without drift; antagonistic combinations must remain bounded; missing knowledge cannot silently hide supported actions; saved new actions must load and replay.

Execution: continue in the existing checkout in this session, as requested. Use systematic debugging, red/green behavioral tests and verification before completion.

Completed: source mouth topology preserved (old candidate cut 312 boundary edges), continuous authored lip follow and graph, no binary floor drop, continuous recess and commissure colour. Full regression passed (3004 desktop tests), connected-mouth capture and installed EXE smoke passed. Implementation commit f770192; source export verified against all 3495 Git blobs. Release receipt records the final documentation commit. Existing smile/eyelid residuals and preview limitations are documented in the report.
