import type { JsonValue } from '@hairuibo/workflow-domain';
export interface FrontendProbe {
  ready: boolean;
  version: string | null;
}
export const FRONTEND_PROBE_SCRIPT = `(() => {
  const app = window.app;
  const store = app && app.extensionManager && app.extensionManager.workflow;
  const version = typeof window.__COMFYUI_FRONTEND_VERSION__ === 'string' ? window.__COMFYUI_FRONTEND_VERSION__ : null;
  return {
    ready: !!app && typeof app.loadGraphData === 'function' && !!store && Array.isArray(store.openWorkflows) && typeof store.getWorkflowByPath === 'function',
    version,
  };
})()`;
export function parseFrontendProbe(value: unknown): FrontendProbe {
  if (!value || typeof value !== 'object') return { ready: false, version: null };
  const record = value as Record<string, unknown>;
  const version =
    typeof record['version'] === 'string' && /^[\w.+-]{1,40}$/u.test(record['version'])
      ? record['version']
      : null;
  return { ready: record['ready'] === true, version };
}
export const MODAL_PROBE_SCRIPT = `(() => {
  const candidates = document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
  for (const element of candidates) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none') return true;
  }
  return false;
})()`;
export function parseModalProbe(value: unknown): boolean {
  return value === true;
}
export function buildMissingNodesScript(
  types: readonly string[],
  subgraphIds: readonly string[],
): string {
  return `(() => {
  const registered = (window.LiteGraph && window.LiteGraph.registered_node_types) || null;
  if (!registered) return { ok: false };
  const types = ${JSON.stringify(types)};
  const subgraphs = new Set(${JSON.stringify(subgraphIds)});
  return { ok: true, missing: types.filter((type) => !subgraphs.has(type) && !(type in registered)) };
})()`;
}
export function parseMissingNodes(value: unknown): string[] | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record['ok'] !== true || !Array.isArray(record['missing'])) return null;
  return record['missing'].filter((item): item is string => typeof item === 'string').slice(0, 64);
}
export function buildLoadScript(baseName: string, graph: JsonValue): string {
  return `(async () => {
  const app = window.app;
  const store = app && app.extensionManager && app.extensionManager.workflow;
  if (!app || typeof app.loadGraphData !== 'function' || !store || !Array.isArray(store.openWorkflows) || typeof store.getWorkflowByPath !== 'function')
    return { status: 'UNSUPPORTED' };
  const base = ${JSON.stringify(baseName)};
  const taken = (name) => store.openWorkflows.some((w) => w && w.filename === name) || !!store.getWorkflowByPath('workflows/' + name + '.json');
  let name = base;
  for (let i = 2; taken(name); i++) { if (i > 99) return { status: 'NAME_TAKEN' }; name = base + ' (' + i + ')'; }
  const before = store.openWorkflows.length;
  try {
    await app.loadGraphData(${JSON.stringify(graph)}, true, true, name);
  } catch (error) {
    return { status: 'FAILED' };
  }
  const active = store.activeWorkflow;
  const graph = app.rootGraph || app.graph;
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : graph && Array.isArray(graph._nodes) ? graph._nodes : [];
  return {
    status: 'LOADED',
    name,
    activeName: active && typeof active.filename === 'string' ? active.filename : null,
    openCountBefore: before,
    openCountAfter: store.openWorkflows.length,
    nodeIds: nodes.map((node) => String(node.id)),
  };
})()`;
}
export function buildVideoWorkflowLoadScript(name: string, prompt: JsonValue): string {
  return `(async () => {
    const resolveApp = () => window.comfyAPI?.app?.app ?? window.app;
    const ready = (app) => typeof app?.loadApiJson === 'function' && typeof app?.canvas?.setGraph === 'function';
    let app = resolveApp();
    for (let i = 0; i < 120 && !ready(app); i++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      app = resolveApp();
    }
    if (!ready(app)) return { ready: false, reason: 'frontend-not-ready' };
    const name = ${JSON.stringify(name)};
    const prompt = ${JSON.stringify(prompt)};
    if (await app.loadApiJson(prompt, name) === false) return { ready: false, reason: 'load-aborted' };
    const graph = app.rootGraph || app.graph;
    const nodes = graph && (graph.nodes || graph._nodes);
    const expected = Object.entries(prompt);
    if (!Array.isArray(nodes) || nodes.length !== expected.length ||
        !expected.every(([id, entry]) => nodes.some(node => String(node.id) === id && node.type === entry.class_type)))
      return { ready: false, reason: 'node-readback-mismatch' };
    const api = (window.comfyAPI && window.comfyAPI.api && window.comfyAPI.api.api) || app.api;
    return { ready: true, clientId: api && api.clientId, workflow: graph.serialize() };
  })()`;
}
export interface LoadReadback {
  status: 'LOADED' | 'UNSUPPORTED' | 'NAME_TAKEN' | 'FAILED';
  name: string | null;
  activeName: string | null;
  openCountBefore: number;
  openCountAfter: number;
  nodeIds: string[];
}
export function parseLoadReadback(value: unknown): LoadReadback {
  const failed: LoadReadback = {
    status: 'FAILED',
    name: null,
    activeName: null,
    openCountBefore: 0,
    openCountAfter: 0,
    nodeIds: [],
  };
  if (!value || typeof value !== 'object') return failed;
  const record = value as Record<string, unknown>;
  const status = record['status'];
  if (status === 'UNSUPPORTED' || status === 'NAME_TAKEN' || status === 'FAILED')
    return { ...failed, status };
  if (status !== 'LOADED') return failed;
  const text = (key: string): string | null => {
    const item = record[key];
    return typeof item === 'string' && item.length <= 300 ? item : null;
  };
  const count = (key: string): number => {
    const item = record[key];
    return typeof item === 'number' && Number.isSafeInteger(item) ? item : -1;
  };
  const ids = Array.isArray(record['nodeIds'])
    ? record['nodeIds'].filter((id): id is string => typeof id === 'string').slice(0, 4096)
    : [];
  return {
    status: 'LOADED',
    name: text('name'),
    activeName: text('activeName'),
    openCountBefore: count('openCountBefore'),
    openCountAfter: count('openCountAfter'),
    nodeIds: ids,
  };
}
export function isConfirmedOpen(readback: LoadReadback, sourceNodeIds: readonly string[]): boolean {
  if (readback.status !== 'LOADED' || !readback.name) return false;
  const expected = [...sourceNodeIds].sort();
  const actual = [...readback.nodeIds].sort();
  return (
    readback.activeName === readback.name &&
    readback.openCountBefore >= 0 &&
    readback.openCountAfter === readback.openCountBefore + 1 &&
    expected.length === actual.length &&
    expected.every((id, index) => id === actual[index])
  );
}
export const OPEN_WORKFLOWS_SCRIPT = `(() => {
  const store = window.app && window.app.extensionManager && window.app.extensionManager.workflow;
  return store && Array.isArray(store.openWorkflows) ? store.openWorkflows.map((w) => (w && typeof w.filename === 'string' ? w.filename : '')) : null;
})()`;
export function parseOpenWorkflows(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string').slice(0, 1000);
}
