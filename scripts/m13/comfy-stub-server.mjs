// AUTHORED TEST STUB — NOT ComfyUI. A minimal HTTP stand-in for the ComfyUI endpoints M13 uses
// (prompt queue, history, queue, interrupt, view, upload, system_stats) plus a fake frontend page
// exposing the `window.app` / `comfyAPI` surface the M12/M13 bridge scripts call. Results produced
// with it are never evidence of live ComfyUI execution.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

// 1x1 PNG (authored test bytes) returned as the generated output image.
export const STUB_OUTPUT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** Fake ComfyUI frontend installed into `window` (browser page or VM sandbox). */
export const FAKE_FRONTEND_SCRIPT = `(() => {
  const base = window.__COMFY_STUB_BASE__ || '';
  const store = { openWorkflows: [{ filename: 'Unsaved Workflow' }], activeWorkflow: null, getWorkflowByPath: () => null };
  const app = {
    rootGraph: { nodes: [] },
    graph: null,
    current: null,
    extensionManager: { workflow: store },
    async loadGraphData(graph, _clean, _restore, name) {
      const workflow = { filename: name };
      store.openWorkflows.push(workflow);
      store.activeWorkflow = workflow;
      app.current = JSON.parse(JSON.stringify(graph));
      app.rootGraph = { nodes: (graph.nodes || []).map((node) => ({ id: node.id })) };
    },
    async graphToPrompt() {
      const graph = app.current || { nodes: [], links: [] };
      const output = {};
      for (const node of graph.nodes || []) {
        const inputs = {};
        (node.widgets_values || []).forEach((value, index) => { inputs['widget_' + index] = value; });
        for (const link of graph.links || []) if (link[3] === node.id) inputs['link_' + link[4]] = [String(link[1]), link[2]];
        output[String(node.id)] = { class_type: node.type, inputs };
      }
      return { workflow: graph, output };
    },
  };
  const api = {
    clientId: 'stub-client',
    async queuePrompt(number, prompt) {
      const response = await fetch(base + '/api/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.output, client_id: api.clientId, extra_data: { extra_pnginfo: { workflow: prompt.workflow } }, number }),
      });
      const body = await response.json();
      if (!response.ok) { const error = new Error('stub prompt rejected'); error.response = body; throw error; }
      return body;
    },
  };
  window.app = app;
  window.comfyAPI = { api: { api } };
  window.LiteGraph = { registered_node_types: Object.fromEntries((window.__COMFY_STUB_NODES__ || []).map((type) => [type, {}])) };
  window.__COMFYUI_FRONTEND_VERSION__ = 'stub-1.0.0';
})();`;

const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
  });

/**
 * Start the stub. `nodes`: registered node types. `runMs`: when set, prompts run automatically
 * (pending → running → done) on timers; otherwise tests drive them with `advance()`.
 * `outcome(prompt)`: 'success' | 'error' | 'no-output' decides how each prompt finishes.
 * `version`: reported `comfyui_version` (default '0.33.0'); `legacyInterrupt`: ignore `prompt_id`
 * like servers before targeted interruption; `beforeInterrupt()`: hook to simulate races.
 */
export async function startComfyStub(options = {}) {
  const nodes = options.nodes ?? ['MiniMaxH3ImageToVideo', 'LoadImage'];
  const state = {
    pending: [],
    running: null,
    history: new Map(),
    uploads: new Map(),
    outputs: new Map(),
    prompts: [],
    interrupts: 0,
    interrupted: [],
    requests: [],
  };
  let number = 0;
  const outcome = options.outcome ?? (() => 'success');
  const finish = (entry, interrupted = false) => {
    const kind = interrupted ? 'interrupted' : outcome(entry.prompt);
    const outputs = {};
    if (kind === 'success') {
      const filename = `hairuibo_${String(state.history.size + 1).padStart(5, '0')}_.png`;
      state.outputs.set(`output//${filename}`, options.outputBytes ?? STUB_OUTPUT_PNG);
      outputs['9'] = {
        images: [
          { filename, subfolder: '', type: 'output' },
          { filename: 'preview.png', subfolder: '', type: 'temp' },
        ],
      };
    }
    const messages =
      kind === 'error'
        ? [
            [
              'execution_error',
              {
                prompt_id: entry.id,
                node_type: 'MiniMaxH3ImageToVideo',
                exception_message: '远端生成失败（测试桩）',
              },
            ],
          ]
        : kind === 'interrupted'
          ? [['execution_interrupted', { prompt_id: entry.id }]]
          : [['execution_success', { prompt_id: entry.id }]];
    state.history.set(entry.id, {
      prompt: [entry.number, entry.id, entry.prompt, {}, ['9']],
      outputs,
      status: {
        status_str: kind === 'success' || kind === 'no-output' ? 'success' : 'error',
        completed: kind === 'success' || kind === 'no-output',
        messages,
      },
    });
  };
  const advance = () => {
    if (state.running) {
      finish(state.running);
      state.running = null;
      return 'finished';
    }
    const next = state.pending.shift();
    if (!next) return 'idle';
    state.running = next;
    return 'started';
  };
  let timer = null;
  if (options.runMs)
    timer = setInterval(
      () => {
        if (state.running && Date.now() - state.running.startedAt >= options.runMs) advance();
        else if (!state.running && state.pending.length) {
          advance();
          if (state.running) state.running.startedAt = Date.now();
        }
      },
      Math.max(20, Math.floor(options.runMs / 4)),
    );

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://stub.local');
    const path = url.pathname.replace(/^\/api\//u, '/');
    state.requests.push(`${request.method} ${url.pathname}`);
    try {
      if (request.method === 'GET' && url.pathname === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(
          `<!doctype html><html><head><meta charset="utf-8"><title>ComfyUI stub</title></head><body><p>ComfyUI 测试桩</p><script>window.__COMFY_STUB_NODES__=${JSON.stringify(nodes)};</script><script>${FAKE_FRONTEND_SCRIPT}</script></body></html>`,
        );
        return;
      }
      if (request.method === 'POST' && path === '/prompt') {
        const body = JSON.parse((await readBody(request)).toString('utf8'));
        const prompt = body.prompt;
        if (!prompt || typeof prompt !== 'object' || !Object.keys(prompt).length)
          return json(response, 400, {
            error: { type: 'prompt_no_outputs', message: 'Prompt has no outputs', details: '' },
            node_errors: {},
          });
        for (const [id, node] of Object.entries(prompt))
          if (!nodes.includes(node.class_type))
            return json(response, 400, {
              error: {
                type: 'invalid_prompt',
                message: `Cannot execute because node ${node.class_type} does not exist.`,
                details: `Node ID '#${id}'`,
              },
              node_errors: {},
            });
        const entry = {
          id: randomUUID(),
          number: number++,
          prompt,
          clientId: body.client_id,
          startedAt: 0,
        };
        state.prompts.push(entry);
        state.pending.push(entry);
        return json(response, 200, { prompt_id: entry.id, number: entry.number, node_errors: {} });
      }
      if (request.method === 'GET' && path === '/queue')
        return json(response, 200, {
          queue_running: state.running
            ? [[state.running.number, state.running.id, state.running.prompt, {}, ['9']]]
            : [],
          queue_pending: state.pending.map((entry) => [
            entry.number,
            entry.id,
            entry.prompt,
            {},
            ['9'],
          ]),
        });
      if (request.method === 'POST' && path === '/queue') {
        const body = JSON.parse((await readBody(request)).toString('utf8'));
        if (Array.isArray(body.delete))
          state.pending = state.pending.filter((entry) => !body.delete.includes(entry.id));
        return json(response, 200, {});
      }
      if (request.method === 'POST' && path === '/interrupt') {
        const raw = (await readBody(request)).toString('utf8');
        let body = {};
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          body = {};
        }
        options.beforeInterrupt?.();
        state.interrupts += 1;
        // Like ComfyUI server.py: a prompt_id-targeted interrupt only stops that prompt when it is
        // the running one; legacy servers ignore the body and interrupt whatever runs.
        const targeted = !options.legacyInterrupt && typeof body.prompt_id === 'string';
        if (state.running && (!targeted || state.running.id === body.prompt_id)) {
          state.interrupted.push(state.running.id);
          finish(state.running, true);
          state.running = null;
        }
        return json(response, 200, {});
      }
      const history = /^\/history\/([^/]+)$/u.exec(path);
      if (request.method === 'GET' && history) {
        const entry = state.history.get(decodeURIComponent(history[1]));
        return json(response, 200, entry ? { [decodeURIComponent(history[1])]: entry } : {});
      }
      if (request.method === 'GET' && path === '/view') {
        const key = `${url.searchParams.get('type')}/${url.searchParams.get('subfolder') ?? ''}/${url.searchParams.get('filename')}`;
        const bytes = state.outputs.get(key) ?? state.uploads.get(key);
        if (!bytes) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': bytes.length,
        });
        response.end(bytes);
        return;
      }
      if (request.method === 'POST' && path === '/upload/image') {
        const raw = await readBody(request);
        const text = raw.toString('latin1');
        const field = (name) =>
          new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`, 'u').exec(text)?.[1] ?? '';
        const file = /filename="([^"]+)"\r\nContent-Type: [^\r]+\r\n\r\n/u.exec(text);
        if (!file) return json(response, 400, {});
        const start = file.index + file[0].length;
        const end = text.lastIndexOf('\r\n--');
        const subfolder = field('subfolder');
        state.uploads.set(`input/${subfolder}/${file[1]}`, raw.subarray(start, end));
        return json(response, 200, { name: file[1], subfolder, type: 'input' });
      }
      if (request.method === 'GET' && path === '/system_stats')
        return json(response, 200, { system: { comfyui_version: options.version ?? '0.33.0' } });
      response.writeHead(404);
      response.end();
    } catch {
      response.writeHead(500);
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    port: address.port,
    baseUrl: `http://127.0.0.1:${address.port}/`,
    state,
    advance,
    close: () =>
      new Promise((resolve) => {
        if (timer) clearInterval(timer);
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
