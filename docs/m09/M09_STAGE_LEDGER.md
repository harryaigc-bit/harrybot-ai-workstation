# M09 execution ledger — plan: docs/m09/M09_A01_A14_EXECUTION_PLAN.md

Authority: accepted continuous A01–A14 instruction, attachment `6ca5f007-f467-4f8d-b36f-b8d404f0fb46`, 2026-10-08. User selects continuous execution without per-stage approval/STOP. Spec/plan formalize that selected scope/method.

## Startup

- `integration/m09` created at `9b5b0a1f242eae2d24ed529880a96aaf71c48970`, CLEAN; evidence `.tmp/m09/artifacts/initial-baseline.json`.
- Accepted PRECHECK fast-forwarded to `daeaaf347c389c1079129e7d1894ace5ef4c805e`, seals untouched. Historical PREP/contracts restored from `1e902bce18af032f0dbde52a7b0ecc6be74843ce` for source ownership reference.
- ZIP rehash matches `588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1`; full exact package extracted inside this worktree. Fresh79-file official suite runs with own TEMP/TSX cache disabled, log `a01-core-official-full.log`.
- Pre-flight Ruling: baseline UI has no working Prompt page; A12 adds required functionality within existing layout, no redesign.
- Pre-flight Ruling: M02 has profile/credential-reference repositories but no actual planning transport service; A07 supplies minimal host transport implementing Core's existing contract, no fake existing service/live support.
- Pre-flight Ruling: regular npm pack omits inventory-listed lock/config files; A01 wraps the complete unchanged sealed package in local npm tar. Source is dependency content, never workstation production source.

## Current task

A01 `0b8769b9da63135704a632668d09b4bf6c55349c`, A02 `9e2f93611f42e87b844dac3d7388b08c7e2d6f7a`, A03 `41ca411ba4daa6f93c9da7e23b2128057ec2fb92`, A04 `563ef052567678eabbc0f31d79296f3ae3cf66fe`, A05 `4c0d71dcc213853d5dcc1c7a9e1e4ae46814f4ff`, A06 `f8641028dcc8f7631efc1f6480fae86d449fff12`, A07 `33f0c3c0534babaa84a171b418d2451c4669826d`, A08 `5181a21e86f4114716dd74193961134081c3c783`, A09 `543726dedef9fd94c683efb892d9b77dbb032380`, A10 `c3f4e58b3fe0610253471f270923629b46d30ca7`, A11 `f82c18237029375e94565ab8448954f28345ff93` and A12 `feb8c224c969a41d8ca3eb9ddd808a174291fe61` completed with observed CLEAN checkpoints. A13 `733e1fdba1b5d2e1565110c0237d0f456a2fcd2b` completed with CLEAN checkpoint. A14 `16c037d53aa6f904c14a860f28de9706fb4c4b66` completed with observed CLEAN checkpoint. All A01–A14 complete; final completion report records exact commits, flags and evidence. STOP for ChatGPT final review.

- A01 RED: three real install/loader assertions fail before adding the package (`a01-core-install-red.log`, exit1).
- A01 package: original ZIP verified; full unchanged npm container SHA256 `cf0ed77e9c3c598a274369dba0ed14d5e90ab2e1df688e1c2eecd6c64e403139`, pinned file dependency and lock SHA512. Installed inventory1683/six assets/runtime338 all match.
- A01 GREEN: installed contract/registry/loader tests3/3, exit0; prompt-engine build/typecheck/lint exit0. Actual installed neutral tests2/2, exit0; fresh official Core1479/1479, failed/cancelled/skipped/todo0, duration998605.193ms, observed exit0. Acceptance details in `A01_INSTALLATION_REPORT.md`.
- Fresh M02–M08 affected baseline: eight packages3163/3163, zero failed/skipped, exit0 (`a01-m02-m08-baseline.log`). Native physical package confirmed inside this worktree before own NodeABI137 provisioning; original binaries untouched.
- A02 audit Ruling: Character selected overrides remain nullable, AssetReference/Version require additional per-row project/asset checks; FACS0..1→Core1..5 cannot be silently normalized and missing verified visible effects remain explicit GAP. Required gaps block, optional gaps are reported. Location's existing text filtering/soft-delete/paging bug belongs to its query owner, not a second retrieval system.

## Stage-owned HIGH

H05/H06/H07/H08 closed by their assigned owner tests plus A14 formal final runtime/native evidence; remaining0. Predevelopment HIGH0. Historical stage entries below retain their then-current pending status. Final evidence: `A14_FINAL_REGRESSION_REPORT.md`.

## A02 evidence

See `A02_FACT_BRIDGE_REPORT.md`: real source-service facts/nulls/order/units/ownership/provenance; explicit missing/required GAP rejection, orthogonal controls, existing Location filter-before-page fix, and real-migration Dialogue legacy-column compatibility. No M08 historical migration changed. Focused facts15/15, domain2/2, errors7/7, Core package3/3; affected Database1320/1320, DatabaseEntry1095/1095, Desktop331/331, failures0. Six-package typecheck/lint exit0; build/package verification exit0. pnpm12 YAML pins own store/copy links; recovered generated link/native state remains under `.tmp/m09/`. H05 awaits A03/A06/A11 evidence.

## A03 evidence

See `A03_CONTEXT_REPORT.md`: public Natural Language/Script context construction, actual Core Parser/Intelligence, source IDs/fingerprint/GAPs/provenance, orthogonal controls and fixed host platform identity. Five meaningful RED failures became16/16 focused GREEN. Engine full31/31 plus installed package3/3, domain2/2; typecheck/build/lint exit0. Actual public-service Script edits change fingerprint; target/profile/path/clock changes preserve it. No host Planner added. Natural-language structured semantics and actual Director execution remain assigned to A07, no false execution claim.

## A04 evidence

See `A04_CREATIVE_PROFILE_REPORT.md`: explicit nullable/omitted profile patches, one shared configuration validator, no Project.type inference, no copied policies. Twelve meaningful RED assertions became14/14 domain GREEN; actual Core profile resolver/context tests5/5; engine36/36 plus package3/3. Typecheck/build/lint pass with no warnings. Core source, M08 history and migrations unchanged.

## A05 evidence

See `A05_VARIANT_VERSION_REPORT.md`: exact root exports (DirectorPromptVersion/public history validator), key/2, separate modelVersion, append/edit/adopt/stale and cross-project origin guards. Actual neutral IR compiles H3/Seedance without new AI calls or changed facts; edited text survives. Initial public-path RED4 and regeneration-state RED1 became7/7 GREEN; engine36/36 plus Node10/10, domain14/14. Build/typecheck/lint/format pass. Host source origins supplement immutable Core DTOs; no alternate Planner/Version/IR implementation.

## A06 evidence

See `A06_ASSET_REFERENCE_REPORT.md`: official neutral nine-type references, real original domain owners and declared units, Project/version checks, explicit media placements, exact source bytes/hash/size and bounded physical-path transport. RED11 reference/RED1 context became14/14 focused GREEN; engine50/50 plus Node10/10, AssetCore231/231. Build/typecheck/lint/format pass, private imports0. Test media metadata fixtures are labelled synthetic; actual PNG transport/context attachment verified. H05 awaits A11 portable/scoped retrieval, H08 awaits actual later runtime.

## A07 evidence

See `A07_DIRECTOR_BRIDGE_REPORT.md`: actual public neutral planning30/MOVIE,300/SHORT_DRAMA,600/legacy; no target options/15s source bound. Canonical shared-types executeTask Gateway is reused (older same-name interfaces inspected and not assumed). Native M02 refs1/1, actual Core PRIMARY/qualified knowledge/cancellation/error/repair guard Director tests7/7. Engine51/51 plus Node16/16 full, updated Director file7/7; domain14/14. Build/typecheck/lint/format pass. No copied schema/PK/runtime/planner; Main Gateway secure credentials/endpoint composition remains A11-owned, real Electron H08 remains A14-owned.

## A08 evidence

See `A08_MODEL_ADAPTER_REPORT.md`: actual five adapters/exact separate versions; four H3 output modes and six generation modes; options/capability mismatch, reserved/unknown reject. Selector RED13 became15/15; native compile14/14 with same neutral IR/no additional model calls. Fresh engine66/66 plus Node31/31; typecheck/build/lint/format pass. Null capabilities preserved, compilation distinguished from Provider readiness; H06 remains pending A09/A11/A14.

## A09 evidence

See `A09_EXECUTION_PROVIDER_REPORT.md`: actual adopted Version→public package→independent resolver/capability validation→synchronous public adapter. Explicit AssetContext contract corrected after actual RED. Partial source-reference DTO uses accepted Core Scene identity only; existing Core functions own handoff/duration split, original61s Shot remains unchanged. Execution RED3 became4/4 GREEN. Fresh engine66/66 plus Node35/35, no failed/skipped/cancelled. Build/typecheck/lint/format pass. All capabilities/provider tasks in execution tests explicitly test-only; no live SDK/credentials execution claimed.

## A10 evidence

See `A10_PERSISTENCE_LIFECYCLE_REPORT.md`: append-only Project migration/no legacy backfill; snapshot CAS, immutable history, real Core generated/edited/adopted/stale history and public execution package. Real populated clone/import/backup/restore/relocate/delete and interrupted restore preserve snapshots and scope; FK0/integrityok. Windows open-handle deletion receives a minimal owner fix. Workspace7/7+native7/7 and supplemental uniqueness1/1; database1322/1322, project243/243, Desktop331/331, engine66/66+35/35. Typecheck/build/lint/format/diff pass. Actual Core integrations use native Node because Vitest environment casing breaks the sealed Windows knowledge loader; no sealed content changes. A11 owns Main registration/session cleanup; H07/H08 remain pending final runtime evidence.

## A11 evidence

See `A11_MAIN_IPC_PRELOAD_REPORT.md`: twelve typed operations, existing shared session, scoped actual fact/portable-snapshot readers, canonical gateway and OS-encrypted credential references, preserved native ESM import in production CJS. Scope/request/disposal/source guards include real transaction recheck; eight service/race tests pass, 25 boundary/parity tests, five local HTTP and three portable tests. Desktop375/375, database-entry1095/1095, Domain14/14, IPC26/26, engine66/66+35/35, workspace7/7+7/7; typecheck/lint/build pass. A10 checkpoint is `c3f4e58b3fe0610253471f270923629b46d30ca7`. A11 checkpoint follows final format/diff review, then A12 begins automatically. All four HIGH remain assigned through final runtime proof.

## A12 evidence

See `A12_MINIMAL_PROMPT_UI_REPORT.md`: existing navigation/layout and typed Main calls, thirteen operations including bounded scoped choices, explicit legacy/profile controls, independent model/version/output/mode, generation/history/manual edit/adoption/stale/save/restore. Five meaningful RED paths repaired; focused14/14, Desktop389/389, IPC26/26. Typecheck, lint0/0 and production build pass; no M14 redesign or Renderer planner/fact ownership. Actual Electron evidence remains A14-owned.

## A13 evidence

See `A13_CREATIVE_PROFILE_E2E_REPORT.md`: fixed native sources and actual PNG, same-facts MOVIE/SHORT_DRAMA/legacy through public Core knowledge/neutral planning/strategy handoff, compilation, immutable Versions, adoption, execution and repository. Existing Core handoff exposed by additive upstream commits `8f12eba`/`ad0afbe`, baseline `16361fb` preserved; stable2.1.1 distinct compatibility ZIP/npm pin. Final Core1481/1481, failed0; official ZIP11/11 twice, external reads0, thirteen tamper/missing cases reject. Native E2E passes, including profile and coherent changed-source rejection; independent read-only reviewer verifies action-only/relationship-only rejection with no remaining actionable findings. Desktop389/389, Engine69+35, Workspace7+8, Domain14, IPC26; forced affected gates pass, no cached results. Four HIGH remain subject to final A14 runtime/closure proof, which follows the checkpoint automatically.

## A14 evidence

Formal Core compatibility HEAD `2df804412b0e81545490d063aab87f96df449896`, full1483/1483 failed0/typecheck/lint/build0; official exact ZIP11/11 baseline+11/11 poison, externalreads0/thirteen corruption/missing cases rejected. Formal package SHA and three-consumer pin match metadata. Workspace forced80/80 tasks,cached0,4962/4962 tests,failed0; all typecheck/build/lint pass, workspace lint0/0 and Prettier PASS.

Real production Electron33.4.11 passes10 steps, including H3+Seedance, natural-language/Script/MOVIE/SHORT_DRAMA/omitted, older Version adoption/edit/stale, revision7 save and actual exit/restart complete JSON restore, crossProject/invalidID/unknown capability/closed/readOnly rejection. Native postcheck4DB FK0/integrityok/authoredfacts unchanged/global0/crossproject0/profileNULL; own NodeABI137 restored. Root-ID/UI-selection/Seedance-token bugs have meaningful public/native/Electron RED→GREEN and final independent review has no actionable findings. See `A14_FINAL_REGRESSION_REPORT.md`.

External provider execution remains `NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`, explicit local deterministic transport/test-only capability only. No M10/M14/final tags. A14 checkpoint followed by completion report with actual14stageSHAs and final CLEAN verification.
