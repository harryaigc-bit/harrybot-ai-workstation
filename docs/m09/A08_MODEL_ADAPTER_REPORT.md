# A08 public target adapters and output modes

Baseline A07 `33f0c3c0534babaa84a171b418d2451c4669826d`, observed CLEAN.

`listWorkspaceModels` reads actual model/capability/compiler registries, preserving raw nullable capabilities and explicit reserved/unimplemented reasons. Compiler availability does not imply Provider execution readiness. `createWorkspaceModelAdapter` requires independent exact definition.version, model-scoped outputMode and accepted generationMode, validates explicit options/capability target/version/mode, and constructs only existing public H3/Seedance20/Seedance25/Kling/Veo adapters. No version is parsed from model IDs; capabilityVersion is not modelVersion; no reserved adapter is fabricated.

`compileWorkspaceModel` applies only explicit target selection and recompiles the accepted neutral IR through the existing A05 public Version bridge. It does not read source facts, parse Script again, call the planning model or translate an earlier model prompt. Source IR, captured Script/facts and existing Versions remain intact. Explicit execution options are supplied to both the actual adapter and Core Version compiler verification.

Evidence `.tmp/m09/logs/`: meaningful selector RED13/13; final selection/unknown/mismatch tests15/15 (`a08-model-final.log`). Actual native compilation tests14/14 (`a08-compilation-all-modes.log`) cover all five models, four H3 output renderers and six generation modes, with unchanged accepted IR/no additional planning calls. Fresh engine full66/66 and Node integration31/31, failed/cancelled/skipped/todo0 (`a08-engine-all-final.log`). Build/typecheck/lint/format/diff/root-import checks pass, warnings0. Bundled null duration/reference capabilities remain null and compiled provenance remains unverified; Provider capability validation is assigned to A09. No Core source or M08 migration/seal changes.

`MODEL_ADAPTER_INTEGRATION_PASS=YES`; `PROMPT_TO_PROMPT_TRANSLATION=NO`. H06 awaits independent Provider capability verification and Main/runtime checks.
