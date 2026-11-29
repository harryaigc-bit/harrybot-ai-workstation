import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';
import type { ComfyImportProgress } from '@hairuibo/workflow-domain';
import { ComfyConnection } from './comfy-connection';
import { ComfyImportService, workflowNameFromFile } from './comfy-import-service';
import type { ComfyFetch } from './comfy-uploader';
import {
  createFakeFrontend,
  fixtureRoot,
  uiGraph,
  writeFixturePackage,
} from './testing/comfy-fixtures';
import type { FakeFrontendOptions } from './testing/comfy-fixtures';

const ENDPOINT = normalizeComfyEndpoint('127.0.0.1:8188');

function connected(): ComfyConnection {
  const connection = new ComfyConnection();
  const revision = connection.setEndpoint(ENDPOINT, 'SESSION');
  connection.markConnected(revision);
  connection.markFrontend(revision, '1.45.21');
  return connection;
}

/** Fake ComfyUI upload server: stores bytes; optionally renames or corrupts. */
function fakeServer(mode: 'ok' | 'rename' | 'corrupt' | 'deny' = 'ok') {
  const stored = new Map<string, Buffer>();
  const uploads: { subfolder: string; filename: string; overwrite: string }[] = [];
  const fetcher: ComfyFetch = (url, init) => {
    const target = new URL(url);
    if (target.pathname === '/api/upload/image') {
      if (mode === 'deny') return Promise.resolve(new Response('', { status: 403 }));
      const body = Buffer.from(init?.body as ArrayBuffer).toString('latin1');
      const field = (name: string): string =>
        new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`, 'u').exec(body)?.[1] ?? '';
      const filename = /filename="([^"]+)"/u.exec(body)?.[1] ?? '';
      const start = body.indexOf('\r\n\r\n', body.indexOf('filename=')) + 4;
      const end = body.lastIndexOf('\r\n--');
      const bytes = Buffer.from(body.slice(start, end), 'latin1');
      const subfolder = field('subfolder');
      uploads.push({ subfolder, filename, overwrite: field('overwrite') });
      const name = mode === 'rename' ? filename.replace('.png', ' (1).png') : filename;
      stored.set(`${subfolder}/${name}`, mode === 'corrupt' ? Buffer.from('broken') : bytes);
      return Promise.resolve(Response.json({ name, subfolder, type: 'input' }));
    }
    if (target.pathname === '/api/view') {
      const key = `${target.searchParams.get('subfolder')}/${target.searchParams.get('filename')}`;
      const bytes = stored.get(key);
      return Promise.resolve(
        bytes ? new Response(new Uint8Array(bytes)) : new Response('', { status: 404 }),
      );
    }
    return Promise.resolve(new Response('', { status: 404 }));
  };
  return { fetcher, uploads, stored };
}

function setup(
  options: {
    frontend?: FakeFrontendOptions;
    server?: ReturnType<typeof fakeServer>;
    file?: string | null;
    directory?: string | null;
    connection?: ComfyConnection;
  } = {},
) {
  const frontend = createFakeFrontend(options.frontend);
  const server = options.server ?? fakeServer();
  const connection = options.connection ?? connected();
  const progress: ComfyImportProgress[] = [];
  const service = new ComfyImportService({
    connection,
    executeInMirror: (script) => frontend.execute(script),
    mirrorUrl: () => 'http://127.0.0.1:8188/',
    fetcher: server.fetcher,
    chooseJsonFile: () => Promise.resolve(options.file ?? null),
    chooseDirectory: () => Promise.resolve(options.directory ?? null),
    onProgress: (item) => progress.push(item),
    onBusyChange: () => undefined,
  });
  return { frontend, server, connection, service, progress };
}

function jsonFile(name: string, content: string): string {
  const path = join(fixtureRoot('comfy-json'), name);
  writeFileSync(path, content);
  return path;
}

describe('ComfyImportService — workflow JSON', () => {
  it('opens a verified UI-format JSON as one confirmed native tab', async () => {
    const file = jsonFile('我的工作流.json', JSON.stringify(uiGraph('提示词', null)));
    const { service, frontend, progress } = setup({ file });
    const outcome = await service.importJson();
    expect(outcome.status).toBe('SUCCEEDED');
    expect(outcome.openedCount).toBe(1);
    expect(frontend.loaded.map((item) => item.name)).toEqual(['我的工作流']);
    expect(frontend.store.openWorkflows).toHaveLength(2);
    expect(progress.map((item) => item.step)).toEqual(['PREPARING', 'VERIFYING', 'LOADING']);
  });

  it('opens a JSON graph with unknown nodes like native drop and warns visibly', async () => {
    const file = jsonFile('缺节点.json', JSON.stringify(uiGraph('提示词', null)));
    const { service, frontend } = setup({ file, frontend: { registered: ['LoadImage'] } });
    const outcome = await service.importJson();
    expect(outcome.status).toBe('SUCCEEDED');
    expect(frontend.loaded).toHaveLength(1);
    expect(outcome.detail).toBe(
      'ComfyUI 缺少 1 种节点：MiniMaxH3ImageToVideo，工作流已打开，但暂时无法运行。',
    );
  });

  it('refuses API-format JSON without loading or converting it', async () => {
    const api = { '1': { class_type: 'KSampler', inputs: { seed: 1 } } };
    const { service, frontend } = setup({ file: jsonFile('api.json', JSON.stringify(api)) });
    const outcome = await service.importJson();
    expect(outcome).toMatchObject({ status: 'FAILED', failureCode: 'API_FORMAT_UNSUPPORTED' });
    expect(outcome.message).toBe(
      '该文件是 ComfyUI 接口格式（API）工作流，暂不支持在 ComfyUI 界面中直接打开。',
    );
    expect(frontend.loaded).toEqual([]);
  });

  it('reports invalid JSON, non-ComfyUI JSON and credentials in Chinese', async () => {
    const invalid = await setup({ file: jsonFile('bad.json', '{ not json') }).service.importJson();
    expect(invalid).toMatchObject({ status: 'FAILED', failureCode: 'INVALID_JSON' });
    expect(invalid.message).toBe('工作流文件无效，请检查 JSON 格式。');
    const other = await setup({
      file: jsonFile('other.json', JSON.stringify({ hello: 'world' })),
    }).service.importJson();
    expect(other.failureCode).toBe('NOT_COMFYUI');
    const secret = await setup({
      file: jsonFile('secret.json', JSON.stringify({ ...uiGraph('x', null), api_key: 'abc' })),
    }).service.importJson();
    expect(secret.failureCode).toBe('UNSAFE_CONTENT');
  });

  it('treats a cancelled dialog as cancelled, never as success', async () => {
    const outcome = await setup({ file: null }).service.importJson();
    expect(outcome.status).toBe('CANCELLED');
  });

  it('refuses to import while ComfyUI is not connected or the frontend is not ready', async () => {
    const connection = new ComfyConnection();
    const revision = connection.setEndpoint(ENDPOINT, 'SESSION');
    connection.markConnected(revision);
    const outcome = await setup({ connection, file: 'x' }).service.importJson();
    expect(outcome.failureCode).toBe('NOT_CONNECTED');
  });

  it('reports a frontend without the native workflow store as unsupported', async () => {
    const file = jsonFile('a.json', JSON.stringify(uiGraph('x', null)));
    const outcome = await setup({ file, frontend: { withoutStore: true } }).service.importJson();
    expect(outcome.failureCode).toBe('TARGET_LOAD_UNSUPPORTED');
  });

  it('names tabs from the file without path characters', () => {
    expect(workflowNameFromFile('C:/x/a:b*c.JSON')).toBe('a_b_c');
    expect(workflowNameFromFile('.json')).toBe('导入的工作流');
  });
});

describe('ComfyImportService — complete M11 package', () => {
  it('opens every t2v unit as its own native tab in source order', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 't2v', units: 3 });
    const { service, frontend, server, progress } = setup({ directory: fixture.directory });
    const outcome = await service.importPackage();
    expect(outcome.status).toBe('SUCCEEDED');
    expect(outcome.openedCount).toBe(3);
    const prefix = `哈睿波特 ${fixture.exportId.slice(0, 8)} · `;
    expect(frontend.loaded.map((item) => item.name)).toEqual(
      ['01', '02', '03'].map((n) => prefix + n),
    );
    expect(frontend.loaded.map((item) => item.graph.nodes[0]?.widgets_values?.[0])).toEqual(
      fixture.prompts,
    );
    expect(server.uploads).toEqual([]);
    expect(progress.map((item) => item.step)).toEqual(['PREPARING', 'VERIFYING', 'LOADING']);
  });

  it('uploads exact i2v image bytes and rewrites only the bound reference to the staged name', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 'i2v', units: 2 });
    const server = fakeServer('rename');
    const { service, frontend, progress } = setup({ directory: fixture.directory, server });
    const outcome = await service.importPackage();
    expect(outcome.status).toBe('SUCCEEDED');
    expect(server.uploads).toEqual([
      {
        subfolder: `hairuibo/${fixture.exportId}/images`,
        filename: (fixture.imageReference as string).split('/').pop(),
        overwrite: 'false',
      },
    ]);
    const staged = (fixture.imageReference as string).replace('.png', ' (1).png');
    for (const item of frontend.loaded) {
      expect(item.graph.nodes[0]?.widgets_values?.[0]).toBe(staged);
      expect(item.graph.nodes[1]?.widgets_values?.[0]).toMatch(/^测试提示词/u);
    }
    const storedBytes = server.stored.get(staged) as Buffer;
    expect(createHash('sha256').update(storedBytes).digest('hex')).toBe(
      (fixture.imageReference as string).split('-').pop()?.replace('.png', ''),
    );
    expect(progress.map((item) => item.step)).toEqual([
      'PREPARING',
      'VERIFYING',
      'UPLOADING',
      'LOADING',
    ]);
  });

  it('opens nothing when the staged bytes do not match or upload is denied', async () => {
    for (const mode of ['corrupt', 'deny'] as const) {
      const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 'i2v' });
      const { service, frontend } = setup({
        directory: fixture.directory,
        server: fakeServer(mode),
      });
      const outcome = await service.importPackage();
      expect(outcome).toMatchObject({ status: 'FAILED', failureCode: 'UPLOAD_FAILED' });
      expect(frontend.loaded).toEqual([]);
    }
  });

  it('blocks every unit when ComfyUI lacks a required node', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 't2v' });
    const { service, frontend } = setup({
      directory: fixture.directory,
      frontend: { registered: ['LoadImage'] },
    });
    const outcome = await service.importPackage();
    expect(outcome).toMatchObject({ status: 'FAILED', failureCode: 'NODES_MISSING' });
    expect(outcome.detail).toBe('缺少节点：MiniMaxH3ImageToVideo');
    expect(frontend.loaded).toEqual([]);
  });

  it('never reports multi-open success when the frontend replaces tabs', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 't2v', units: 2 });
    const { service } = setup({ directory: fixture.directory, frontend: { replaceTabs: true } });
    const outcome = await service.importPackage();
    expect(outcome.status).not.toBe('SUCCEEDED');
    expect(outcome.openedCount).toBe(0);
    expect(outcome.units.map((unit) => unit.failureCode)).toEqual([
      'MULTI_OPEN_UNSUPPORTED',
      'TARGET_LOAD_FAILED',
    ]);
  });

  it('stops truthfully when the ComfyUI target changes during the import', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 't2v', units: 3 });
    const context = setup({ directory: fixture.directory });
    const original = context.frontend.execute;
    let loads = 0;
    const service = new ComfyImportService({
      connection: context.connection,
      executeInMirror: async (script) => {
        const result = await original(script);
        if (script.includes('loadGraphData(') && ++loads === 1) context.connection.beginLoad();
        return result;
      },
      mirrorUrl: () => 'http://127.0.0.1:8188/',
      fetcher: context.server.fetcher,
      chooseJsonFile: () => Promise.resolve(null),
      chooseDirectory: () => Promise.resolve(fixture.directory),
      onProgress: () => undefined,
      onBusyChange: () => undefined,
    });
    const outcome = await service.importPackage();
    expect(outcome.status).toBe('FAILED');
    expect(outcome.units.every((unit) => unit.failureCode === 'TARGET_CHANGED')).toBe(true);
  });

  it('refuses a second import while one is running', async () => {
    const fixture = writeFixturePackage(fixtureRoot('comfy-import'), { mode: 't2v' });
    const { service } = setup({ directory: fixture.directory });
    const first = service.importPackage();
    const second = await service.importJson();
    expect(second.failureCode).toBe('IMPORT_BUSY');
    expect((await first).status).toBe('SUCCEEDED');
  });
});
