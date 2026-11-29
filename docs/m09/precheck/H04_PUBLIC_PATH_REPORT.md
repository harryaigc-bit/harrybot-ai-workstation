# H04 public path verification — PRECHECK upstream closure

**H04 CLOSED / UPSTREAM AND FINAL PACKAGE VERIFIED. STOP BEFORE A01; WAIT FOR CHATGPT ACCEPTANCE.** Core2.1.1 adds the accepted public model-neutral entry; full tests, final committed-ZIP provenance and external root consumption pass. The frozen2.1.0 tag/ZIP are retained. No workstation planner, production Core installation, integration/m09, persistence, IPC or UI was introduced.

## Baseline, artifact and proof identities

Actual original Core worktree: `D:/hairuibo-worktrees/hairuibo-director-core-m09-closure`, branch `codex/director-core-m09-contract-finalization`, HEAD `f7bb221937cadec840190a58c100178b881c1b70`, CLEAN before and after this task. The isolated additive patch uses branch `codex/core-h04-neutral-planning`; it started CLEAN at the exact Core base and is CLEAN at final HEAD below. PRECHECK branch `codex/m09-precheck-foundation` started CLEAN at `9131202faeb1c06e48ee323731b5b4ba78ae2e8b`; the next independent PRECHECK commit contains only the reported changes and must finish CLEAN.

| Item                            | Accepted identity / proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workstation baseline            | `9131202`, `D:/hairuibo-worktrees/hairuibo-m09-precheck`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Core base                       | `f7bb221937cadec840190a58c100178b881c1b70`, frozen2.1.0                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Core patch worktree             | `D:/hairuibo-worktrees/hairuibo-director-core-h04`; patch2.1.1                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Final source HEAD               | **16361fb78faae4bfc268e6d0315b44544ecc9f1b**                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Final metadata sourceCommit     | **16361fb78faae4bfc268e6d0315b44544ecc9f1b**                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Final ZIP path / SHA256         | **D:\hairuibo-worktrees\hairuibo-director-core-h04\.tmp\h04\hairuibo-director-core-v2.1.1.zip / 588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1**                                                                                                                                                                                                                                                                                                                                            |
| Inventory / release-text proof  | **1684 ZIP entries; 1683 inventory assets; fingerprint 4bf40765911b70d856858e77ab94df2e152324e21539909cf1d64e64a2c58a23; textFiles=1677, reviewed matches=35, leaks=0, EXIT0**                                                                                                                                                                                                                                                                                                                                |
| Full official test count / exit | **1479/1479 PASS; fail/cancelled/skipped/todo=0; duration 1091313.8433ms; observed EXIT0; .tmp/h04/core-full-tests-final.log SHA256 a5cd38a0f179394d02f568a4a32dba6cc5ffdfcbc435ff7c79a0f9791236fe20**                                                                                                                                                                                                                                                                                                        |
| Final typecheck / lint / build  | **npm run typecheck, npm run lint (321 authored AST files, 0 errors), npm run build, six pinned knowledge dependencies and release-text scan all EXIT0; .tmp/h04/core-{typecheck,lint,build,dependencies,text-scan}-final.log**                                                                                                                                                                                                                                                                               |
| Final ZIP-only proof            | **final ZIP verifier EXIT0; baseline 11/11, poison 11/11; observed reads 242058/242058; externalProjectReads=0; attested roots=7; missing6 + tampered6 + own-runtime1 all reject; .tmp/h04/core-zip-verification-final.log; final committed-ZIP external consumer 2/2, fail/cancelled/skipped/todo=0, observed EXIT0; .tmp/m09/logs/h04-upstream-root-final.log SHA256 af40f9cde378cc99df368cba024e3e4354f24669db15dc58f1583ba75361e089; root inventory/source audit PASS and root TypeScript consumer PASS** |

Historical frozen2.1.0 archive: `D:/hairuibo-worktrees/hairuibo-director-core-m09-closure/.tmp/hairuibo-director-core-v2.1.0.zip`, SHA256 `19ec4dd56ae26a7197c834def904150f5eae1e4cc2f0199d6d82ac69b2dc0b3a`. Its historical1459/1459 official suite,330 exports,1668 inventory assets and11/11 ZIP smoke remain historical acceptance; they do not prove2.1.1.

## Original real public RED and root cause

The retained workstation fixture calls the real package-root `generatePrompt`, not a source/private helper. A deterministic transport supplies one intact61-second segment. Core reports `validation.valid=true` and immutable rich `/1`, but segment durations are `[15,15,15,15,1]`; the expected `[61]` assertion fails. `.tmp/m09/core-verification/h04-upstream-baseline-red.log` and the original `.tmp/m09/logs/h04-public-path*-final.log` contain **4 tests =3 controls PASS +1 RED**, zero skips. The failing assertion remains in `docs/m09/precheck/fixtures/h04-public-path.test.mjs`.

Legacy `generatePrompt` selects H3 mode/options before execution, director/professional plan with H3 capacity layout and precision constructs its target envelope before accepting the plan. Normalization splits the plan before the rich builder. Total duration survives; target-neutral authored segment boundaries do not. Raising unsupported options, rebuilding from raw intercepted responses, or composing Script/Drama sidecars that have no Shots would bypass accepted merge/knowledge/validation/repair ownership. Those alternatives remain rejected. This fix therefore adds a separate public planning entry while preserving the legacy route.

## Actual new public call chain and ownership

All source paths below are relative to the confirmed Core patch worktree `D:/hairuibo-worktrees/hairuibo-director-core-h04`. They were read from current source and package-root declarations, not inferred from obsolete class names.

| Boundary                   | Real file/function/type                                                                                                                                                                       | Call direction                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Public entry               | `src/engine.ts`: `generateDirectorPlan`, `PromptSkillEngine.generateDirectorPlan`; `GenerateDirectorPlanRequest -> Promise<DirectorPlanningResult>`                                           | root export -> Core orchestration                                                                                                         |
| Facts and Creative Profile | `src/core/neutral-planning.ts`: `generateNeutralDirectorPlan`; existing `assertContext`, `resolveCreativeStrategyContext`, `prepareKnowledge`                                                 | detached source context -> optional profile sidecar, planning-model policy and qualified knowledge                                        |
| Planning                   | existing `src/skills/{quick,director,professional,precision}.ts`: executor `plan`; `PlannedSkillExecution` in `src/skills/contracts.ts`                                                       | shared skill phases -> `PromptSkillRuntime.normalize` -> same `PlanNormalizer` / neutral `PromptRuleEngine`                               |
| Accepted neutral result    | `src/validation/prompt-validator.ts`: `validatePlanning`; `src/core/neutral-planning.ts`: builder, knowledge binding, `inspectDirectorIR`, existing `migrateDirectorIRV1ToV2`, freeze         | validated rich `/1` -> `/2` plus lossless rich archive -> public `DirectorPlanningResult` with versions/fingerprints                      |
| Generation planning        | `src/generation-planner/plan.ts`: `createGenerationPlanFromShot(DirectorShot) -> GenerationPlan`; existing cinematic/shot handoff                                                             | accepted authored Shot -> detached Generation Segments; video-target selection is downstream                                              |
| Model adapter              | `src/model-adapters/compiler-adapter.ts`: `CompilerModelAdapter.compile(AdapterCompileInput) -> CompiledModelOutput`; `src/model-adapters/director-ir-bridge.ts`: `prepareCompilerDirectorIR` | selected public `ModelAdapter` -> preserved rich source -> existing target-platform service                                               |
| H3-specific boundary       | `src/model-adapters/h3/adapter.ts`: `H3Adapter`; `src/target-platform/compiler-adapters.ts`: `H3TargetCompilerAdapter.compile(TargetCompilerInput)`                                           | H3 selection -> `MiniMaxH3DirectorIRCompiler` -> semantic/canonical compilation and H3 renderer; target caps come from Capability Profile |
| Non-H3 boundary            | `src/model-adapters/seedance/adapter.ts`: `SeedanceAdapter`; `SeedanceTargetCompilerAdapter` in target-platform                                                                               | same accepted neutral result -> independent Seedance compiler; no H3 planning round-trip                                                  |
| Prompt Variant             | `src/prompt-variant/variant.ts`: `compilePromptVariant(CompilePromptVariantInput) -> CompiledPromptVariant`                                                                                   | selected adapter compilation -> existing validated Variant/Version/adoption contract                                                      |
| Execution package          | `src/generation-execution/package.ts`: `createGenerationExecutionPackage(CreateGenerationExecutionPackageInput) -> GenerationExecutionPackage`                                                | existing handoff + adopted Variant + assets + capability provenance -> validated execution package                                        |

The baseline's first H3-specific step is `PromptSkillEngine.generatePrompt` calling `H3ModeAdapter.assertRequiredMaterials/resolve` and `resolveOptions` before any executor. Its first duration-cap application is executor `PromptRuleEngine.createLayout` before the planning-model request, followed by `PlanNormalizer.normalize` applying the same layout before `DirectorIRBuilder.build`. The new entry bypasses those H3 mode/option operations and uses the same layout algorithm in its neutral branch. This is the minimum boundary split; the legacy entry retains its original behavior.

```text
package-root generateDirectorPlan / PromptSkillEngine.generateDirectorPlan
 -> detached context + stable subject/source IDs + planning-model/token/depth policy
 -> PRIMARY semantic parser + verify pinned knowledge ZIPs + INT01 + Director Planning
 -> existing quick/director/professional/precision executor.plan stages
 -> neutral stage context / normalization / constraints and planning validation
 -> policy-bounded repair when eligible (qualified facts/profile reused)
 -> accepted rich HairuiboDirectorIR /1 + knowledge/profile/fingerprints
 -> existing lossless /1-to-/2 projection WITH complete legacy rich /1 archive
 -> frozen DirectorPlanningResult (hairuibo-director-planning-result/1)
 -> host accepts result, then selects existing ModelAdapter
 -> H3Adapter or SeedanceAdapter -> existing family compiler/renderer
```

`GenerateDirectorPlanRequest` excludes target output mode/clip capacity; a supplied legacy grammar preference is removed before projection/fingerprinting. Result contains no finalPrompt/canonicalPrompt/outputMode. The same existing skill planning stages remain authoritative: quick one-call planning; director narrative/dimensions/emotions/shot planning; professional story_analyze -> emotion_direct -> storyboard_plan with separate owned responses; precision source/boundary constraints without invoking the H3 PrecisionConstraintEnvelope. SourceScene IDs and qualified knowledge survive acceptance. Invalid plans throw `DirectorPlanningValidationError`; rejection is not disguised as a successful result.

The new `/2` is not a second semantic fact store: `DirectorPlanningResult.directorIR.legacy` carries the complete rich `/1`, and the existing adapters consume that archived source. Bare compatibility `/2` facade lowering remains unsuitable for reconstructing authored facts. The manifest's canonicalIntegration is explicitly the **legacy H3 route**, while neutralPlanning and compatibilityIR document the new accepted neutral route plus rich `/1` archive. The final extracted manifest and every packaged inventory asset pass the byte audit.

## Candidate root-consumer proof and same61s IR to adapters

`docs/m09/precheck/fixtures/h04-neutral-public-path.test.mjs` is **75 lines including blanks**. It uses workstation-owned deterministic transport and imports the sole technical package root. `.tmp/m09/logs/h04-upstream-root-candidate.log` passes **2/2, fail/cancelled/skipped/todo=0**, duration96832.7567ms; SHA256 `73ed8c9765e081c80f13ff2d8a31474068a50008d6e24f5c68e57925917e364b`.

- Six generation modes retain scene/source IDs, explicit intent, subject and media references, real qualified knowledge IDs and profiles. The accepted Shot lasts61s; rich archived segments remain `[61]`; host context is unchanged and the result is frozen.
- That same accepted result is compiled by `H3Adapter` and `SeedanceAdapter('seedance_2_0')` without changing the result or increasing planning calls. Successful private Core imports=**0**. Negative src/internal import probes reject with `ERR_PACKAGE_PATH_NOT_EXPORTED`; they are rejection tests, not used private paths.
- Core public regressions additionally inject **fixture host capabilities**, H3 cap10 -> `[10,10,10,10,10,10,1]`, Seedance cap20 -> `[20,20,20,1]`, both total61. These limits apply after accepting the same IR. No live cloud capability is inferred.
- Core covers all six modes, v2v/rv2v editing and continuation, four professional levels, all token modes, MOVIE/SHORT_DRAMA/omitted profile, stable subjects/reference descriptions/analysis/bindings, required/forbidden evidence, previous-state continuity, actual runtime_operational decision qualification, and no operational trace IDs in video prompt prose. This is representative coverage, not a claim that every Cartesian combination was executed.
- Existing `generatePrompt` still renders H3 groups <=15s, total61s. Accepted IR also flows through the existing cinematic/shot execution handoff, AssetContext, Prompt Variant/Version and GenerationExecutionPackage validation in Core tests. No workstation business persistence or video submission is implemented.

The preceding candidate proof is historical; the final committed-ZIP proof is independent. **final committed-ZIP external consumer 2/2, fail/cancelled/skipped/todo=0, observed EXIT0; .tmp/m09/logs/h04-upstream-root-final.log SHA256 af40f9cde378cc99df368cba024e3e4354f24669db15dc58f1583ba75361e089; root inventory/source audit PASS and root TypeScript consumer PASS; SHA256 588566a53eb934fe01fe518cb671e36ec5f4a56a2cb0e9c542257c29191d01d1; metadata.sourceCommit=16361fb78faae4bfc268e6d0315b44544ecc9f1b**.

## Validation, repair and professional quality ownership review

Independent read-only boundary review found no remaining Critical/Important blockers. The flat-repair test proves a real precision plan rejection can become accepted after one policy-admitted repair, reusing the PRIMARY parser, real qualified knowledge, MOVIE profile and source projection. Raw media URL/data payloads are excluded from prompt text when verified analysis replaces observation. Repair remains bounded by professional policy; unsuccessful required/forbidden repairs never become accepted IR.

A later meaningful RED in `.tmp/h04/h04-quality-upstream-red.log` exposed downstream fields being forwarded as accepted facts in quality-mode professional requests. Story-owned directorAnalysis/eightDimensions/storyBeats and emotion-owned emotionArcs must remain stage-owned; rogue downstream fields must neither overwrite IR nor enter a later request as accepted upstream facts. The fix filters each stage's accepted response before projection. Fresh `.tmp/h04/h04-final-green.log` now passes **16/16**, zero fail/cancelled/skipped/todo, duration79916.5179ms; SHA256 `16f07b0a1a74b3c6d5c64d1e09bddd54a739534c7ee5b6fbfa391cc567d81895`. **Focused command EXIT0; the same production source and tests are included in 16361fb78faae4bfc268e6d0315b44544ecc9f1b and the final full suite above**. Earlier partial/superseded full runs are not acceptance. The new official npm test completed: 1479/1479 PASS; fail/cancelled/skipped/todo=0; duration 1091313.8433ms; observed EXIT0; .tmp/h04/core-full-tests-final.log SHA256 a5cd38a0f179394d02f568a4a32dba6cc5ffdfcbc435ff7c79a0f9791236fe20.

## Generated baseline artifacts, knowledge and release boundaries

Core base f7bb221's tracked dist lagged the source/build already shipped in the formal2.1.0 ZIP. This build therefore synchronizes generated PromptVariant/target-platform artifacts without changing those source contracts. Complete comparison `.tmp/h04/sealed-baseline-generated-artifacts.json` records39 generated differences:17 `.js`/`.d.ts` match sealed2.1.0 ZIP bytes exactly;22 `.map` differences change only the `sources` relative path; mappings and all other keys are identical. SHA256 `1d17925f9855f5f6deefe0e469f222efea74efbf5776faad3c18aee4e4534e25`. This is not an H04 semantic contract rewrite.

The six pinned knowledge ZIPs remain byte-identical. Knowledge content/router/ranker is not rewritten; PRIMARY parsing, mandatory dependency integrity and fail-closed safety remain. Product2.1.1 has its own final sourceCommit, inventory and archive. The original2.1.0 tag/ZIP and installed legacy Skill are not overwritten. Final packaging binds the exact committed source; its isolated ZIP verifier and independent neutral root consumer both pass.

## Workstation H01/H02/H03/H09 recheck and stage-owned risks

The complete eight-package foundation recheck freshly passes **3163/3163** with observed EXIT0: Database1300, Project243, Asset231, Script563, Character133, Location103, Story261, Desktop329. `.tmp/m09/logs/h04-foundation-recheck-final.log` SHA256 `02c656f64373ae74196ea043aecd68e48e7fe97b994c9afd695e1d7bf1251ba8`. H01 populated clone/import, H02 actual-ledger/readonly, H03 cross-owner/live reference/Script registration and H09 WAL/validators/atomic publication remain CLOSED; their original meaningful RED/GREEN details are preserved in the companion PRECHECK report.

Native cross-owner fixture moved to `apps/desktop/src/main/ipc/testing/project-cross-owner-native-fixture.ts`; compared against git9131202 old path, bytes unchanged, SHA256 `562ebbbe5697503261cf4ac2a1020646f6277fe7ea90d5d0c0da718a98e3696e`. Production B18 scanner unchanged, no exemption or test deletion. H05–H08 remain **four stage-owned HIGH** with the original stage owners and acceptance conditions. No Node deterministic test is labeled actual Electron/live provider acceptance.

## Final required FLAGS

```text
H04_ROOT_CAUSE_CONFIRMED=YES
H04_RED_TEST_CONFIRMED=YES
MODEL_NEUTRAL_PUBLIC_PLANNING_API=YES
H3_SPECIFIC_LOGIC_BEFORE_ADAPTER=NO
PRIVATE_CORE_IMPORTS=0
CORE_FULL_TEST_PASS=YES
CORE_TYPECHECK_PASS=YES
CORE_LINT_PASS=YES
CORE_BUILD_PASS=YES
CORE_PACKAGE_VERIFY_PASS=YES
H01_RECHECK=PASS
H02_RECHECK=PASS
H03_RECHECK=PASS
H09_RECHECK=PASS
H04_CLOSED=YES
BLOCKERS_COUNT=0
PREDEV_HIGH_RISKS_REMAINING=0
M09_READY_FOR_FORMAL_DEVELOPMENT=YES
```

STOP: no integration/m09, no A01, no M09 completion/sealed tags, no M10/M14 scope. Wait for ChatGPT acceptance before any formal development transition.

CORE_H04_BASE_HEAD=`f7bb221937cadec840190a58c100178b881c1b70`

CORE_H04_FINAL_HEAD=`16361fb78faae4bfc268e6d0315b44544ecc9f1b`

Core commit message: `fix(core): expose model-neutral public planning path`.
