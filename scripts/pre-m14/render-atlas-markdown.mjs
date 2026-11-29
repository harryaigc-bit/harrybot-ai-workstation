// Renders docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.md from the evidence written by
// generate-interface-atlas.mjs (.tmp/pre-m14-complete/atlas-summary.json) and the CSV.
// Run: node scripts/pre-m14/render-atlas-markdown.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const summary = JSON.parse(
  readFileSync(join(repo, '.tmp/pre-m14-complete/atlas-summary.json'), 'utf8'),
);
const csv = readFileSync(join(repo, 'docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.csv'), 'utf8');
const rows = csv
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.slice(1, -1).split('","'));
// header: channel, group, action, classification, disposition, status, preloadMethod, ...
const bound = rows.filter((r) => r[5] === 'BOUND_IN_CURRENT_RENDERER');
const boundByGroup = {};
for (const r of bound) boundByGroup[r[1]] = (boundByGroup[r[1]] ?? 0) + 1;

const lines = [];
lines.push('# Pre-M14 Final Interface Atlas');
lines.push('');
lines.push(
  'Generated from runtime evidence by `scripts/pre-m14/generate-interface-atlas.mjs` and rendered by `scripts/pre-m14/render-atlas-markdown.mjs`. The complete per-channel inventory (channel, group, action, classification, disposition, status, Preload method, handler module, Renderer use) is `PRE_M14_FINAL_INTERFACE_ATLAS.csv` in this folder.',
);
lines.push('');
lines.push('## 1. Method (what "served" and "exposed" mean here)');
lines.push('');
lines.push('- **Registry**: every channel string in `IPC_CHANNELS` (`@hairuibo/ipc-contracts`).');
lines.push(
  '- **Served**: the channel is registered on `ipcMain` by one real `registerIpcHandlers()` call (dump hook in `apps/desktop/src/main/ipc/handlers.test.ts`, opt-in through `PRE_M14_ATLAS_HANDLERS_OUT`), or it belongs to `COMFYUI_CHANNELS` / `EXECUTION_CHANNELS`, which the window bootstrap (`main/index.ts`) registers and their own sealed suites cover.',
);
lines.push(
  '- **Exposed**: the Preload method that, when called, invokes the channel (dump hook in `apps/desktop/src/preload/index.test.ts`, opt-in through `PRE_M14_ATLAS_PRELOAD_OUT`; every exposed method is called once and the channel it hands to `ipcRenderer.invoke` is recorded).',
);
lines.push(
  '- **Bound in the current Renderer**: a Renderer source file (outside tests) that uses `window.hairuiboAPI` mentions the Preload method.',
);
lines.push('');
lines.push('## 2. Totals');
lines.push('');
lines.push(`| Measure | Count |`);
lines.push(`| --- | ---: |`);
lines.push(`| Channels in the registry | ${summary.registry} |`);
lines.push(`| Registered by \`registerIpcHandlers()\` | ${summary.registeredByHandlers} |`);
lines.push(`| Registered by the window bootstrap (M12 / M13) | ${summary.bootstrapServed} |`);
lines.push(
  `| Preload methods (flattened, including nested \`comfyui.\` / \`execution.\` / \`workflow.\` / \`prompt.\` / \`portfolio.\`) | ${summary.preloadMethods} |`,
);
for (const [status, count] of Object.entries(summary.totals).sort()) {
  lines.push(`| Status \`${status}\` | ${count} |`);
}
lines.push('');
lines.push('Status meanings:');
lines.push('');
lines.push(
  '- `READY_FOR_M14_BINDING` — served, exposed through Preload, not yet used by the current Renderer: M14 binds it.',
);
lines.push('- `BOUND_IN_CURRENT_RENDERER` — served, exposed and already used by a current page.');
lines.push(
  '- `BLOCKED_BY_USER_DECISION` — declared, not served: no approved design exists for it (AI writing: the approved prototype states it calls no model).',
);
lines.push(
  '- `DECLARED_NOT_SERVED` — declared in the registry without a handler and not required by the approved UI (script autosave, see the gap register G-06b).',
);
lines.push('');
lines.push('## 3. Groups: classification and disposition');
lines.push('');
lines.push(summary.groupTable);
lines.push('');
lines.push(
  'Classification vocabulary: `APPROVED_PRODUCT_INTERFACE` (the approved pages bind it), `SEALED_PIPELINE_INTERFACE` (M09–M13 contracts that stay as sealed), `LEGACY_MILESTONE_INTERFACE` (an earlier milestone interface whose approved page mapping is still to be confirmed), `FUTURE_AI_INTERFACE` (declared for AI features that have no approved execution path). Disposition vocabulary: `KEEP`, `REMAP_TO_APPROVED_PAGE`, `PRESERVE_INTERNAL_ONLY`, `REQUIRES_USER_DECISION`. Nothing is deleted or deprecated: no interface has been proven unused by a dependency review.',
);
lines.push('');
lines.push('## 4. Declared but not served');
lines.push('');
for (const entry of summary.unserved) lines.push(`- \`${entry}\``);
lines.push('');
lines.push('## 5. Already bound in the current Renderer');
lines.push('');
for (const [group, count] of Object.entries(boundByGroup).sort()) {
  lines.push(`- \`${group}\`: ${count} channels`);
}
lines.push('');
lines.push('## 6. Reproduce');
lines.push('');
lines.push('```bash');
lines.push('cd apps/desktop');
lines.push(
  'PRE_M14_ATLAS_HANDLERS_OUT=<abs>/atlas-handlers.json PRE_M14_ATLAS_PRELOAD_OUT=<abs>/atlas-preload.json npx vitest run src/main/ipc/handlers.test.ts src/preload/index.test.ts',
);
lines.push('# then, from the repository root');
lines.push(
  'pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/generate-interface-atlas.mjs',
);
lines.push('node scripts/pre-m14/render-atlas-markdown.mjs');
lines.push('```');
lines.push('');
writeFileSync(
  join(repo, 'docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.md'),
  lines.join('\n'),
  'utf8',
);
console.log('atlas markdown written', rows.length);
