# M09 A01–A14 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task. Independent read-only audits may use superpowers:dispatching-parallel-agents; final review uses a fresh reviewer. Steps use checkbox syntax.

**Goal:** Complete the accepted Core2.1.1 integration through A01–A14 and stop for ChatGPT final review.

**Architecture:** `prompt-domain` owns pure host selections/provenance/session contracts; `prompt-engine` owns the one fact projection, native package-root Core loader and public compilation/provider composition; `prompt-workspace` owns Project DB persistence/services. Existing M08 services remain authoritative. Main uses the one ProjectSession owner, typed IPC/preload and minimal Renderer page contain no planning.

**Tech Stack:** Existing pnpm12 workspace, TypeScript6, SQLite/better-sqlite3, Electron33/React18/Vite6, Vitest3, sealed Core2.1.1 ESM.

**Spec:** [M09_IMPLEMENTATION_SPEC.md](M09_IMPLEMENTATION_SPEC.md) and user's complete instruction. Historical PREP contracts retain finite-field ownership; current PRECHECK supersedes old version/readiness statements.

## Global constraints

- Exact pins, legacy omission, independent configuration fields and final STOP from accepted spec.
- No changed historical migrations, duplicate facts/planner/knowledge/IR, Prompt translation, M10 or M14 redesign.
- Install full sealed content through hash-pinned local dependency. Native dynamic Core root import stays external to CJS main.
- Every task: meaningful RED → minimal implementation → GREEN/focused/affected/typecheck/lint/diff review → exact checkpoint → CLEAN → continue. Store durable results in [M09_STAGE_LEDGER.md](M09_STAGE_LEDGER.md), outputs `.tmp/m09/logs/`.
- Final Turbo uses `--force --cache-dir=.tmp/turbo-cache`; native ABI changes only in this worktree, restore Node after Electron.

## Review focus

1. Source revision/null/unit/coordinate/required GAP fidelity: A02/A03/A06 real fixtures, cross-project rejection and filter-before-paging.
2. modelVersion distinct from capability/compiler/schema revision: A05/A08/A09 exact mismatch and unknown/reserved/default rejection.
3. Close/switch/reopen/cancel/late result: A11 origin-token races, A14 real Electron.
4. Edited text/history/active and populated clone/import/restore: A05/A10 immutable snapshots, transactions and publication rollback.
5. Node smoke insufficient for ESM/CJS/native knowledge runtime: A01 exact package/inventory, A14 actual restart/restore.

## Stage-owned HIGH

| HIGH | Owner                      | Acceptance                                                                                                                                                                         | Closure                                                                                            |
| ---- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| H05  | A02/A03/A06; A11 retrieval | Real Script/selected Character state/relationships/Location geometry+ordered routes/Database units+null/Assets; missing required gap and cross-project reject; query before paging | One sourced finite projection, explicit optional gaps, no silent loss/second store                 |
| H06  | A05/A08/A09                | key/2 exact modelVersion; all five families/modes/output/caps; unknown/reserved/provider/default mismatch                                                                          | Independent versioned capability provenance, no unknown→supported, compile distinct from execution |
| H07  | A05/A10/A11; A14           | Append-only/edit/active/stale; populated lifecycle; switch/close/cancel/reopen/late-result/readOnly/parity                                                                         | Single session, immutable text, no leak; real reload/rollback preserve history                     |
| H08  | A01/A07/A11; A14           | ZIP/inventory/six assets/root declarations, installed Node planning, external ESM CJS bundle, actual Electron native restart/restore H3+nonH3                                      | Installed sealed knowledge path works in isolated Node/Electron; private imports0                  |

### Task A01: Install and pin Core2.1.1

**Files:** `vendor/hairuibo-director-core-v2.1.1.tgz`, `metadata/M09_CORE_DEPENDENCY.json`, `packages/prompt-engine/{package.json,tsconfig.json,vitest.config.ts,src/index.ts,src/core-loader.ts,src/core-release-pin.ts,src/core-loader.test.ts}`, `scripts/m09/verify-core-package.mjs`, lockfile.
**Interface:** `loadDirectorCore(): Promise<typeof import('@prompt-skills/h3-prompt-director')>` native dynamic root import; `CORE_RELEASE_PIN` contains version/source/ZIP/container SHA. Packaged Skill and registry are the same Core, no host Skill definitions.

- [x] RED absent/wrong install identity,338 exports, root-only rejection and actual four-depth registry; smoke schema/profile/token/modes/Provider/key2/execution.
- [x] Rehash/extract ZIP; wrap complete unmodified content in npm tar, including inventory configs/lock/scripts/knowledge; exact file dependency+SHA manifest.
- [x] Fresh79-file full Core suite, installed smoke, affected typecheck/lint/build, six pins and diff review; expected1479+ PASS/fail0, no private imports.
- [x] Commit `feat(m09-a01): install and pin Hairuibo Director Core 2.1.1`, ledger evidence and CLEAN.

### Task A02: Sole fact bridge

**Files:** `prompt-domain/src/{source-facts,source-provenance,selection}.ts`; `prompt-engine/src/{fact-reader,fact-projection,fact-validation}.ts`, real-service fixtures; existing Location public query/IPC minimal filter fix.
**Interface:** `readPromptFacts(projectId,selection,readers): Promise<PromptSourceFacts>`; `projectPromptFacts(facts): PromptFactProjection` creates detached context+explicit gaps/revisions; readers use existing source types/services.

- [x] RED populated facts IDs/revisions/provenance/null/unit/coordinate/order, missing/invalid/cross-project and Location query-before-page assertions.
- [x] One bounded selected public-service projection; required unrepresentable facts block; optional gap explicit; selected-state null retained, no inferred source facts.
- [x] GREEN affected domains/typecheck/lint/review; commit `feat(m09-a02): add workstation director core data bridge`.

### Task A03: Natural-language/Script contexts

**Files:** `prompt-domain/src/{prompt-context,source-fingerprint}.ts`; `prompt-engine/src/{context-adapter,script-context}.ts`, context tests.
**Interface:** `buildPromptContext(selection,facts): PromptWorkspaceContext`; public Core Script Parser/Intelligence for script, Core semantic parsing for natural language; fingerprint excludes target/path/timestamp.

- [x] RED both inputs, stable reordered facts, changed source revision, missing required facts/GAP and invalid context; target switch preserves source hash.
- [x] Pass projected context to `GenerateDirectorPlanRequest`, preserve sourced envelope, no host planning; GREEN/checks; commit `feat(m09-a03): add prompt generation context adapters`.

### Task A04: Creative Profile

**Files:** `prompt-domain/src/prompt-configuration.ts`, tests and request adapter.
**Interface:** `updatePromptConfiguration(current,patch): PromptConfiguration`; optional MOVIE/SHORT_DRAMA, no policy copy.

- [x] RED MOVIE+quick/precision, SHORT_DRAMA+professional/economy, legacy omission; profile switch preserves depth/token/mode/target independently.
- [x] Validate/pass explicit profile to Core only, GREEN/checks; commit `feat(m09-a04): integrate creative profiles`.

### Task A05: Variant/Version

**Files:** `prompt-engine/src/{variant-lifecycle,version-staleness}.ts`; host history/provenance types/tests.
**Interface:** `compileWorkspaceVariant` composes public key2/buildVersion/edit/adopt/stale with accepted neutral result; scopes project/scene/custom, no M10 binding.

- [x] RED samekeyV1/V2/V3, modelVersion variants, active unique, edited text intact, facts/profile stale, model switch unchanged IR/parser count.
- [x] Public immutable composition and exact selected version match, GREEN/checks; commit `feat(m09-a05): integrate prompt variant version lifecycle`.

### Task A06: Asset References

**Files:** `prompt-engine/src/{asset-bridge,media-transport}.ts`, sourced asset selections and real-file tests.
**Interface:** `resolvePromptAssets(projectId,selection,reader): Promise<AssetContext>` uses Core asset contract and existing Asset services. Transport separate from facts, no labels before compiler.

- [x] RED all requested asset kinds, missing/wrong-project/version-owner/unhealthy files, stable refs/provenance/traversal/junction refusal.
- [x] Reuse Asset public APIs, explicit supported binding mapping, GREEN/checks; commit `feat(m09-a06): integrate director asset references`.

### Task A07: Director bridge/transport

**Files:** `prompt-engine/src/{director-bridge,planning-transport}.ts`, M02 profile/credential-reference composition/tests.
**Interface:** `generateWorkspaceDirector(context,transport): Promise<DirectorPlanningResult>` root call; host transport implements existing `PromptModelAdapter`/PRIMARY contract.

- [x] RED MOVIE/SHORT_DRAMA/legacy30/300/600s, parser/knowledge, bounded repair/errors/cancel and no target rules before acceptance.
- [x] Minimal host transport from configuration refs/injected credential access; no saved keys or fake ready claims, preserve Core Scene/Shot source; GREEN/checks; commit `feat(m09-a07): add director core execution bridge`.

### Task A08: Model adapters

**Files:** `prompt-engine/src/{model-selection,model-compilation}.ts`, family/mode/output tests.
**Interface:** `compileWorkspaceModel(result,selection,capability)` uses existing public H3/Seedance20/25/Kling/Veo adapters/compiler dispatch and target provenance.

- [x] RED exact versions/five families/all modes/H3 four output modes, mismatch/unknown/reserved and source immutability; nonH3 never consumes H3 text.
- [x] Public options/capability provenance, no silent loss; GREEN/checks; commit `feat(m09-a08): integrate model adapters and output modes`.

### Task A09: Execution/Provider

**Files:** `prompt-engine/src/{execution-bridge,provider-bridge}.ts`, package/provider tests.
**Interface:** public `createGenerationExecutionPackage`, ProviderResolver/CapabilityValidator/DefaultExecutionAdapter; host provider/config references, no ComfyUI/cloud GPU runtime.

- [x] RED adoptedVersion/package mismatch, unavailable/registered provider, invalid/unknown modes/caps and sanitized provenance.
- [x] Public-only composition; registration distinct from real submit; GREEN/checks; commit `feat(m09-a09): integrate generation execution provider bridge`.

### Task A10: Project persistence

**Files:** append-only database migration/registration; `prompt-workspace/src/{repository,workspace-service,project-lifecycle-contributor}.ts`, helpers/tests under300lines.
**Interface:** `PromptWorkspaceRepository` stores nullable profile/source+IR/history/execution in one revisioned atomic Project snapshot; existing Core history validation enforces key/2 Version uniqueness and single adoption; contributor declares owned tables/live project refs, immutable origin provenance.

- [x] RED fresh/current/older migration, nullablelegacy/no backfill, CRUD/edit/active; populated create/clone/backup/restore/import/relocate/delete and publication rollback.
- [x] Additive DDL/public DB and existing contributor, no global writes; FK0/integrityok/crossproject0, GREEN/checks; commit `feat(m09-a10): persist director prompt workspace state`.

### Task A11: Main/IPC/preload

**Files:** Prompt shared DTOs+IPC channels/guards; `apps/desktop/src/main/ipc/{prompt-handlers,prompt-session-guard,prompt-service-factory}.ts`, preload/composition/Vite external root; security tests.
**Interface:** typed buildContext/generate/compile/save/adopt/edit/stale/execution/provider/load/restore; existing session owner, origin project/session/request/source tokens.

- [x] RED malformed ID/enums/payload, closed/wrongproject/readOnly/errors, parity; switch/close/reopen/cancel/late-result races.
- [x] Check scope before+after Core, transact only matching origin; CJS native ESM external, GREEN/checks; commit `feat(m09-a11): add prompt workspace services ipc preload`.

### Task A12: Minimal page

**Files:** `renderer/prompt-workspace/` focused page/state/form/result/history files; existing App navigation; Renderer tests.

- [x] RED explicit film/shortdrama/legacy, independent controls, assets/generate/save/reload/history/adopt/edit/stale and capability disabled/warning reason.
- [x] Typed preload calls, existing layout, snapshots/edits/session preserved; no UI fact/planning ownership, GREEN/checks; commit `feat(m09-a12): connect minimal prompt workspace ui`.

### Task A13: Same-facts profile E2E

**Files:** `prompt-workspace/tests/creative-profile-e2e.test.mjs`, workstation deterministic transport/native source fixtures, existing public Core strategy handoff, no private Core helpers.

- [x] Fixed Script/Character/relationships/Scene/Assets; same facts MOVIE/SHORT_DRAMA with real Core profile influence on drama/director/performance/camera/pacing/shot/generation, valid Variants/Versions; legacy omitted.
- [x] Repeatable host-service source/asset invariant assertions; upstream existing-handoff root export, source/profile substitution RED→GREEN and independent read-only review; stage gates/checkpoint `test(m09-a13): add creative profile end to end coverage`.

### Task A14: Final checks/Electron

**Files:** `scripts/m09/` actual Electron/Playwright smoke reusing M08 patterns; final report and stage ledger.

- [x] Fresh focused+M02–M08+Core integration+workspace full tests/typecheck/build/lint0/0/Prettier/migration/lifecycle/IPC/Renderer, forced ownTurbocache.
- [x] Actual Electron open/load/natural-language/Script/profiles/legacy/target/version/output/mode/Variant/history/edit/stale/save/restart/restore/execution/provider; H3+nonH3; local deterministic transport test-only. Without credentials live external NOT_EXECUTED_CREDENTIALS_UNAVAILABLE.
- [x] Native FK0/integrityok/crossproject0/global0; fourHIGH0, private0/duplicate0/noM10/M14/seals; fresh final review and RED→GREEN fixes.
- [x] Commit `test(m09-a14): complete m09 final regression`; report actual requested flags/commits/hashes/evidence, CLEAN/STOP; no final tags/M10.
