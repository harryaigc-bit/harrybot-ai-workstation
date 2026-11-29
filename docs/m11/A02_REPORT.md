# M11-A02 bounded external JSON import and registry

Start commit: `1bc5c69801155350d4c5e29e32d857ee2d8b2531`. No upstream production source, historic migration, tag or pinned Core changes.

Added `packages/workflow-production` public `analyzeWorkflowJson` and `createImportedTemplate`. Import preserves exact text/SHA256, distinguishes native ComfyUI UI and API graphs, bounds bytes/depth/elements/node/link counts, validates unique IDs and existing endpoint input/output connections, rejects invalid shapes, unsafe filenames, credentials/prototype fields and known code/process nodes. It inventories literal slot candidates and actual node/model dependencies with unknown installed status. Imported capabilities remain null; model/mode support is not inferred from filenames or node labels. The registry creates a project-scoped immutable revision identity, default filename-derived name and monotonically increased version; wrong-project updates fail.

Fourteen genuine external UI graphs were copied byte-for-byte into test fixtures with original SHA256 and provenance. Their `.json.txt` suffix prevents formatting from altering source evidence. They are never auto-seeded as production templates. A real VHS_LoadVideo node uses object widget serialization: this was investigated and explicitly supported while preserving nested preview data, rather than flattening it into guessed positional widgets. Duplicate dependency declarations retain real upstream download URLs.

## Actual verification

- Final clean import RED: exit 1, 5 failures / 6 passes due to missing import boundary. Registry/provenance RED: exit 1, missing registry and dropped model URL reproduced. Initial RED's fixture counter accidentally included provenance metadata; corrected and reran before implementation.
- Real-fixture diagnostic initially failed one test on the object widget shape; fixed only after examining the actual file. Initial combined checks failed 3 ESLint rules (bare Buffer and control regex); resolved with explicit `node:buffer` import and character-code checks, without suppressions.
- Final: `pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy exec turbo test typecheck lint build --filter=@hairuibo/workflow-production --force --concurrency=1 --cache-dir=.tmp/m11/turbo-cache`, **exit 0, 13/13 tests, 9/9 tasks, 0 cached, 29.268s; typecheck/build/lint pass, zero lint warnings**. Log `.tmp/m11/logs/a02-checks-final.log`.
- Offline isolated installation: exit 0; lockfile adds only the new importer with existing resolutions. `git diff --check`: exit 0.

`JSON_IMPORT_AND_STATIC_GRAPH_ANALYSIS=PASS`. `M11_COMFYUI_FORMAT_VALIDATED` remains pending actual mappings/serializer. `LIVE_COMFYUI_LOAD_EXECUTION=NOT_TESTED`. Unknown custom dependencies alone are declarations; a usable export still requires recognized essential graph semantics and capability validation. Next: A03 first-use mapping and reuse.
