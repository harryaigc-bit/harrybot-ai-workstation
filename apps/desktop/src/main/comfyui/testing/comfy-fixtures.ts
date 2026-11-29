/**
 * AUTHORED TEST FIXTURES for M12 ComfyUI import tests. Not ComfyUI, not real M11 output and never
 * evidence of live loading. The synthetic package follows the M11 directory contract so that the
 * real public `verifyWorkflowPackage` accepts it; the fake frontend executes the real bridge
 * scripts in a VM sandbox against a minimal stand-in for ComfyUI's workflow store.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readdirSync,
  statSync,
  readFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { createContext, runInContext } from 'node:vm';

const sha = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');
// 1x1 transparent PNG (authored test bytes).
export const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

export function fixtureRoot(name: string): string {
  const base = resolve('../../.tmp/m12', name);
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, 'case-'));
}

export interface FixtureOptions {
  mode: 't2v' | 'i2v';
  units?: number;
  adapterVersion?: string;
  promptFileOverride?: string;
  materialCategory?: 'images' | 'videos';
  negative?: boolean;
}

function writeFile(root: string, path: string, content: Buffer | string): void {
  const full = join(root, ...path.split('/'));
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

export function rewriteChecksums(root: string): void {
  const files: { path: string; sizeBytes: number; hashSha256: string }[] = [];
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      const full = join(directory, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const path = relative(root, full).split(sep).join('/');
        if (path === 'checksums.json') continue;
        const bytes = readFileSync(full);
        files.push({ path, sizeBytes: bytes.length, hashSha256: sha(bytes) });
      }
    }
  };
  walk(root);
  writeFileSync(
    join(root, 'checksums.json'),
    JSON.stringify({ schemaVersion: 'hairuibo-workflow-checksums/1', files }, null, 2),
  );
}

export function uiGraph(prompt: string, image: string | null): Record<string, unknown> {
  const h3 = {
    id: 2,
    type: 'MiniMaxH3ImageToVideo',
    inputs: image ? [{ name: 'first_frame', type: 'IMAGE', link: 1 }] : [],
    outputs: [],
    widgets_values: [prompt],
  };
  return image
    ? {
        version: 0.4,
        nodes: [
          {
            id: 1,
            type: 'LoadImage',
            inputs: [],
            outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [1] }],
            widgets_values: [image, 'image'],
          },
          h3,
        ],
        links: [[1, 1, 0, 2, 0, 'IMAGE']],
      }
    : { version: 0.4, nodes: [h3], links: [] };
}

export function writeFixturePackage(
  root: string,
  options: FixtureOptions,
): {
  directory: string;
  exportId: string;
  unitIds: string[];
  prompts: string[];
  imageReference: string | null;
} {
  const exportId = randomUUID();
  const directory = join(root, `工作流-${exportId}`);
  mkdirSync(directory, { recursive: true });
  const count = options.units ?? 2;
  const unitIds = Array.from({ length: count }, () => randomUUID());
  const category = options.materialCategory ?? 'images';
  const imageName = `${randomUUID()}-${sha(PNG_BYTES)}.png`;
  const imagePath = `inputs/${category}/${imageName}`;
  const imageReference =
    options.mode === 'i2v' ? `hairuibo/${exportId}/${category}/${imageName}` : null;
  if (imageReference) writeFile(directory, imagePath, PNG_BYTES);
  const prompts = unitIds.map((id, index) => `测试提示词 ${index + 1}（${id.slice(0, 8)}）`);
  const units = unitIds.map((generationSegmentId, index) => {
    const graph = uiGraph(prompts[index] as string, imageReference);
    writeFile(directory, `workflows/${generationSegmentId}/workflow.json`, JSON.stringify(graph));
    writeFile(
      directory,
      `prompts/${generationSegmentId}/prompt.txt`,
      options.promptFileOverride ?? (prompts[index] as string),
    );
    const promptNode = imageReference ? 1 : 0;
    return {
      generationSegmentId,
      target: 'COMFYUI',
      format: 'COMFYUI_UI',
      adapterVersion: options.adapterVersion ?? 'hairuibo-h3-ui/1',
      bindings: [
        {
          mapping: { slotId: '2:widget_0', role: 'positive_prompt' },
          path: ['nodes', promptNode, 'widgets_values', 0],
        },
        ...(imageReference
          ? [
              {
                mapping: { slotId: '1:widget_0', role: 'first_frame' },
                path: ['nodes', 0, 'widgets_values', 0],
              },
            ]
          : []),
      ],
    };
  });
  const materials = imageReference
    ? unitIds.map((generationSegmentId) => ({
        generationSegmentId,
        role: 'input_image',
        hashSha256: sha(PNG_BYTES),
        path: imagePath,
        comfyUIInput: imageReference,
      }))
    : [];
  writeFile(
    directory,
    'manifest.json',
    JSON.stringify({
      schemaVersion: 'hairuibo-workflow-package/1',
      exportId,
      units,
      materials,
      liveTargetLoad: 'NOT_TESTED',
    }),
  );
  writeFile(
    directory,
    'segments.json',
    JSON.stringify({
      included: [
        {
          order: 0,
          units: unitIds.map((generationSegmentId, order) => ({ generationSegmentId, order })),
        },
      ],
      skipped: [],
    }),
  );
  rewriteChecksums(directory);
  return { directory, exportId, unitIds, prompts, imageReference };
}

export interface FakeFrontendOptions {
  registered?: string[];
  /** Simulate a frontend that replaces the current tab instead of adding one. */
  replaceTabs?: boolean;
  withoutStore?: boolean;
}

export interface FakeFrontend {
  store: { openWorkflows: { filename: string }[]; activeWorkflow: { filename: string } | null };
  loaded: { name: string; graph: { nodes: { id: number; widgets_values?: unknown[] }[] } }[];
  execute: (script: string) => Promise<unknown>;
}

/** Minimal stand-in for ComfyUI's `window.app` + workflow store, driven by the real scripts. */
export function createFakeFrontend(options: FakeFrontendOptions = {}): FakeFrontend {
  const loaded: { name: string; graph: { nodes: { id: number; widgets_values?: unknown[] }[] } }[] =
    [];
  const store = {
    openWorkflows: (options.replaceTabs ? [] : [{ filename: 'Unsaved Workflow' }]) as {
      filename: string;
    }[],
    activeWorkflow: null as { filename: string } | null,
    getWorkflowByPath: (_path: string) => null,
  };
  const app = {
    rootGraph: { nodes: [] as { id: number }[] },
    extensionManager: options.withoutStore ? {} : { workflow: store },
    loadGraphData(
      graph: { nodes: { id: number }[] },
      _clean: boolean,
      _restore: boolean,
      name: string,
    ): Promise<void> {
      loaded.push({ name, graph: structuredClone(graph) });
      const workflow = { filename: name };
      if (options.replaceTabs) store.openWorkflows = [workflow];
      else store.openWorkflows.push(workflow);
      store.activeWorkflow = workflow;
      app.rootGraph = { nodes: graph.nodes.map((node) => ({ id: node.id })) };
      return Promise.resolve();
    },
  };
  const registered = Object.fromEntries(
    (options.registered ?? ['LoadImage', 'MiniMaxH3ImageToVideo', 'KSampler']).map((type) => [
      type,
      {},
    ]),
  );
  const context = createContext({
    window: {
      app,
      LiteGraph: { registered_node_types: registered },
      __COMFYUI_FRONTEND_VERSION__: '1.45.21',
    },
  });
  return {
    store,
    loaded,
    execute: (script: string): Promise<unknown> =>
      Promise.resolve(runInContext(script, context) as unknown).then(
        (value): unknown => JSON.parse(JSON.stringify(value ?? null)) as unknown,
      ),
  };
}
