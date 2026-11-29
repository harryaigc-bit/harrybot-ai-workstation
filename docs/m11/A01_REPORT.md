# M11-A01 public domain contracts

Start commit: `7687506fe11e0df39046cff35d0eecb85d382aa9`. Branch: `integration/m11`, verified M10 base unchanged. Commit identity is recorded at the next stage checkpoint.

Added `packages/workflow-domain` with public source, template, target, mapping, serializer, validation, compiled-plan, package-manifest and export-record contracts. Canonical execution-package and Prompt Version types are derived from the existing public `PromptWorkspaceState`; no duplicate canonical fact owner. Media snapshots contain exact AssetVersion identities and role ordering, without filesystem read authority. The future execution extension is explicitly disabled.

Runtime boundaries validate exact Project/Work/ACT-or-EPISODE/active adjacent-node segment parentage; preserve a 600-second business interval; detach/deep-freeze snapshots; distinguish unfinished full-scope skips from completed incompatible blockers; block zero eligible content. Errors are Chinese domain errors for later Main sanitization. The lockfile change adds only the new workspace importer using already pinned dependencies; no resolution or pinned Core change.

## Actual verification

- `pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy --filter @hairuibo/workflow-domain test`: initial RED exit 1, 5 failures / 4 passes, due to missing public functions. Negative-only throw assertions alone were insufficient; added a callable-boundary/domain-error check before final verification.
- First GREEN task set failed ESLint's `no-undef` for a bare `structuredClone`. Changed to the platform's `globalThis.structuredClone`, with cycle-safe recursive freeze; no suppression.
- Final command: `pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy exec turbo test typecheck lint build --filter=@hairuibo/workflow-domain --force --concurrency=1 --cache-dir=.tmp/m11/turbo-cache`. **Exit 0; 10/10 focused tests, 8/8 tasks, 0 cached; build/typecheck/lint pass, no lint warnings.** Log `.tmp/m11/logs/a01-green-final.log`, 31.417 seconds.
- Setup-only attempt using environment configuration failed Windows dependency-directory removal; explicit isolated-store flags reconciled installation offline, exit 0. No test result was claimed from that attempt. Use explicit flags on every direct pnpm operation.
- `git diff --check`: exit 0. Existing primary/M10 worktrees remain clean.
- Existing public owner regressions: `pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy --filter @hairuibo/portfolio-domain --filter @hairuibo/prompt-domain test`, exit 0; Prompt Domain 14/14 and Portfolio Domain 23/23. Log `.tmp/m11/logs/a01-owner-tests.log`.

Tests use explicitly authored contract data. No executable-template, live ComfyUI, UI, filesystem export or vendor result is claimed in A01. Next: A02 bounded real JSON analysis and import contracts.
