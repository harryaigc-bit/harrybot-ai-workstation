# WorldMap V2 Phase 2A implementation decisions

Approved spec: Phase 2A user instruction and the Phase 1 report in the adjacent
`hairuibo-worldmap-v2-phase1` worktree. Implementation is restricted to an in-memory
terrain core, pure compatibility diagnostics and a UI-independent session.

## Contract decisions (before implementation)

- Contract `2.0.0`, fixed East/North/Up meters, explicit Float64 origin and positive
  east/north spacing. Integer cell bounds are half-open; sample bounds include
  the positive boundary. One initial rectangular region; no expansion.
- 256 x 256 owner samples per block. Owner = floor(global sample / 256), including
  negative indices. Positive outer edge/corner samples live in explicit owner blocks.
  No editable 257 x 257 duplicate arrays. NoData uses a separate byte mask.
- Private Float32 arrays. Read APIs return values or detached metadata only.
  A session constructs and owns its document, exposing a read-only view, never a
  mutable document reference. Commands and patches are validated before any writes.
- Fixed diagonal connects southwest to northeast in East/North space. Under
  display (east, up, -north), this matches the V1 mesh b-c diagonal when its rows
  run southward. For local fractions u,v: v <= u uses SW, SE, NE; otherwise SW, NE, NW.
  Zero-weight vertices do not turn exact valid edges/vertices into NoData.
- Set elevation fills a NoData sample; offset on NoData rejects the entire command.
  Values are rounded once with Math.fround; patches retain exact before/after values
  and validity. Patch application verifies the expected current values atomically.
- Fixed allocation guards: <= 1,048,576 covered samples, <= 64 owner blocks,
  <= 16,384 samples per command, <= 65,536 patch entries retained per session.
  Reject history overflow rather than silently evict. These are safety limits,
  not performance claims. Coordinate/index/spacing limits are validated preallocation.
- Draft revision monotonically increases on content-changing apply/undo/redo.
  No-op commands do not increment it. Session token includes project/map/document,
  session ID, a fresh UUID incarnation epoch and expected revision;
  stale/cross-scope/reopened-session requests fail without writes.
- Dirty output distinguishes owner blocks from affected render-cell tiles, includes
  a conservative one-cell derivative halo, and is cumulative until session disposal.
  Content dirty compares exact changed samples to the initial baseline, so undo to
  initial content clears dirty without resetting monotonic revision.
- Compatibility consumes sealed V1 types, never a database. Metadata readiness does
  not prove byte/recipe hash integrity. Preserve exact references in a detached result;
  require subsequent verified decoding. Never replay B08 operations.

## Batch plan and review focus

1. Add versioned contracts/validators, ownership, bounded blank document, sampling.
2. Add transactional commands/patches, dirty propagation and renderer-side session.
3. Add read-only compatibility diagnostics using existing V1 types and validators.
4. Add focused Vitest tests for ownership, interpolation, allocation, exact reversal,
   malformed inputs, stale sessions and unchanged V1 inputs. Review the full diff.
5. Format and run focused suites in one batch; diagnose and batch-fix failures.
6. Run affected package typecheck/lint/build gates, without native SQLite switching.
7. Review and commit verified code; write a completion report with actual results.

Review especially: finite positive outer boundaries; large-coordinate subtraction;
NoData on zero-weight triangle vertices; externally mutated patch/metadata objects;
atomic rejection after a valid prefix; save-free session/project isolation.

No UI, IPC, database migrations, persistence, expansion, GPU code, export or AI.

## Execution ledger

- Completed the coherent source/test batch before running tests, per user instruction.
- Added the missing desktop workspace dependency, lockfile link and TypeScript project
  reference for world-map-core. No third-party dependency version changed.
- Fixed literal type widening and retained runtime literal validation through an
  unknown-valued comparison helper; no lint rule or existing assertion weakened.
- Read-only independent review found coercible command kinds and NoData negative-zero
  patches; both fixed with regression cases and confirmed by follow-up review.
- Final checks: core focused 181 tests, desktop focused 85 tests, shared-types 58 tests;
  all pass. Of these, 68 tests are new Phase 2A cases. Three affected package lint and
  no-emit checks pass; TypeScript project build and all four desktop Vite builds pass.
- No native SQLite tests or ABI switching. Package setup used ignore-scripts. All
  diagnostic logs stayed in this worktree's ignored `.tmp/phase2a/`.
- Stop after implementation commit and completion report; no Phase 2B authorization.
