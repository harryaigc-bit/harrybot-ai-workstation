# A13 — fixed-source Creative Profile E2E

## Source and scope

The repeatable native E2E creates one Project, Script, Character/default state with authored relationship notes, Story/Scene/Location and an actual SHA256-verified PNG through existing M02–M08 public owners. MOVIE, SHORT_DRAMA and omitted-profile cases read those same records. The response transport is an explicitly deterministic test fixture; it contains no profile policy and uses qualified knowledge decision IDs supplied by Core. No live model/provider result is claimed.

`packages/prompt-workspace/tests/creative-profile-e2e.test.mjs` covers the actual workstation public bridge, real installed Core runtime, model compilation, immutable Version history, adoption, execution package and native Project repository. Core imports use the package root. Authored records, parser result, source fingerprint, Character identity/relationship notes and asset binding remain unchanged.

## Minimal upstream compatibility

Formal 2.1.1 baseline remains `16361fb78faae4bfc268e6d0315b44544ecc9f1b`; original archive and worktree are preserved. Audit found that existing internal `createGenerationPlanningContext` produces the required Pacing/Shot handoff but was inaccessible from the package root. Public types already existed; consumers could not legally compose those phases without a private import or another planner. The upstream RED test confirmed that root export was absent.

Isolated worktree `D:/hairuibo-worktrees/hairuibo-director-core-m09-pacing`, branch `codex/m09-public-pacing`:

- `8f12eba376e804df0955908b9070a21878850bb2`: root exports the existing function and its existing context type; generated dist/manifest and two public-only tests follow the existing release process.
- `ad0afbe879529e95c6108cb2f4dd9b79759c9a0e`: updates the exact public-surface audit to include that one additive export. Its private/debug/helper export exclusions remain enforced.

No planner, profile strategy, knowledge dependency, model adapter, IR schema or historical migration was rewritten. Package remains stable `2.1.1`; the distinct compatibility archive is pinned in three consumers and the lockfile. `metadata/M09_CORE_DEPENDENCY.json` separately records the original formal baseline and the installed compatibility build.

| Artifact                    | SHA256                                                             |
| --------------------------- | ------------------------------------------------------------------ |
| Original formal ZIP         | `588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1` |
| Installed compatibility ZIP | `dbcda94041b6befd2ca01dc9dffd3d5ea4f350f9af2d88e3713cd46ad4cf52b9` |
| Installed npm container     | `c00821aaf837cbdd9930d0b18e6c86120037da0632c0f98470cd310952cd243c` |

## Production handoff

Script identity projection only accepts one parsed scene when every native block explicitly binds to the selected Scene and each parsed Character has one exact selected name match. It preserves parser evidence/actions and authored relationship prose. Ambiguous, unbound or multi-scene input produces an explicit optional GAP, or the registered required-GAP error when required; it never guesses native IDs or structured relationships.

The existing public Core Drama, Director Planning and generation-planning functions produce strategy sidecars before model selection. The workstation stores those existing public Core types, revalidates them through the same Core projection, and carries them into compilation and immutable Version provenance. It does not derive profile rules itself. Older snapshots without the optional sidecar remain compatible.

Execution uses existing Core cinematic/execution/handoff functions and the confirmed target capability limit. Core-produced creative intent metadata accompanies the Core-produced bounded split. The source Shot remains 61 seconds; the observed adaptive execution split is five approximately 12.2-second segments within the test-declared 15-second capability. There is no 15-second authored-scene bound or host timing algorithm.

The E2E proves real Core differences in Drama Strategy, Director Decision, Performance Direction, Camera Strategy, Pacing, Shot intent and Generation Segment intent. All three cases produce valid prompt Versions, execution packages and repository snapshots. Omitted profile keeps legacy behavior without fabricated creative plans. Test-only execution capability is explicitly labelled and does not make a live Provider ready.

## Verification

- Meaningful public-path RED: absent workstation generation-planning sidecar (`a13-e2e-red.log`) and absent upstream root export. Native source-binding tests cover exact authored projection, ambiguous/multi-scene/unbound refusal and optional/required GAP behavior.
- An added profile-substitution RED exposed acceptance of a coherent SHORT_DRAMA sidecar with MOVIE planning. Compilation now rejects the mismatch before using the sidecar; the exact regression passes (`a13-profile-binding-red.log`, `a13-profile-binding-green-gates.log`). Tampered Core Pacing intent is separately rejected at execution.
- Independent read-only review reproduced a same-profile sidecar for changed authored actions/relationships retaining the original source fingerprint. A meaningful rejection RED (`a13-authored-binding-red-ready.log`) is closed by comparing the complete Core sourceDocument, selected authored Scene and complete creative strategy with accepted context at compilation; persisted Directors are also checked against their own context. These comparisons add no Planning calls. The reviewer independently verified original acceptance and action-only/relationship-only rejection, with no remaining actionable finding. The fixed Script fixture includes a screenplay separator before its authored ACTION, shared by all three cases; actual parsed-action evidence is asserted.
- Final installed package: Engine Vitest69/69 and native35/35; Workspace Vitest7/7 and native8/8 including the three-profile E2E. Desktop389/389, Domain14/14 and IPC26/26. Fresh forced affected runs have zero failed/skipped/cancelled and zero cached tasks (`a13-affected-green-final.log`, `a13-profile-binding-green-gates.log`).
- Forced affected typecheck/lint/build: 51/51 tasks, cached0; subsequent changed Engine/Workspace gates and tests20/20, cached0. After independent review and source-binding fixes, final Engine/Workspace/Desktop gates and tests26/26, cached0 (`a13-reviewed-green-gates.log`). Lint has zero errors/warnings. All changed source/tests are under300 lines. Prettier and diff checks pass (`a13-gates-final.log`, `a13-format-final.log`). Production private Core imports0; no historical migration change in this stage.
- Fresh final upstream Core suite:1481/1481, failed/cancelled/skipped/todo0, duration1322974.7101ms, observed exit0 (`CoreWT/.tmp/m09/logs/core-full-final.log`). Core typecheck/lint/build also exit0.
- Official final ZIP-only verifier:11/11 baseline and11/11 poison; external project reads0, seven attested packages, six dependency-missing cases, six dependency-tamper cases and one own-runtime-tamper case all correctly reject. Evidence `.tmp/m09/artifacts/a13-core-zip-verification.json`; final ZIP hash matches the installed pin.
- Native proof `.tmp/m09/artifacts/a13-e2e-proof.json`: three profiles, same source fingerprint/IDs/assets, immutable history V1/V2/V3, original61s Shot and adaptive approximately12.2s segments, FK0/integrityok. The transport and declared capability remain test-only.

The first full Core run after adding the export passed 1480 of 1481 tests; its sole failure was the exact public-surface snapshot, subsequently repaired by `ad0afbe`. Setup failures caused by absent ignored sealed assets in the new worktree were resolved by copying the six exact SHA-verified dependency archives from the formal baseline; they did not require knowledge changes.

The initial workstation affected run exposed one obsolete Desktop package-path assertion. It now asserts the actual compatibility pin and its focused and complete Desktop tests pass.

`MOVIE_SHORT_DRAMA_E2E_PASS=YES`, `SCRIPT_FACT_INVARIANCE_PASS=YES`, `ASSET_BINDING_INVARIANCE_PASS=YES`, `LEGACY_E2E_PASS=YES`.

A14 retains ownership of fresh workspace-wide regression, actual Electron production/restart smoke, final HIGH closure and completion report. No M10 binding or M14 redesign is introduced.
