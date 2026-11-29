// PRE-M14 AUDIT: builds docs/pre-m14/PRE_M14_INTERFACE_INVENTORY.csv (one row per interface) from
//   - .tmp/pre-m14/artifacts/ipc-runtime-inventory.json (real registration + preload, see harness)
//   - static scans of apps/desktop/src (main, renderer), packages/*/src (exports, migrations).
// Read-only over application code. Usage: node scripts/pre-m14/build-inventory.mjs
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const rel = (p) => relative(root, p).split('\\').join('/');
const read = (p) => readFileSync(p, 'utf8');
function files(dir, test = () => true, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.turbo', 'test-results'].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, test, out);
    else if (test(full)) out.push(full);
  }
  return out;
}
const isTest = (p) =>
  /\.(test|spec)\.(ts|tsx|mjs)$|[\\/](tests?|__tests__|testing|test-helpers)[\\/]/u.test(p);
const src = (p) => /\.(ts|tsx)$/u.test(p) && !/\.d\.ts$/u.test(p);

const inv = JSON.parse(read(join(root, '.tmp/pre-m14/artifacts/ipc-runtime-inventory.json')));
const rows = [];
const add = (row) =>
  rows.push({
    ...row,
    ID: `${row.TYPE}-${String(rows.filter((r) => r.TYPE === row.TYPE).length + 1).padStart(4, '0')}`,
  });

// ---------- milestone / approval references per channel group ----------
const GROUP = {
  APP_CHANNELS: ['M01', 'MASTER M01 (IPC basics)'],
  PROJECT_CHANNELS: ['M03', 'MASTER M03 Project Core'],
  ASSET_CHANNELS: ['M04', 'MASTER M04 Asset Engine'],
  CHARACTER_CHANNELS: ['M05', 'MASTER M05 Character Engine; PRD 7 角色库'],
  STORY_CHANNELS: ['M06', 'MASTER M06 Story Engine; PRD 3 写作台'],
  SCREENPLAY_CHANNELS: ['M07', 'MASTER M07 Screenplay Editor; PRD 3 剧本'],
  LOCATION_CHANNELS: ['M08-A', 'MASTER M08 Location; PRD 5 场景库'],
  DATABASE_ENTRY_CHANNELS: ['M08-A', 'MASTER M08 Database; PRD 5 数据库'],
  WORLD_MAP_CHANNELS: ['M08-B', 'APPROVAL_UNVERIFIED as standalone module; PRD 6 作品集→地图'],
  PROMPT_CHANNELS: ['M09', 'MASTER M09 Prompt Engine; PRD 4 提示词'],
  PORTFOLIO_CHANNELS: ['M10', 'MASTER M10; docs/m10/M10_OPEN_DESIGN_CONTRACT.md; PRD 6'],
  WORKFLOW_CHANNELS: ['M11', 'MASTER M11; docs/m11 instruction; M14 补充指令 U1 工作流'],
  COMFYUI_CHANNELS: ['M12', 'docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md'],
  COMFYUI_EVENTS: ['M12', 'docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md'],
  COMFYUI_OVERLAY_CHANNELS: ['M12', 'docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md'],
  COMFYUI_OVERLAY_EVENTS: ['M12', 'docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md'],
  EXECUTION_CHANNELS: ['M13', 'docs/m13/M13_MASTER_INSTRUCTION_EN.txt §10 (minimum UI)'],
  EXECUTION_EVENTS: ['M13', 'docs/m13/M13_MASTER_INSTRUCTION_EN.txt'],
};

// ---------- main-process registration source per channel ----------
const mainFiles = files(join(root, 'apps/desktop/src/main'), (p) => src(p) && !isTest(p));
const channelFiles = new Map(); // value -> Set(file)
const groups = inv.contractGroups;
const valueOf = (group, key) => groups[group]?.[key];
for (const file of mainFiles) {
  const text = read(file);
  for (const m of text.matchAll(/\b([A-Z_]+_CHANNELS)\.([A-Z0-9_]+)\b/gu)) {
    const value = valueOf(m[1], m[2]);
    if (value)
      (channelFiles.get(value) ?? channelFiles.set(value, new Set()).get(value)).add(rel(file));
  }
  for (const m of text.matchAll(/Object\.values\(\s*([A-Z_]+_CHANNELS)\s*\)/gu))
    for (const value of Object.values(groups[m[1]] ?? {}))
      (channelFiles.get(value) ?? channelFiles.set(value, new Set()).get(value)).add(
        `${rel(file)} (loop)`,
      );
  for (const m of text.matchAll(/'(hairuibo:[a-z-]+:[a-z0-9-]+)'/gu))
    (channelFiles.get(m[1]) ?? channelFiles.set(m[1], new Set()).get(m[1])).add(
      `${rel(file)} (literal)`,
    );
}
const registered = new Set(inv.handled.map((h) => h.channel));
// Per-window registration (not reached by registerIpcHandlers): proven by source in these files.
const perWindow = new Set([
  ...Object.values(groups.COMFYUI_CHANNELS),
  ...Object.values(groups.COMFYUI_OVERLAY_CHANNELS),
  ...Object.values(groups.EXECUTION_CHANNELS),
]);

// ---------- handler module security profile ----------
const SECURITY = {
  'project-handlers.ts':
    'no sender check; TS-typed request only (no runtime validation); throws plain serialized error object',
  'asset-handlers.ts':
    'no sender check; no runtime validation; throws plain serialized error object; IMPORT/REPLACE write empty hash/size/mime',
  'character-handlers.ts':
    'no sender check; minimal runtime validation; throws plain serialized error object',
  'story-handlers.ts':
    'no sender check; minimal runtime validation; throws plain serialized error object',
  'database-entry-handlers.ts':
    'no sender check; partial runtime validation; throws plain serialized error object',
  'world-map-handlers.ts': 'world-map IPC guard (world-map-ipc-guard.ts); session guard',
  'prompt-handlers.ts': 'strict request guard + session guard; returns {ok,error}',
  'portfolio-handlers.ts': 'strict request guard + session guard; returns {ok,error}',
  'workflow-handlers.ts': 'strict request validation + session guard; returns {ok,error}',
  'comfy-handlers.ts':
    'sender restricted to main window / overlay view; strict parsing; returns {ok,error}',
  'execution-handlers.ts':
    'sender restricted to main window; strict validation; session guard; returns {ok,error}',
};
const securityOf = (filesSet) => {
  for (const f of filesSet ?? [])
    for (const [k, v] of Object.entries(SECURITY)) if (f.includes(k)) return v;
  return '';
};

// ---------- renderer consumers ----------
const rendererFiles = files(
  join(root, 'apps/desktop/src/renderer'),
  (p) => src(p) && !isTest(p) && !p.endsWith('vite-env.d.ts'),
);
const rendererText = rendererFiles.map((f) => ({ f: rel(f), t: read(f) }));
const overlayText = rendererText.filter((r) => r.f.includes('comfy-overlay'));
function consumers(path) {
  const parts = path.split('.');
  const rootName = parts[0];
  const corpus = rootName === 'hairuiboComfyOverlay' ? overlayText : rendererText;
  const found = [];
  if (parts.length === 2) {
    const name = parts[1];
    const call = new RegExp(`\\.${name}\\s*\\(`, 'u');
    for (const r of corpus) if (call.test(r.t)) found.push(r.f);
  } else if (parts.length === 3) {
    const [, ns, key] = parts;
    const direct = new RegExp(`\\.${ns}\\s*\\.\\s*${key}\\b`, 'u');
    const call = new RegExp(`\\.${key}\\s*\\(`, 'u');
    // Generic dispatch (e.g. this.call('GENERATE', …) → api.promptWorkspace[key]) uses the quoted key.
    const quoted = new RegExp(`['"]${key}['"]`, 'u');
    for (const r of corpus)
      if (direct.test(r.t) || (r.t.includes(ns) && (call.test(r.t) || quoted.test(r.t))))
        found.push(r.f);
  }
  // worldMapApi.ts only declares the typed surface (no calls), so it is never a consumer.
  return found.filter((f) => !f.endsWith('worldMapApi.ts'));
}

// ---------- preload rows ----------
const preloadByChannel = new Map();
for (const p of inv.preload) {
  for (const c of p.channels)
    (preloadByChannel.get(c) ?? preloadByChannel.set(c, []).get(c)).push(p.path);
  const channel = p.channels[0] ?? '';
  const event = channel.startsWith('event:');
  const used = consumers(p.path);
  const group =
    Object.entries(groups).find(
      ([g, values]) =>
        g !== 'IPC_CHANNELS' && Object.values(values).includes(channel.replace(/^event:/u, '')),
    )?.[0] ?? '';
  add({
    TYPE: event ? 'PRELOAD_SUBSCRIPTION' : 'PRELOAD_FUNCTION',
    NAME: p.path,
    SOURCE_FILE: p.path.startsWith('hairuiboComfyOverlay')
      ? 'apps/desktop/src/preload/comfy-overlay.ts'
      : 'apps/desktop/src/preload/index.ts (+ *-api.ts)',
    MILESTONE_ORIGIN: GROUP[group]?.[0] ?? '',
    PUBLIC_OR_INTERNAL: 'PUBLIC (renderer bridge)',
    BUSINESS_PURPOSE: `invokes ${channel}`,
    CURRENT_CONSUMER: used.join(' | ') || 'NONE_FOUND_IN_RENDERER',
    USER_VISIBLE: used.length ? 'INDIRECT' : 'NO',
    CURRENT_STATUS: used.length ? 'EXPOSED_AND_CONSUMED' : 'EXPOSED_NO_RENDERER_CONSUMER',
    APPROVAL_EVIDENCE: GROUP[group]?.[1] ?? 'APPROVAL_UNVERIFIED',
    UI_BINDING: used.length ? 'BOUND' : 'UNBOUND',
    SECURITY_NOTES: 'contextBridge function; channel allowlist (isAllowedChannel)',
    RECOMMENDED_ACTION: used.length
      ? 'KEEP'
      : 'KEEP (backend ready; bind in M14 if approved page needs it) / REQUIRES_USER_DECISION',
  });
}

// ---------- IPC channel + event rows ----------
for (const [group, values] of Object.entries(groups)) {
  if (group === 'IPC_CHANNELS') continue;
  const isEvent = group.endsWith('_EVENTS');
  for (const [key, value] of Object.entries(values)) {
    const reg = registered.has(value)
      ? 'REGISTERED (registerIpcHandlers)'
      : perWindow.has(value)
        ? 'REGISTERED_PER_WINDOW (comfy/execution handlers)'
        : isEvent
          ? 'PUSH_EVENT'
          : 'NOT_REGISTERED';
    const pre = preloadByChannel.get(value) ?? preloadByChannel.get(`event:${value}`) ?? [];
    const used = [...new Set(pre.flatMap((p) => consumers(p)))];
    const where = channelFiles.get(value);
    let status;
    if (reg === 'NOT_REGISTERED')
      status = pre.length ? 'BROKEN_EXPOSED_WITHOUT_HANDLER' : 'DECLARED_ONLY_NO_HANDLER';
    else if (!isEvent && !pre.length) status = 'HANDLER_WITHOUT_PRELOAD';
    else status = used.length ? 'END_TO_END_BOUND' : 'BACKEND_REACHABLE_NO_UI';
    add({
      TYPE: isEvent ? 'IPC_EVENT' : 'IPC_CHANNEL',
      NAME: value,
      SOURCE_FILE:
        [...(where ?? [])].join(' | ') || 'packages/ipc-contracts/src (declaration only)',
      MILESTONE_ORIGIN: GROUP[group]?.[0] ?? '',
      PUBLIC_OR_INTERNAL: group.startsWith('COMFYUI_OVERLAY')
        ? 'INTERNAL (overlay view only)'
        : 'PUBLIC (renderer IPC)',
      BUSINESS_PURPOSE: `${group}.${key}`,
      CURRENT_CONSUMER: pre.join(' | ') || 'NO_PRELOAD_FUNCTION',
      USER_VISIBLE: used.length ? 'YES' : 'NO',
      CURRENT_STATUS: `${reg}; ${status}`,
      APPROVAL_EVIDENCE: GROUP[group]?.[1] ?? 'APPROVAL_UNVERIFIED',
      UI_BINDING: used.join(' | ') || 'UNBOUND',
      SECURITY_NOTES: securityOf(where),
      RECOMMENDED_ACTION:
        status.startsWith('DECLARED_ONLY') || status.startsWith('BROKEN')
          ? 'NEEDS_PRE_M14_API (handler missing) or DEPRECATE_CANDIDATE — REQUIRES_USER_DECISION'
          : used.length
            ? 'KEEP'
            : 'KEEP (backend ready) / bind in M14 if approved',
    });
  }
}

// ---------- renderer: U1 entries, pages, UI actions ----------
const app = read(join(root, 'apps/desktop/src/renderer/App.tsx'));
const nav = [...app.matchAll(/\{\s*id:\s*'([a-z-]+)',\s*label:\s*'([^']+)'\s*\}/gu)];
// Approved IA (Open Design app.js MODS + M14 补充指令 + PRD v1.0 + docs/m10–m13 contracts); see PRE_M14_UI_OPEN_DESIGN_DIFF.md.
const U1_IA = {
  'portfolio': [
    'M10',
    'APPROVED: Open Design MODS 作品集 + docs/m10/M10_OPEN_DESIGN_CONTRACT.md',
    'KEEP',
  ],
  'prompt-workspace': [
    'M09',
    'APPROVED as 提示词 (Open Design MODS prompts.html; label differs: 提示词工作区)',
    'KEEP / REMAP_TO_APPROVED_PAGE (prompts.html structure)',
  ],
  'workflow': [
    'M11',
    'APPROVED: Open Design MODS 工作流; workflow.html provenance UNVERIFIED (docs/m11)',
    'KEEP',
  ],
  'comfyui': [
    'M12',
    'APPROVED: docs/m12/M12_APPROVED_DESIGN_ADDENDUM.md (comfyui.html hash)',
    'KEEP',
  ],
  'execution': [
    'M13',
    'APPROVAL_UNVERIFIED as U1 entry (M13 instruction §10 minimum UI; not in Open Design MODS)',
    'REQUIRES_USER_DECISION (keep U1 / REMAP_TO_APPROVED_PAGE)',
  ],
  'database-entry': [
    'M08',
    'APPROVED as 数据库 (MODS database.html); current label 资料库 and structure differ',
    'REMAP_TO_APPROVED_PAGE (数据库)',
  ],
  'expression': [
    'M08',
    'APPROVAL_UNVERIFIED as U1 entry; approved placement = 数据库 → 表情库 (M14 数据库模块指令 §二)',
    'REMAP_TO_APPROVED_PAGE (数据库 → 表情库) — REQUIRES_USER_DECISION',
  ],
  'action': [
    'M08',
    'APPROVAL_UNVERIFIED as U1 entry; approved placement = 数据库 → 动作库 (M14 数据库模块指令 §二)',
    'REMAP_TO_APPROVED_PAGE (数据库 → 动作库) — REQUIRES_USER_DECISION',
  ],
  'dialogue': [
    'M08',
    'APPROVAL_UNVERIFIED as U1 entry; approved placement = 数据库 → 对话库 (M14 数据库模块指令 §二)',
    'REMAP_TO_APPROVED_PAGE (数据库 → 对话库) — REQUIRES_USER_DECISION',
  ],
  'location': [
    'M08',
    'APPROVAL_UNVERIFIED as U1 entry; approved placement = 数据库 → 场景库 (M14 数据库模块指令 §二)',
    'REMAP_TO_APPROVED_PAGE (数据库 → 场景库) — REQUIRES_USER_DECISION',
  ],
  'world-map': [
    'M08-B',
    'APPROVAL_UNVERIFIED as U1 entry; approved placement = 作品集 U3 四页签 地图 (M14 补充指令 L176)',
    'REMAP_TO_APPROVED_PAGE (作品集 → 地图) — REQUIRES_USER_DECISION',
  ],
};
const routes = [
  ...app.matchAll(/case '([a-z-]+)':\s*\n?\s*return\s*(?:\(?\s*)<?([A-Za-z]+)/gu),
].map((m) => [m[1], m[2]]);
for (const [, id, label] of nav)
  add({
    TYPE: 'UI_U1_ENTRY',
    NAME: `${label} (${id})`,
    SOURCE_FILE: 'apps/desktop/src/renderer/App.tsx (NAV_ITEMS)',
    MILESTONE_ORIGIN: U1_IA[id]?.[0] ?? '',
    PUBLIC_OR_INTERNAL: 'USER_VISIBLE',
    BUSINESS_PURPOSE: `renders ${routes.find(([r]) => r === id)?.[1] ?? '?'}`,
    CURRENT_CONSUMER: 'user',
    USER_VISIBLE: 'YES',
    CURRENT_STATUS: 'REACHABLE',
    APPROVAL_EVIDENCE: U1_IA[id]?.[1] ?? 'APPROVAL_UNKNOWN',
    UI_BINDING: 'BOUND',
    SECURITY_NOTES: '',
    RECOMMENDED_ACTION: U1_IA[id]?.[2] ?? 'REQUIRES_USER_DECISION',
  });
for (const [id, component] of routes)
  if (!nav.some((n) => n[1] === id))
    add({
      TYPE: 'UI_ROUTE',
      NAME: `${id} → ${component}`,
      SOURCE_FILE: 'apps/desktop/src/renderer/App.tsx (renderContent)',
      MILESTONE_ORIGIN: '',
      PUBLIC_OR_INTERNAL: 'USER_VISIBLE',
      BUSINESS_PURPOSE: 'route without its own U1 entry',
      CURRENT_CONSUMER: 'reached from another page or the title (home)',
      USER_VISIBLE: 'YES',
      CURRENT_STATUS: 'REACHABLE_INDIRECT',
      APPROVAL_EVIDENCE: 'APPROVAL_UNVERIFIED',
      UI_BINDING: 'BOUND',
      SECURITY_NOTES: '',
      RECOMMENDED_ACTION:
        id === 'home'
          ? 'REQUIRES_USER_DECISION (diagnostic home page not in approved IA)'
          : 'KEEP (detail view of a library page)',
    });
// Buttons with literal Chinese/text labels, per file.
for (const r of rendererText) {
  if (!r.f.endsWith('.tsx') && !r.f.endsWith('overlay.ts')) continue;
  const labels = new Set();
  // Multi-line <button>…</button>: literal text, else Chinese string literals inside, else aria-label.
  for (const m of r.t.matchAll(/<button\b([^>]*)>([\s\S]{0,600}?)<\/button>/gu)) {
    const aria = /aria-label=["'{]+([^"'}]+)/u.exec(m[1])?.[1];
    const literals = [...m[2].matchAll(/'([^'\n]{1,40})'/gu)].map((x) => x[1]);
    const text = m[2]
      .replace(/<[^>]+>/gu, ' ')
      .replace(/\{[^{}]*\}/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim();
    const label = (
      text ||
      literals.filter((x) => /[一-鿿]/u.test(x)).join(' / ') ||
      aria ||
      ''
    ).trim();
    if (label && /[一-鿿A-Za-z]/u.test(label)) labels.add(label.slice(0, 60));
  }
  for (const label of labels) {
    if (!label) continue;
    add({
      TYPE: 'UI_BUTTON',
      NAME: label,
      SOURCE_FILE: r.f,
      MILESTONE_ORIGIN: '',
      PUBLIC_OR_INTERNAL: 'USER_VISIBLE',
      BUSINESS_PURPOSE: 'literal button label (static scan)',
      CURRENT_CONSUMER: 'user',
      USER_VISIBLE: 'YES (if page reachable)',
      CURRENT_STATUS: 'STATIC_SCAN',
      APPROVAL_EVIDENCE: 'inherits the page entry approval (UI_U1_ENTRY rows)',
      UI_BINDING: 'STATIC_SCAN (handler not traced per button)',
      SECURITY_NOTES: '',
      RECOMMENDED_ACTION: 'KEEP (re-verify against the approved page in M14)',
    });
  }
}

// ---------- persistence: tables ----------
const migDir = join(root, 'packages/database/src/migrations');
const builtin = read(join(migDir, 'builtin-migrations.ts'));
const scopeAt = (index) => {
  const r = builtin.indexOf('const REGISTRY_MIGRATIONS');
  const g = builtin.indexOf('const GLOBAL_MIGRATIONS');
  const p = builtin.indexOf('const PROJECT_MIGRATIONS');
  return index > p ? 'PROJECT' : index > g ? 'GLOBAL' : index > r ? 'APP_REGISTRY' : '?';
};
const tables = [];
for (const m of builtin.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_0-9]+)/gu)) {
  const before = builtin.slice(0, m.index);
  const id = [...before.matchAll(/id:\s*'([^']+)'/gu)].at(-1)?.[1] ?? '';
  tables.push({
    table: m[1],
    scope: scopeAt(m.index),
    migration: id,
    file: 'builtin-migrations.ts',
  });
}
for (const name of readdirSync(migDir).filter((n) => /^m\d+.*-migration\.ts$/u.test(n))) {
  const text = read(join(migDir, name));
  const id = /id:\s*'([^']+)'/u.exec(text)?.[1] ?? '';
  for (const m of text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_0-9]+)/gu))
    tables.push({ table: m[1], scope: 'PROJECT', migration: id, file: name });
}
const pkgSrc = files(
  join(root, 'packages'),
  (p) => src(p) && !isTest(p) && !p.includes(`${'migrations'}`),
);
const pkgText = pkgSrc.map((f) => ({ f: rel(f), t: read(f) }));
const lifecycleText = pkgText.filter((x) =>
  /lifecycle|contributor|remap|backup|clone|duplicate|export|import/u.test(x.f),
);
for (const t of tables) {
  const re = new RegExp(`\\b${t.table}\\b`, 'u');
  const users = pkgText
    .filter((x) => re.test(x.t) && !/lifecycle|contributor/u.test(x.f))
    .map((x) => x.f);
  const life = lifecycleText.filter((x) => re.test(x.t)).map((x) => x.f);
  add({
    TYPE: 'DB_TABLE',
    NAME: `${t.scope}.${t.table}`,
    SOURCE_FILE: `packages/database/src/migrations/${t.file}`,
    MILESTONE_ORIGIN: t.migration,
    PUBLIC_OR_INTERNAL: 'INTERNAL (persistence)',
    BUSINESS_PURPOSE: `created by migration ${t.migration}`,
    CURRENT_CONSUMER: users.slice(0, 6).join(' | ') || 'NO_NON_TEST_REFERENCE_OUTSIDE_MIGRATIONS',
    USER_VISIBLE: 'NO',
    CURRENT_STATUS: users.length ? 'REFERENCED_BY_CODE' : 'UNREFERENCED_OUTSIDE_MIGRATION',
    APPROVAL_EVIDENCE: 'INTERNAL (no product approval required); origin migration recorded',
    UI_BINDING: 'N/A',
    SECURITY_NOTES: life.length
      ? `lifecycle owner: ${life.slice(0, 3).join(' | ')}`
      : 'no explicit lifecycle reference (generic copy only)',
    RECOMMENDED_ACTION: users.length
      ? 'KEEP'
      : 'DEPRECATE_CANDIDATE after dependency analysis — REQUIRES_USER_DECISION',
  });
}

// ---------- package public exports ----------
const allSrc = [
  ...files(join(root, 'packages'), (p) => src(p) && !isTest(p)),
  ...files(join(root, 'apps'), (p) => src(p) && !isTest(p)),
].map((f) => ({ f: rel(f), t: read(f) }));
const pkgDirs = readdirSync(join(root, 'packages')).filter((d) =>
  existsSync(join(root, 'packages', d, 'src/index.ts')),
);
const PKG_ORIGIN = {
  'shared-types': 'M01',
  'ui': 'M01',
  'logger': 'M00/M01',
  'error-codes': 'M00/M01',
  'ipc-contracts': 'M01+',
  'database': 'M02',
  'project-core': 'M03',
  'asset-core': 'M04',
  'character-core': 'M05',
  'story-engine': 'M06',
  'screenplay-engine': 'M07',
  'location-core': 'M08-A',
  'database-entry-core': 'M08-A',
  'blocking-preview': 'M08-A',
  'world-map-core': 'M08-B',
  'prompt-domain': 'M09',
  'prompt-engine': 'M09',
  'prompt-workspace': 'M09',
  'portfolio-domain': 'M10',
  'portfolio-production': 'M10',
  'workflow-domain': 'M11',
  'workflow-production': 'M11',
  'execution-domain': 'M13',
  'execution-production': 'M13',
};
for (const dir of pkgDirs) {
  const index = read(join(root, 'packages', dir, 'src/index.ts'));
  const names = new Map();
  for (const m of index.matchAll(/export\s+(type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/gu))
    for (const raw of m[2].split(',')) {
      const part = raw.trim().replace(/^type\s+/u, '');
      if (!part) continue;
      const name = part.includes(' as ') ? part.split(' as ')[1].trim() : part;
      names.set(name, {
        kind: m[1] || raw.trim().startsWith('type ') ? 'type' : 'value',
        from: m[3],
      });
    }
  for (const m of index.matchAll(
    /export\s+(?:async\s+)?(function|class|const|interface|type|enum)\s+([A-Za-z0-9_]+)/gu,
  ))
    names.set(m[2], {
      kind: ['interface', 'type'].includes(m[1]) ? 'type' : 'value',
      from: 'index.ts',
    });
  const star = [...index.matchAll(/export\s+(type\s+)?\*\s+from\s*'([^']+)'/gu)].map((m) => m[2]);
  const others = allSrc.filter((x) => !x.f.startsWith(`packages/${dir}/`));
  for (const [name, info] of names) {
    const re = new RegExp(`\\b${name}\\b`, 'u');
    const users = others
      .filter((x) => re.test(x.t))
      .map((x) => x.f.split('/').slice(0, 2).join('/'));
    const uniq = [...new Set(users)];
    add({
      TYPE: dir === 'prompt-engine' ? 'CORE_BRIDGE_EXPORT' : 'PACKAGE_EXPORT',
      NAME: `@hairuibo/${dir}:${name}`,
      SOURCE_FILE: `packages/${dir}/src/index.ts (from ${info.from})`,
      MILESTONE_ORIGIN: PKG_ORIGIN[dir] ?? '',
      PUBLIC_OR_INTERNAL: 'PUBLIC (package API)',
      BUSINESS_PURPOSE: info.kind,
      CURRENT_CONSUMER: uniq.join(' | ') || 'NO_CONSUMER_OUTSIDE_PACKAGE',
      USER_VISIBLE: 'NO',
      CURRENT_STATUS: uniq.length ? 'CONSUMED' : 'EXPORTED_UNCONSUMED',
      APPROVAL_EVIDENCE: 'INTERNAL package API (milestone seal); no product approval required',
      UI_BINDING: 'N/A',
      SECURITY_NOTES: '',
      RECOMMENDED_ACTION: uniq.length
        ? 'KEEP'
        : 'KEEP (public contract) / CONSOLIDATE_LATER after review',
    });
  }
  for (const target of star)
    add({
      TYPE: 'PACKAGE_EXPORT_STAR',
      NAME: `@hairuibo/${dir}:* from ${target}`,
      SOURCE_FILE: `packages/${dir}/src/index.ts`,
      MILESTONE_ORIGIN: PKG_ORIGIN[dir] ?? '',
      PUBLIC_OR_INTERNAL: 'PUBLIC (package API)',
      BUSINESS_PURPOSE: 'wildcard re-export (symbols not enumerated)',
      CURRENT_CONSUMER: '',
      USER_VISIBLE: 'NO',
      CURRENT_STATUS: 'NOT_ENUMERATED',
      APPROVAL_EVIDENCE: 'INTERNAL package API (milestone seal); no product approval required',
      UI_BINDING: 'N/A',
      SECURITY_NOTES: '',
      RECOMMENDED_ACTION: 'KEEP (symbols counted under the target module)',
    });
}

// ---------- Director Core public API used by the workstation ----------
const coreUses = new Map();
for (const x of allSrc)
  for (const m of x.t.matchAll(/\bcore\.([A-Za-z][A-Za-z0-9_]+)/gu))
    if (/prompt-engine|portfolio|workflow|execution|desktop/u.test(x.f))
      (coreUses.get(m[1]) ?? coreUses.set(m[1], new Set()).get(m[1])).add(
        x.f.split('/').slice(0, 2).join('/'),
      );
for (const [name, users] of coreUses)
  add({
    TYPE: 'DIRECTOR_CORE_API_USE',
    NAME: `@prompt-skills/h3-prompt-director:${name}`,
    SOURCE_FILE: 'vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz (root export)',
    MILESTONE_ORIGIN: 'M09+',
    PUBLIC_OR_INTERNAL: 'EXTERNAL PUBLIC (Core root API)',
    BUSINESS_PURPOSE: 'Director Core capability used via loadDirectorCore()',
    CURRENT_CONSUMER: [...users].join(' | '),
    USER_VISIBLE: 'NO',
    CURRENT_STATUS: 'CONSUMED',
    APPROVAL_EVIDENCE: 'metadata/M09_CORE_DEPENDENCY.json pin',
    UI_BINDING: '',
    SECURITY_NOTES: '',
    RECOMMENDED_ACTION: 'KEEP',
  });

// ---------- write ----------
const columns = [
  'ID',
  'NAME',
  'TYPE',
  'SOURCE_FILE',
  'MILESTONE_ORIGIN',
  'PUBLIC_OR_INTERNAL',
  'BUSINESS_PURPOSE',
  'CURRENT_CONSUMER',
  'USER_VISIBLE',
  'CURRENT_STATUS',
  'APPROVAL_EVIDENCE',
  'UI_BINDING',
  'SECURITY_NOTES',
  'RECOMMENDED_ACTION',
];
const cell = (v) => `"${String(v ?? '').replace(/"/gu, '""')}"`;
mkdirSync(join(root, 'docs/pre-m14'), { recursive: true });
writeFileSync(
  join(root, 'docs/pre-m14/PRE_M14_INTERFACE_INVENTORY.csv'),
  '\uFEFF' +
    [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') +
    '\r\n',
);
const summary = {};
for (const r of rows) {
  summary[r.TYPE] ??= { total: 0, byStatus: {} };
  summary[r.TYPE].total += 1;
  const key = r.CURRENT_STATUS;
  summary[r.TYPE].byStatus[key] = (summary[r.TYPE].byStatus[key] ?? 0) + 1;
}
writeFileSync(
  join(root, '.tmp/pre-m14/artifacts/inventory-summary.json'),
  JSON.stringify({ rows: rows.length, summary, tables: tables.length }, null, 2),
);
console.log(
  JSON.stringify(
    {
      rows: rows.length,
      byType: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, v.total])),
    },
    null,
    1,
  ),
);
