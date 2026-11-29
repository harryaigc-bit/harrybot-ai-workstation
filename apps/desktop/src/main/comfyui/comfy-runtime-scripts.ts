/**
 * M13 execution through the REAL ComfyUI frontend in the M12 mirror.
 *
 * One fixed script opens the unit graph as a new native tab (same mechanism and read-back as the M12
 * import), lets ComfyUI's own `app.graphToPrompt()` convert it to the API prompt, and queues it
 * through ComfyUI's own frontend API (`api.queuePrompt`), which attaches the user's ComfyUI session
 * (for example account-based API nodes) without the workstation ever handling credentials. Data
 * goes in only as JSON literals; results are untrusted and parsed strictly.
 */
import type { JsonValue } from '@hairuibo/workflow-domain';
import { isConfirmedOpen } from './comfy-frontend-bridge';

export function buildQueueScript(baseName: string, graph: JsonValue): string {
  return `(async () => {
  const app = window.app;
  const store = app && app.extensionManager && app.extensionManager.workflow;
  if (!app || typeof app.loadGraphData !== 'function' || typeof app.graphToPrompt !== 'function' || !store || !Array.isArray(store.openWorkflows) || typeof store.getWorkflowByPath !== 'function')
    return { status: 'UNSUPPORTED' };
  const base = ${JSON.stringify(baseName)};
  const taken = (name) => store.openWorkflows.some((w) => w && w.filename === name) || !!store.getWorkflowByPath('workflows/' + name + '.json');
  let name = base;
  for (let i = 2; taken(name); i++) { if (i > 99) return { status: 'LOAD_FAILED' }; name = base + ' (' + i + ')'; }
  const before = store.openWorkflows.length;
  try {
    await app.loadGraphData(${JSON.stringify(graph)}, true, true, name);
  } catch (error) {
    return { status: 'LOAD_FAILED' };
  }
  const active = store.activeWorkflow;
  const graph = app.rootGraph || app.graph;
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : graph && Array.isArray(graph._nodes) ? graph._nodes : [];
  const readback = {
    name,
    activeName: active && typeof active.filename === 'string' ? active.filename : null,
    openCountBefore: before,
    openCountAfter: store.openWorkflows.length,
    nodeIds: nodes.map((node) => String(node.id)),
  };
  if (readback.activeName !== name) return { status: 'LOAD_FAILED', ...readback };
  let prompt;
  try {
    prompt = await app.graphToPrompt();
  } catch (error) {
    return { status: 'CONVERT_FAILED', ...readback, detail: String((error && error.message) || error).slice(0, 500) };
  }
  if (!prompt || typeof prompt.output !== 'object' || prompt.output === null) return { status: 'CONVERT_FAILED', ...readback };
  const api = (window.comfyAPI && window.comfyAPI.api && window.comfyAPI.api.api) || app.api;
  if (!api || typeof api.queuePrompt !== 'function')
    return { status: 'CONVERTED', ...readback, output: prompt.output, workflow: prompt.workflow };
  try {
    const response = await api.queuePrompt(0, prompt);
    return {
      status: 'QUEUED',
      ...readback,
      output: prompt.output,
      promptId: response && typeof response.prompt_id === 'string' ? response.prompt_id : null,
      clientId: typeof api.clientId === 'string' ? api.clientId : null,
      rejection: response && response.node_errors && Object.keys(response.node_errors).length ? response : null,
    };
  } catch (error) {
    return {
      status: 'REJECTED',
      ...readback,
      output: prompt.output,
      rejection: error && error.response ? error.response : null,
      detail: String((error && error.message) || error).slice(0, 500),
    };
  }
})()`;
}

export type ApiPrompt = Record<string, { class_type: string; inputs: Record<string, JsonValue> }>;

export type QueueReadback =
  | {
      status: 'UNSUPPORTED' | 'LOAD_FAILED' | 'CONVERT_FAILED';
      confirmed: false;
      detail: string | null;
    }
  | {
      status: 'QUEUED' | 'CONVERTED' | 'REJECTED';
      confirmed: boolean;
      name: string;
      output: ApiPrompt;
      workflow: JsonValue | null;
      promptId: string | null;
      clientId: string | null;
      rejection: unknown;
      detail: string | null;
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_NODES = 4096;

/** Strict API-prompt shape: node id → { class_type, inputs }. */
export function parseApiPrompt(value: unknown): ApiPrompt | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (!entries.length || entries.length > MAX_NODES) return null;
  const prompt: ApiPrompt = {};
  for (const [id, node] of entries) {
    if (!/^[\w:.-]{1,64}$/u.test(id) || !isRecord(node)) return null;
    if (typeof node['class_type'] !== 'string' || !isRecord(node['inputs'])) return null;
    prompt[id] = {
      class_type: node['class_type'],
      inputs: node['inputs'] as Record<string, JsonValue>,
    };
  }
  return prompt;
}

const text = (value: unknown, max = 500): string | null =>
  typeof value === 'string' && value.length <= max ? value : null;

export function parseQueueReadback(
  value: unknown,
  sourceNodeIds: readonly string[],
): QueueReadback {
  const record = isRecord(value) ? value : {};
  const status = record['status'];
  if (status === 'UNSUPPORTED' || status === 'LOAD_FAILED' || status === 'CONVERT_FAILED')
    return { status, confirmed: false, detail: text(record['detail']) };
  if (status !== 'QUEUED' && status !== 'CONVERTED' && status !== 'REJECTED')
    return { status: 'LOAD_FAILED', confirmed: false, detail: null };
  const output = parseApiPrompt(record['output']);
  const name = text(record['name'], 300);
  if (!output || !name) return { status: 'CONVERT_FAILED', confirmed: false, detail: null };
  const count = (key: string): number => {
    const item = record[key];
    return typeof item === 'number' && Number.isSafeInteger(item) ? item : -1;
  };
  const nodeIds = Array.isArray(record['nodeIds'])
    ? record['nodeIds'].filter((id): id is string => typeof id === 'string').slice(0, MAX_NODES)
    : [];
  const confirmed = isConfirmedOpen(
    {
      status: 'LOADED',
      name,
      activeName: text(record['activeName'], 300),
      openCountBefore: count('openCountBefore'),
      openCountAfter: count('openCountAfter'),
      nodeIds,
    },
    sourceNodeIds,
  );
  const promptId = text(record['promptId'], 200);
  return {
    status,
    confirmed,
    name,
    output,
    workflow: (record['workflow'] as JsonValue | undefined) ?? null,
    promptId: promptId && /^[\w-]{1,200}$/u.test(promptId) ? promptId : null,
    clientId: text(record['clientId'], 200),
    rejection: record['rejection'] ?? null,
    detail: text(record['detail']),
  };
}

/** The exact Prompt Version text must survive ComfyUI's own conversion as an input value. */
export function apiPromptCarries(prompt: ApiPrompt, expected: string): boolean {
  return Object.values(prompt).some((node) =>
    Object.values(node.inputs).some((value) => value === expected),
  );
}
