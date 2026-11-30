# Unified WorldMap implementation plan

Baseline: `dcaac9cdc3230d8b8c0442efc49a3edb130655a0` (source `07ac4add`).
Continuation: `codex/worldmap-v2-unified-world`, existing isolated gap-closure
worktree. The previous branch remains at its accepted report commit.

Goal: one logical scene-bearing document with disk-paged authoritative samples,
shared revisions, viewport projections and complete manual Save/history.

Architecture: keep `AsyncPagedTerrain` as the only terrain authority. Add atomic
complete-document publication and a versioned bounded metadata extension. A new
unified session owns scene metadata and mixed terrain/structural history. Existing
scene/brush/precision planners operate on detached, bounded proposals, which are
discarded after validated publication. They are never another editable document
presented to either renderer. Promotion transfers the exact current/saved state
and undo/redo; it locks the source until success or cancellation.

No production UI, new database schema, protected branches, Director Core, FACS,
live provider, merge, push or real project databases. All generated artifacts use
`.tmp/unified/` (existing build helpers continue using this worktree `.tmp/full/`).
Existing allocation guards remain enforced. Inline recovery scene metadata has a
preflight budget; unsupported assets/history block promotion before source mutation.

## Implementation and checks

- [ ] Core atomic publication: new `async-paged-publication.ts`; extend
      `async-paged-terrain.ts`, state and IO metadata preservation. Validate all samples,
      scene extension and identity before writes. Atomically publish page-set replacement
      plus scene metadata, including shrink/undo. Tests: cancellation, quota, corrupt
      source, negative/positive boundaries, failed publication preserves old authority.
- [ ] Exact promotion: `session-transfer.ts`, `document-session.ts`; transfer
      current/saved/mixed history and session identity. Tests: unsaved content, assets,
      redo branch, stale token, locked source and failed/canceled seeding.
- [ ] Unified session: `unified-world-session.ts`, supporting history/metadata modules.
      Async numeric/brush/scene/proposal/history/Save/restore APIs; scene and terrain
      together commit once. Reuse existing precision, construction and selective-history
      validators. Tests: combined undo after eviction, structural undo, saved conflict,
      historical selective restore and exact assets on recovery.
- [ ] Viewport streaming: `unified-viewport*.ts`. Derive 2D coverage from displayed
      sample bounds and 3D coverage from camera frustum. Sequential halo snapshots obey
      resident limits; bounded derived cache retains valid terrain while loading and
      discards stale results. Tests: multiple regions, camera-only movement, seams,
      derivative dirty halo, context loss, old revision and session disposal.
- [ ] Temporary lifecycle: disk `maintain` with scope/CAS and explicitly retained
      manifests; remove only unreachable temporary blobs and interrupted staging.
      Explicit incomplete-seed discard permits safe retry. Tests: crash, quota, failed
      publication, retained resources and saved history root isolation.
- [ ] Engineering workbench: reuse the existing two canvases and direct planners,
      add promotion/unified recovery and viewport diagnostics. Await authoritative
      dependencies before gestures; previews cancel on Escape/blur/switch. Real Electron
      checks exercise scene-bearing promotion, both-view edits, navigation, combined
      undo, Save/restart and historical restore. Capture multi-tile semantic views.
- [ ] Consolidated focused core/desktop/database regression, type/lint/format/build,
      existing native packages/export parsers and standalone Electron regressions.
      Reproduce the unchanged nine-tile benchmark and measure a larger paged scene.
      Report CPU submission separately from GPU presentation, and retain slow samples.
- [ ] Commit verified implementation, architecture/interface/testing handoff and
      [the engineering and verification report](ENGINEERING_VERIFICATION.md), then
      verify protected refs and stop.

Review focus: an interrupted promotion must leave its source usable; a successful
disk publication must never be reported as rolled back; page eviction must preserve
scene/assets; historical shrink must not resurrect off-bounds owners; asynchronous
camera/gesture replies must not act on another session or revision. Each is assigned
to the core/session/lifecycle/viewport tests above.
