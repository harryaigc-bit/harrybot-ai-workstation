# M11-A03 first-use input mapping and reuse

Start commit: `48b6f4bfc2010a3c04153523fdcd7558bcda28de`. Public additions: `recognizeWorkflowInputs`, `approveWorkflowMapping`, `approveTemplateMapping` in the production package. No upstream contract or behavior changes.

Recognition rebuilds candidates from preserved original JSON, reads real graph connections and documented H3 widget metadata, identifies exact positive Prompt and first/last frame roles, protects negative conditioning and directly declared negative inputs. Known linked widget values are rejected as effective writable mappings. Ambiguous shared conditioning blocks. Director's extra widget values remain explicitly unresolved, without positional guessing or guessed API conversion. Manual unknown candidates must match literal type, role, parameter name, ownership of candidate, unique choice and bounded material order; Renderer cannot introduce an arbitrary path. Saving mappings creates a new template revision while retaining exact original bytes/hash and null target capability; subsequent exports reuse that mapping deterministically.

## Actual verification

- Initial RED: missing three public mapping functions, exit 1. Additional edge-case RED reproduced positive mapping of declared negative text and a linked RandomNoise seed, exit 1; both now reject with their specific error codes.
- First combined checks found TypeScript's `Array.isArray` narrowing a readonly typed input to `any[]`; retained runtime checks through explicitly unknown witnesses instead of discarding them or suppressing lint. An additional unnecessary conditional was corrected with the same runtime witness approach.
- Final command: `pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy exec turbo test typecheck lint build --filter=@hairuibo/workflow-production --force --concurrency=1 --cache-dir=.tmp/m11/turbo-cache`, **exit 0, 23/23 tests (10 mapping + 13 import), 9/9 tasks, 0 cached, 28.981s; typecheck/build/lint pass, zero warnings**. Log `.tmp/m11/logs/a03-checks-verified.log`.
- Real external H3 t2v and i2v graph inputs exercised; Director ambiguous widgets rejected. Authored conditioning graphs remain test fixtures, never production support claims. `git diff --check`: exit 0.

Remaining: A05 must separately prove target/model/mode capability and final serializer. Mapping approval alone does not mean a graph is executable. `LIVE_COMFYUI_LOAD_EXECUTION=NOT_TESTED`. Next: A04 real native source resolution and exact AssetVersion materialization.
