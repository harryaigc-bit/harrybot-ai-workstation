# M11 Export Package Contract

Output is a physical **directory package**, permitted by master section 9, containing execution inputs and provenance. Main asks for a real native destination, creates `工作流-<exportId>`, rejects overwrite and never defaults to Desktop. No ZIP serializer or generated video output is provided.

## Contents

| Path                                                | Contract                                                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`                                     | `hairuibo-workflow-package/1`; export ID/time, immutable snapshot, compiled-unit metadata, exact materials/relative staging, liveTargetLoad NOT_TESTED, cloudExecutionImplemented false |
| `README.txt`                                        | Chinese usage/staging, unknown dependency versions/install status, no execution claim, hash checks                                                                                      |
| `workflows/<generationSegmentId>/workflow.json`     | Separate serialized ComfyUI UI graph per exact adopted unit                                                                                                                             |
| `prompts/<generationSegmentId>/prompt.txt`          | Canonical immutable Prompt content                                                                                                                                                      |
| `prompts/<generationSegmentId>/negative_prompt.txt` | Only when canonical negative Prompt exists; never bound as positive                                                                                                                     |
| `inputs/images                                      | videos                                                                                                                                                                                  | audio/<versionId>-<sha256>.<ext>` | Actual exact AssetVersion bytes; safe deterministic names; only actual categories required |
| `parameters/<generationSegmentId>.json`             | Values and EXECUTION_PACKAGE/TEMPLATE/VERIFIED_ADAPTER provenance; original/aligned duration                                                                                            |
| `dependencies.json`                                 | Actual per-unit nodes/models/available source URLs, null unknown versions, UNKNOWN installation                                                                                         |
| `node-mapping.json`                                 | Template/version/approved bindings, adapterVersion and duration/seed policy                                                                                                             |
| `segments.json`                                     | Stable included intervals/exact units and explicit skipped unfinished IDs/reasons                                                                                                       |
| `validation.json`                                   | Blocking/warning readiness, JSON/recognized-graph validation, liveTargetLoad NOT_TESTED, dependenciesInstalled UNKNOWN                                                                  |
| `checksums.json`                                    | `hairuibo-workflow-checksums/1`; exact payload file set, sizes, SHA256; excludes itself                                                                                                 |

Verifier returns independent manifest/checksums digests persisted with the Project record. It checks membership, duplicates, safe names, file sizes/hashes, symlink/junction escape and rejects added/missing/tampered files. Snapshot contains Project/Work/Act-or-Episode/business Segment/Shot/generation/public Core/Prompt Version/ExecutionPackage identities, bindings, revisions, order/timing/continuity and exact AssetVersion roles. Upstream facts remain owned upstream. Credentials are refused at import; no intentional credential serialization or UI error exposure.

API graphs can be recognized at import but no API export adapter is verified. No `workflow_api.json` is emitted for current supported UI variants. UI/API interchangeability is never assumed.

The sealed public Core `GenerationExecutionPackage` contract declares its Prompt Version as its only prompt-content fact. M11 resolves that exact adopted version for each unit, rather than assigning a current editor or one chosen top-level version to unrelated units. Several actual adopted units can legitimately reference the same upstream version; the retained runtime example does so and its canonical text contains multiple groups. M11 preserves those bytes and identities without inventing an unowned per-unit Prompt splitter. No target execution or per-unit generated-video quality claim follows from this shared-version example.

## Staging, capabilities and atomicity

Copy existing `inputs/images`, `inputs/videos`, `inputs/audio` subdirectories to `ComfyUI/input/hairuibo/<exportId>/`, preserving names. Graph inputs use `hairuibo/<exportId>/images/<versionId>-<sha256>.png`, not absolute workstation paths or unresolved `inputs/...` strings. Open `workflow.json` as UI format. Confirm/install dependencies separately; the package never installs or executes them. Actual loading is NOT_TESTED.

Adapter `hairuibo-h3-ui/1` supports only exact audited t2v/i2v source hashes and recognized approved mappings. Both use genuine MiniMaxH3ImageToVideo; i2v input_image follows actual LoadImage → first_frame. Duration retains the real PrimitiveFloat → ComfyMathExpression → length chain, Python ties-to-even rounding, 24fps, 17k+5 frames, max 3600 and adopted capability limit. Linked resolution selection is retained without guessing undeclared width/height. Unsupported controls/durations/modes block.

Writer revalidates source/media after awaits and before publication. Shared ProjectSession rejects cancel/close/switch races. It exclusively writes into an owned staging directory under the verified selected parent, verifies, atomically renames, then synchronously commits the record without async gap. Handled failure rolls back owned output/staging and leaves no false completed record. Traversal, symlink/junction escape and overwrite are rejected. Cross-resource sudden power-loss atomicity is not proven.

Bounds: 5 MiB imported JSON; 2048 compiled units / 64 MiB estimate; 20000 payload files / 1 GiB writer. These are safety bounds, not constant-memory guarantees. Re-export takes a fresh source snapshot/check. Historical clone/import locations remain origin metadata, not new read/open authority.

## Actual examples and hashes

Produced through actual Electron/native dialogs from explicitly authored isolated test sources, public Core and labeled test_override capability, not live vendor output. Full examples retain 600s business metadata with five actual adopted units from a 61s Shot. The Movie Act t2v and Short Drama Episode t2v full-scope examples each explicitly skip one unfinished 300s interval. The i2v full-Act example skips exactly **zero business segments**, consistent with its actual source and manifest. Individual exports contain only the chosen interval and skip zero segments. No synthetic generated-video coverage is claimed.

Root: `D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/electron-runtime/run-2lzcOR/`. Original path `exports/工作流-<id>`; independent directory `clean-inspection/<id>`. Proof with absolute paths: [a10-runtime-proof.json](D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/artifacts/a10-runtime-proof.json).

| Scenario / export ID                                     | Manifest SHA256                                                  | checksums.json SHA256                                            | Files |
| -------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- | ----- |
| Movie Act t2v / 5e0274b2-a5de-48ed-abbf-9f5e7df0bf08     | de4363a89b095edef09d040df181040b77be38d5debba35605ee19fbba370ec5 | c591b1a1611d5337fca361a2ce9bbf33516d434f47d2b24fdc7fc81a73fd956c | 22    |
| Movie segment t2v / 55f855e5-7bfa-492c-9b49-dda1bc329800 | 862ddaeb9acd382960f4bf3a31cbdf6a31f199278a668dcd37f9af546c05a05f | d716cb0ec290edc497ac132bd9b029c0c6ae13b0727ea6eabd0be64899cea46a | 22    |
| Drama Episode t2v / 57c27150-d36d-45bb-a0a0-dfd4fb91746c | 13eca15fb575f9fc6dccb7d6acb55a5c9307f2139efd34814ba303e8141c2c14 | e5c169aeb243937995afe830e5d7e676831107ddce5566898aef14224747fe62 | 22    |
| Drama segment t2v / d2472895-b5a1-4216-b295-1d5a76be58a6 | 3be07b04f2105d6e9593d0ace700e5ab24903bc139fee1d3737ad506997b32a4 | 89568a2225400d54b261ead7df4e4e05e5fd2e693c6873aa409b839c974e5c6e | 22    |
| Movie Act i2v / 6eb81a86-c1d9-4478-b29e-6f21ed380aca     | c030d91bb290da0a8adaa60d03a0d884964ba21d026e0f5ea033d9cb470f5fe6 | 0016e621f88ed7cb81cfa333e9082e6cfce352792e6adce644cfbf70d4631c7b | 23    |

Actual PNG AssetVersion `d795cde0-d80d-426d-ae22-73abf2de681a`, SHA256 `05dd14c33aa05daa4e84c3e3da9e5968db8d4883fc376568152afbb15128afb3`. Its manifest role is input_image; graph staging points to those exact packaged bytes. Folder-missing handling was exercised by actual rename and then restoring the original directory.

## Reproduce existing package/database proofs

From M11 with Node native ABI restored:

```powershell
$env:PSModulePath="$env:WINDIR\System32\WindowsPowerShell\v1.0\Modules;$env:ProgramFiles\WindowsPowerShell\Modules;$env:USERPROFILE\Documents\WindowsPowerShell\Modules"
$env:TEMP='D:/hairuibo-worktrees/hairuibo-m11/.tmp/m11/os-temp'
$env:TMP=$env:TEMP
pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy --filter @hairuibo/workflow-production exec node --import tsx tests/audit-electron-runtime.mjs
node scripts/m11/final-audit.mjs
node scripts/m11/handoff-audit.mjs
```

The public native verifier reconciles original/copy hashes against actual records and checks Project/Registry/Global integrity. The handoff audit independently re-reads all package files and reconciles reports with final process evidence. Logs/exit witnesses remain in `.tmp/m11/`.

Full runtime reproduction: package-scoped `node --import tsx tests/prepare-electron-runtime.mjs` creates new isolated public-owner inputs/config; production Desktop build and existing `native:electron` prepare runtime; `node scripts/m11/runtime-driver.mjs` exercises actual Windows dialogs; `node scripts/m11/visual-runtime.mjs` takes actual views. Close Electron and restore cached original Node ABI before native audit/tests. Never switch ABI during active Node DB tests. Retained scripts define exact operations; new runs have new actual IDs/hashes. Preserve reviewed config/proof files before rerunning scripts that write those filenames.
