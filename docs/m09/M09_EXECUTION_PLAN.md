# M09 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Complete the authorized PRECHECK foundation repairs, then integrate the pinned Hairuibo Director Core 2.1.0 package through A01–A14 and stop for final review.

**Architecture:** Workstation owns M08 facts, project/session, retrieval, persistence and minimal display. Core owns structured interpretation/director planning/knowledge/profile policy, one canonical rich IR and existing target compilers. Every production Core import uses the package root. Execution package/provider compatibility is integrated without claiming live video execution.

**Tech Stack:** Existing pnpm workspace, TypeScript, SQLite/better-sqlite3, Electron/React, Vitest, Core ESM package. No new director/knowledge/compiler implementation.

**Spec:** User's complete instruction attachment `C:/Users/MECHREVO/.codex/attachments/6c8ba6f0-8c52-4f74-a4e4-42034d0e5f64/已粘贴的文本.txt`; PREP final `1e902bce18af032f0dbde52a7b0ecc6be74843ce`; original audit `af5ad452efcfc2025332a818716dba2253045cee`.

## Global Constraints

- Workstation base exactly `m08-final^{}` = `9b5b0a1f242eae2d24ed529880a96aaf71c48970`; M08 sealed history/tags/branch and historical migrations stay untouched.
- PRECHECK isolated worktree: `D:/hairuibo-worktrees/hairuibo-m09-precheck`, branch `codex/m09-precheck-foundation`. Do not create integration/m09 or start A01 until 5 PREDEV gates are demonstrably closed. Then create integration/m09 from the exact base and apply reviewed precheck commits; preserve its base evidence.
- Core final reference `f7bb221937cadec840190a58c100178b881c1b70`, package ZIP `.tmp/hairuibo-director-core-v2.1.0.zip`; reverify actual version/hash/manifest/schema/root API/runtime/test evidence. Do not mutate this seal, copy its source into workstation production, or infer installed state.
- New formal variants use explicit independent modelVersion and key/2. Legacy/no-profile remains absent, never defaults to MOVIE.
- No duplicated M08 fact stores/planner/profile policies/knowledge distillation/target compilers; no M10 business Shot/Segment/Portfolio bindings or M14 visual redesign.
- Own dependencies, native binaries, pnpm store, turbo cache, logs/DB/build/runtime artifacts stay in this worktree `.tmp/m09` or isolated own node_modules. No shared binary switching or writes into Desktop/other worktrees. Do not delete tests, skip failures, forceExit, or extend timeouts to conceal hangs.
- Each repair and A checkpoint: RED -> minimal fix -> GREEN/affected tests -> affected typecheck/lint -> diff review -> own-file commit -> clean checkpoint. Accepted checkpoints never squash. No reset --hard/rebase seals/force-push.

## Review Focus

1. Populated project rekey/roundtrip must retain real facts/settings/authored text and soft references; zero FK errors on an empty DB is insufficient.
2. Current-format but older DB ledger must migrate before project service creation; read-only/partial failure must not mutate or publish.
3. All-domain IDs must share one operation map; historical snapshots retain origin/provenance while live references remap.
4. Six-mode/long-duration neutral public IR must preserve references/constraints before family compilation; no H3 finalPrompt translation or bare /2 fallback.
5. Switch/close/reopen/cancel and edited/stale history must preserve origin-session scope, immutable text and orthogonal configuration.

## PRECHECK Tasks

### P1: H01/H09 consistent snapshot and atomic populated lifecycle

**Files:** `packages/project-core/src/project-duplicate-service.ts`, `project-import-service.ts`, `project-export-service.ts`, `project-backup-service.ts`, `project-restore-service.ts`; a focused snapshot helper if needed; populated native service tests.

**Interface:** Existing public services remain compatible. Contributors see source rows before destructive parent replacement; required validators execute before publication; snapshot includes committed WAL state.

- [ ] Reproduce real populated clone/import cascade, live WAL raw-copy loss and required contributor/validator failures in tests.
- [ ] Implement safe staged project rekey and SQLite consistent snapshot using existing public DB APIs; no historical DDL changes.
- [ ] Preserve settings and all owner facts, validate count/payload/ref fidelity, abort staging on failure, rerun affected lifecycle tests/typecheck/lint and commit.

### P2: H02/H03 DB ledger and operation-scoped remap

**Files:** `packages/project-core/src/project-session-service.ts`, a focused lifecycle remap contract, existing owner lifecycle contributors and `apps/desktop/src/main/ipc/project-handlers.ts` registration; owner/populated tests. Shared duplicate/import interface changes are coordinated with P1 owner before edits.

**Interface:** Session open consults actual migration ledger independently of format. One operation ID map is available before owner remaps; Script contributor registers in actual main composition. Historical snapshot IDs and live refs are explicitly distinguished.

- [ ] RED current-format old-ledger open, read-only missing schema, cross-owner soft refs and missing Script registration.
- [ ] Minimal ledger detection/open gating and phased allocation/remap/validation; no second session or fact owner.
- [ ] GREEN native populated fixtures and actual main registration/parity; affected checks and commit.

### P3: H04 executable root-only neutral-path proof

**Files:** PRECHECK external consumer fixtures/tests and report only initially; no Core seal/source mutation.

**Interface:** Exact packaged root public API must independently preserve six modes, subject/reference/required/forbidden facts and long neutral duration before per-family compilation. Core, not workstation, must create director planning. /2 compatibility DTO cannot become a second fact source or silently lower rich facts away.

- [ ] Audit existing root functions and package boundary; establish precise RED external fixture.
- [ ] Identify an existing public composition that meets the contract without reproducing director logic; implement only a bridge/projection if supported.
- [ ] GREEN six-mode + edit/continuation + long-duration/root-only provenance proof. If the frozen Core cannot support this without a new planner/private import or changed seal, record concrete unclosed gate and STOP before A01 as the user requires.

### P4: Installation audit, package verification and readiness

- [ ] Audit real package/workspace/registry/UI/old imports; absence remains explicit, compatibility ID preserved.
- [ ] Rehash/reextract actual final ZIP; validate final metadata/manifest/README/API/profile/Variant/execution schemas; run official packaged tests and typecheck/build, plus public import/runtime smoke. Never substitute prior 1459 PASS for new evidence.
- [ ] H05 -> A02/A03/A06 fact/projection completeness; H06 -> A05/A08/A09 exact capability/provider separation; H07 -> A05/A10/A11 session/history safety; H08 -> A01/A07/A11/A14 packaged ESM/native/runtime integration. Each remains HIGH until its stage tests pass.
- [ ] Produce `docs/m09/precheck/M09_PRECHECK_REPORT.md` with RED/GREEN/checks/commits/counts. All five gates closed + package FINAL verified is required for formal readiness.

## A01–A14 Checkpoints (only after PRECHECK)

The user's exact stage dependency, allowed files, acceptance matrices and commit messages are binding; preserve them in the implementation ledger. New `packages/prompt-domain` owns pure host envelopes/provenance/state contracts, `packages/prompt-engine` owns root-only Core/transport/context composition, `packages/prompt-workspace` owns Project-backed repositories/services. File-level interfaces and RED fixtures are finalized at each stage from inspected public APIs, not invented here.

- [ ] A01 install/hash-pin actual package via repository dependency mechanism; public/version/legacy imports smoke. `feat(m09-a01): install and pin Hairuibo Director Core 2.1.0`
- [ ] A02 sole selected M08 public-service bridge, stable IDs/provenance/GAP/cross-project checks. `feat(m09-a02): add workstation to director core data bridge`
- [ ] A03 natural-language/Script input adapters and deterministic source fingerprints, no host planning. `feat(m09-a03): add prompt generation context adapters`
- [ ] A04 orthogonal MOVIE/SHORT_DRAMA/omitted-profile configuration. `feat(m09-a04): integrate creative profiles`
- [ ] A05 root key/2 Variant/Version/history/active/edit/stale behavior. `feat(m09-a05): integrate prompt variant and version lifecycle`
- [ ] A06 real assets/reference ownership/types/provenance. `feat(m09-a06): integrate director asset references`
- [ ] A07 public Core execution/planning bridge, neutral long source/capability-bound generation segments. `feat(m09-a07): add director core execution bridge`
- [ ] A08 existing five target adapters/output modes and same IR switching. `feat(m09-a08): integrate model adapters and output modes`
- [ ] A09 immutable GenerationExecutionPackage and public provider/capability/execution adapter compatibility. `feat(m09-a09): integrate generation execution package provider bridge`
- [ ] A10 append-only Project migration/persistence/lifecycle with nullable profile and no M10 binding. `feat(m09-a10): persist director prompt workspace state`
- [ ] A11 typed scoped Main/IPC/preload/error boundary, sole ProjectSession ownership. `feat(m09-a11): add prompt workspace services ipc preload`
- [ ] A12 minimal functional existing-or-necessary Prompt page connection, restore/history/edit/unknown reasons, no commercial visual redesign. `feat(m09-a12): connect minimal prompt workspace ui`
- [ ] A13 repeatable same-facts MOVIE/SHORT_DRAMA/legacy E2E with strategy differences and fact/asset invariance. `test(m09-a13): add director core profile end to end coverage`
- [ ] A14 official workspace/M02–M08/Core integration/full checks/lint zero warnings/format/migration/lifecycle/IPC/renderer/real Electron runtime; no fabricated live provider run. `test(m09-a14): complete m09 final regression`
- [ ] Generate `docs/m09/M09_COMPLETION_REPORT.md` with all actual flags/commits/evidence. STOP for acceptance; no m09-final or M09-FINAL-SEALED tag and no M10.
