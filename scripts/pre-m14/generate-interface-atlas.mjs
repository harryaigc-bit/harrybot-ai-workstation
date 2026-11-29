// Pre-M14 final interface atlas generator.
//
// Inputs are RUNTIME evidence, not text matching:
//   handlers.json  every channel registered by one real registerIpcHandlers() call
//                  (apps/desktop/src/main/ipc/handlers.test.ts, PRE_M14_ATLAS_HANDLERS_OUT)
//   preload.json   the channel each exposed Preload method invokes when called
//                  (apps/desktop/src/preload/index.test.ts, PRE_M14_ATLAS_PRELOAD_OUT)
// plus the channel registry (@hairuibo/ipc-contracts) and a scan of the Renderer sources.
// M12/M13 channels (COMFYUI_CHANNELS / EXECUTION_CHANNELS) are registered by the window
// bootstrap (main/index.ts) and covered by their own sealed suites, so they are marked as such.
//
// Run through scripts/pre-m14/build-interface-atlas.sh (or see docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.md).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import * as contracts from '../../packages/ipc-contracts/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const evidenceDir = join(repo, '.tmp/pre-m14-complete');
const handlers = new Set(
  JSON.parse(readFileSync(join(evidenceDir, 'atlas-handlers.json'), 'utf8')),
);
const preloadPairs = JSON.parse(readFileSync(join(evidenceDir, 'atlas-preload.json'), 'utf8'));

const IDENT = /[A-Za-z0-9_]/;
function hasToken(text, token) {
  for (let at = text.indexOf(token); at !== -1; at = text.indexOf(token, at + 1)) {
    const before = at === 0 ? '' : text[at - 1];
    const after = text[at + token.length] ?? '';
    if (!IDENT.test(before) && !IDENT.test(after)) return true;
  }
  return false;
}
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== 'node_modules' && entry !== 'dist') out.push(...walk(full));
    } else if (/[.]tsx?$/.test(full) && !/[.]test[.]tsx?$/.test(full) && !full.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}
const rendererFiles = walk(join(repo, 'apps/desktop/src/renderer'))
  .filter((f) => !f.includes('testing'))
  .map((f) => [f, readFileSync(f, 'utf8')]);
const mainFiles = walk(join(repo, 'apps/desktop/src/main'))
  .filter((f) => !f.endsWith('native-harness.ts'))
  .map((f) => [f, readFileSync(f, 'utf8')]);

const bootstrapServed = new Set([
  ...Object.values(contracts.COMFYUI_CHANNELS),
  ...Object.values(contracts.EXECUTION_CHANNELS),
]);

// channel -> every Preload method that invokes it
const preloadByChannel = new Map();
for (const { method, channels } of preloadPairs) {
  for (const channel of channels) {
    if (!preloadByChannel.has(channel)) preloadByChannel.set(channel, new Set());
    preloadByChannel.get(channel).add(method);
  }
}

// channel -> registry constant (`GROUP_CHANNELS.KEY`)
const constantByChannel = new Map();
for (const [exportName, value] of Object.entries(contracts)) {
  if (!exportName.endsWith('_CHANNELS') || typeof value !== 'object' || value === null) continue;
  for (const [key, channel] of Object.entries(value)) {
    if (typeof channel === 'string' && !constantByChannel.has(channel)) {
      constantByChannel.set(channel, `${exportName}.${key}`);
    }
  }
}

// Product classification per channel group (P11).
const GROUPS = {
  app: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '应用版本信息'],
  project: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '项目生命周期（路径类通道见 G-02b）'],
  asset: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '资产导入与管理'],
  character: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '人物、合集与人物关系'],
  story: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '故事结构（写作台故事大纲）'],
  script: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '剧本文档与版本历史'],
  aiwriting: [
    'FUTURE_AI_INTERFACE',
    'REQUIRES_USER_DECISION',
    'AI 写作提案（无已批准的在线模型执行路径）',
  ],
  location: [
    'LEGACY_MILESTONE_INTERFACE',
    'REMAP_TO_APPROVED_PAGE',
    '地点库（M07）→ 数据库模块场景库，映射待设计确认',
  ],
  dbentry: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '数据库条目、分类、绑定与同步'],
  library: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '十个数据库资料库目录与通用条目'],
  settings: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', 'API 与模型设置、凭据'],
  worldmap: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '世界地图 2D、地形绑定、导入导出'],
  work: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '作品列表与表头（写作台 U2，G-11）'],
  writing: [
    'APPROVED_PRODUCT_INTERFACE',
    'KEEP',
    '写作台领域：世界观、事件、弧线、备注、总览（G-11）',
  ],
  workspace: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '本设备界面偏好（DEC-03，不属于项目业务数据）'],
  portfolio: ['APPROVED_PRODUCT_INTERFACE', 'KEEP', '作品集与分段映射'],
  prompt: ['SEALED_PIPELINE_INTERFACE', 'PRESERVE_INTERNAL_ONLY', 'M09 提示词工作区'],
  workflow: ['SEALED_PIPELINE_INTERFACE', 'PRESERVE_INTERNAL_ONLY', 'M10–M12 工作流与 ComfyUI'],
  generation: ['SEALED_PIPELINE_INTERFACE', 'PRESERVE_INTERNAL_ONLY', 'M13 生成执行'],
};

// Why a declared channel has no handler (the only classes allowed: INTENTIONALLY_INTERNAL,
// DEPRECATED, NOT_REQUIRED_BY_APPROVED_UI, MISSING_IMPLEMENTATION, BLOCKED_BY_PRODUCT_DECISION).
const UNSERVED_CLASS = {
  // script:autosave-* — block commands persist immediately; the save indicator is derived from them
  script: 'NOT_REQUIRED_BY_APPROVED_UI',
  // aiwriting:request / edit-proposal-* — the prototype states it calls no model; no AI path approved
  aiwriting: 'BLOCKED_BY_PRODUCT_DECISION',
};

const rows = [];
for (const channel of Object.values(contracts.IPC_CHANNELS)) {
  const match = /^hairuibo:([^:]+):(.+)$/.exec(channel);
  const group = match?.[1] ?? '';
  const action = match?.[2] ?? '';
  const methods = [...(preloadByChannel.get(channel) ?? [])].sort();
  const registered = handlers.has(channel);
  const viaBootstrap = !registered && bootstrapServed.has(channel);
  const served = registered || viaBootstrap;
  const rendererHits = [];
  for (const method of methods) {
    const short = method.includes('.') ? method.split('.').pop() : method;
    for (const [file, text] of rendererFiles) {
      const exposed = method.startsWith('prompt.') ? `promptWorkspace.${short}` : method;
      const needle = exposed.includes('.') ? exposed : `.${exposed}`;
      if (text.includes(needle) && hasToken(text, short)) {
        rendererHits.push(relative(repo, file).split(sep).join('/'));
      }
    }
  }
  const constant = constantByChannel.get(channel) ?? '';
  const constantKey = constant.split('.')[1] ?? '';
  const handlerModules = viaBootstrap
    ? ['apps/desktop/src/main/index.ts (window bootstrap)']
    : mainFiles
        .filter(
          ([file, text]) =>
            constantKey !== '' &&
            hasToken(text, constantKey) &&
            /handle[A-Za-z]*[(<]/.test(text) &&
            !file.includes(`${sep}preload${sep}`),
        )
        .map(([file]) => relative(repo, file).split(sep).join('/'))
        .slice(0, 2);

  let status;
  if (!served) {
    status = group === 'aiwriting' ? 'BLOCKED_BY_USER_DECISION' : 'DECLARED_NOT_SERVED';
  } else if (methods.length === 0) {
    status = 'SERVED_WITHOUT_PRELOAD';
  } else if (rendererHits.length > 0) {
    status = 'BOUND_IN_CURRENT_RENDERER';
  } else {
    status = 'READY_FOR_M14_BINDING';
  }
  const [classification, disposition] = GROUPS[group] ?? ['UNCLASSIFIED', 'REQUIRES_USER_DECISION'];
  rows.push({
    channel,
    group,
    action,
    classification,
    disposition,
    status,
    preloadMethod: methods.join(';'),
    handlerModule: handlerModules.join(';'),
    rendererUse: [...new Set(rendererHits)].slice(0, 3).join(';'),
    unservedClass: served ? '' : (UNSERVED_CLASS[group] ?? 'MISSING_IMPLEMENTATION'),
  });
}
rows.sort((a, b) => (a.channel < b.channel ? -1 : 1));

const header = [
  'channel',
  'group',
  'action',
  'classification',
  'disposition',
  'status',
  'preloadMethod',
  'handlerModule',
  'rendererUse',
  'unservedClass',
];
const quote = (value) => `"${String(value).split('"').join('""')}"`;
const csv = [header.join(','), ...rows.map((r) => header.map((h) => quote(r[h])).join(','))].join(
  '\n',
);
writeFileSync(join(repo, 'docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.csv'), csv + '\n', 'utf8');

// Group summary
const byGroup = new Map();
for (const row of rows) {
  const entry = byGroup.get(row.group) ?? { total: 0, statuses: {} };
  entry.total += 1;
  entry.statuses[row.status] = (entry.statuses[row.status] ?? 0) + 1;
  byGroup.set(row.group, entry);
}
const totals = {};
for (const row of rows) totals[row.status] = (totals[row.status] ?? 0) + 1;

const lines = [];
lines.push('| Group | Classification | Disposition | Channels | Status breakdown | Scope |');
lines.push('| --- | --- | --- | ---: | --- | --- |');
for (const [group, entry] of [...byGroup.entries()].sort()) {
  const [classification, disposition, scope] = GROUPS[group] ?? ['UNCLASSIFIED', '-', '-'];
  const breakdown = Object.entries(entry.statuses)
    .sort()
    .map(([status, count]) => `${status}: ${count}`)
    .join('<br>');
  lines.push(
    `| \`${group}\` | ${classification} | ${disposition} | ${entry.total} | ${breakdown} | ${scope} |`,
  );
}
const unserved = rows.filter(
  (r) => r.status === 'DECLARED_NOT_SERVED' || r.status === 'BLOCKED_BY_USER_DECISION',
);
const summary = {
  registry: rows.length,
  registeredByHandlers: handlers.size,
  bootstrapServed: [...bootstrapServed].filter((c) => !handlers.has(c)).length,
  preloadMethods: preloadPairs.length,
  totals,
  unserved: unserved.map((r) => `${r.channel} (${r.unservedClass})`),
  groupTable: lines.join('\n'),
};
writeFileSync(join(evidenceDir, 'atlas-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify({ ...summary, groupTable: undefined }, null, 2));
