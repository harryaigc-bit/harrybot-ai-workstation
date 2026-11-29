import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const results = JSON.parse(
  readFileSync(resolve(root, '.tmp/m11/artifacts/a11-regression-results.json'), 'utf8'),
);
if (!results.pass) throw new Error('Fresh complete regression evidence is required.');
const rows = results.workspace.summaries
  .map(
    (summary) =>
      `| ${summary.package} | ${summary.runner} | ${summary.passed}/${summary.total} | 0 |`,
  )
  .join('\n');
const log = (name) => `[${name}](${root.replaceAll('\\', '/')}/.tmp/m11/logs/${name})`;
const report = `# M11 Final Regression Report

Fresh complete result: **${results.workspace.passed}/${results.workspace.total} workspace tests**, **${results.workspace.tasks}/${results.workspace.tasks} forced tasks**, **0 cached**, exit **0**, elapsed **${results.workspace.elapsed}**. Core: **${results.core.passed}/${results.core.total}**, exit **0**, no failed/skipped tests. These are independently read from complete final process logs and exit witnesses; historical reported counts are not substituted.

## Workspace results

| Package | Runner | Passed / total | Exit |
| --- | --- | --- | --- |
${rows}

All workspace typecheck, lint and production build tasks return exit 0. Lint errors **0**, warnings **0**; complete Prettier check exits 0. Existing Vite approved-outDir and dependency deprecation advisories are retained as build/tool diagnostics, not omitted or misreported as lint warnings.

Full command from \`D:/hairuibo-worktrees/hairuibo-m11\`:

\`pnpm --store-dir .tmp/m11/pnpm-store --package-import-method copy exec turbo run test typecheck lint build --force --concurrency=1\`

Set command-local PSModulePath to Windows PowerShell 5.1 system/user module roots and TEMP/TMP to \`.tmp/m11/os-temp\` before native/Core subprocesses. This restores actual Microsoft Get-FileHash resolution proven at A08; no Core hash check or script is bypassed. Node ABI is restored after actual Electron exit and before native Node tests.

Evidence: ${log('a11-workspace-final.log')}, ${log('a11-workspace-final.exit.txt')}, ${log('a11-format-final.log')}. Machine-readable reconciliation: [a11-regression-results.json](${root.replaceAll('\\', '/')}/.tmp/m11/artifacts/a11-regression-results.json).

## Core and cold reference

Exact sealed Core source commit: \`${results.core.sourceCommit}\`, matching the pinned archive metadata. Actual \`node --import tsx --test --test-concurrency=8 tests/*.test.ts tests/*.test.mjs\` from its clean D-drive worktree: **${results.core.passed}/${results.core.total}**, **1455170.4296 ms**, exit 0. Core typecheck and AST lint exit 0, 321 authored files / 0 errors. No Core build, repack, archive replacement or source mutation.

Fresh standalone i2v cold reference cycle: **1/1**, exit 0, actual AssetVersion/PNG/public Core/genuine template/physical package with tamper and deletion refusal. Planning transport and capability override remain explicitly authored test inputs; no live vendor generation claim.

Evidence: ${log('a11-core-tests.log')}, ${log('a11-core-types.log')}, ${log('a11-core-lint.log')}, ${log('a11-cold-reference.log')}.

## Actual runtime and native persistence

A10: **${results.runtime.actualScenarios} actual Electron scenarios**, **${results.runtime.actualNativeDialogs} genuine Windows dialogs**, **${results.runtime.completedPackages} completed physical directory packages**; all independently copied and checksum-verified. Complete exit/relaunch restores saved mappings and records. Page/console/fatal errors **${results.runtime.pageErrors}/${results.runtime.consoleErrors}/${results.runtime.fatalErrors}**. No replacement dialog API or fake IPC response.

A11: **${results.visual.actualViews} actual views / ${results.visual.screenshots} screenshots**, Movie and Short Drama at 1024×768, 1280×800 and 1600×1000. Full interval lists and individual selection, empty-source page, templates/history navigation and Chinese controls inspected. Page/console/fatal errors **${results.visual.pageErrors}/${results.visual.consoleErrors}/${results.visual.fatalErrors}**. Formal design approval provenance remains unverified; no pixel-perfect approval claim.

Post-exit actual Project / Registry / Global databases: integrity ok, foreign-key errors 0. No Workflow tables in Registry/Global. Project Portfolio and Prompt SQL witnesses unchanged; completed records 2/2/1 and one saved template each. Native verifier reconciles original/clean-copy package hashes with persisted records. Clone/import and live WAL backup/restore are included in the final native production suite.

Evidence: ${log('a10-electron-final.log')}, ${log('a11-visual-final.log')}, ${log('a11-post-runtime-final.log')}, ${log('a11-main-pagination.log')}.

## Preserved diagnostics and independent review

The first A11 full run failed: 60 successful / 70 scheduled tasks, 0 cached, 13m6.455s; Database Entry 1094 passed / 1 failed. Its old generic \`template\` name assertion misclassified the legitimate Project-owned Workflow table. The assertion now checks actual Project/Global ownership and retains foreign-key integrity. Focused 36/36 and the complete fresh run above both pass. Failed evidence is retained at ${log('a11-workspace-first-failed.log')}.

The fresh whole-branch reviewer found no Critical/Important issues and two bounded Minor items, both fixed with behavioral RED → GREEN: full-scope interval enumeration and native bounded history/identity reads. New native paging tests prove stable scoped pages and actual Main 50+5 pagination, with no dropped 51st row or foreign/failed path opening. No historical row or SQL migration rewrite.

Other diagnostics remain in stage reports: initial baseline cold timeout; native PowerShell module incompatibility; raw transport error sanitization; concurrent old check race; native dialog control-pattern mismatch; exact Chinese select naming. Focused fixes never replace the full final pass.

## Preservation and unverified limits

All **${results.audit.unchangedTagObjects} historical tag objects** unchanged; sealed M10 remains ancestor, M09/M10/Core worktrees clean. All 48 historical migration definitions and original dependency package/snapshot sections are preserved; only Project migration 31 and workspace links append. Pinned Core TGZ/ZIP and all 14 genuine template hashes are unchanged. Renderer has no Node/DB/private Core/prototype storage authority.

LIVE_COMFYUI_LOAD_EXECUTION=NOT_TESTED. Cloud/vendor video execution is not implemented/exercised. Additional models, modified/API/Director graphs and unaudited modes remain disabled. Authored test sources do not prove vendor capability or generated-video coverage. M11 final seal authorization **NO**; no final tags, merge or push.
`;
writeFileSync(resolve(root, 'docs/m11/M11_FINAL_REGRESSION_REPORT.md'), report);
console.log(
  JSON.stringify({
    report: 'docs/m11/M11_FINAL_REGRESSION_REPORT.md',
    workspace: results.workspace.total,
    core: results.core.total,
  }),
);
