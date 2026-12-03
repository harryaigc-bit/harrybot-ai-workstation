import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  WebContentsView: class {},
  dialog: {},
  ipcMain: {},
  shell: { openExternal: vi.fn() },
}));

import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';
import { ComfyConnection } from './comfy-connection';
import {
  MIRROR_WEB_PREFERENCES,
  isMirrorNavigationAllowed,
  isMirrorPermissionAllowed,
} from './comfy-security';
import { classifyPreflight } from './comfy-views';
import { parseConnect, parseFrame, parseGenerateVideo, parseLayout } from './comfy-handlers';
import {
  buildLoadScript,
  buildVideoWorkflowLoadScript,
  isConfirmedOpen,
  parseFrontendProbe,
  parseLoadReadback,
  parseModalProbe,
  MODAL_PROBE_SCRIPT,
} from './comfy-frontend-bridge';
import { ComfyUploadError, uploadAndVerifyInput } from './comfy-uploader';

const ENDPOINT = normalizeComfyEndpoint('127.0.0.1:8188');

describe('ComfyConnection', () => {
  it('starts unconfigured and only reaches CONNECTED for the current revision', () => {
    const connection = new ComfyConnection();
    expect(connection.view()).toMatchObject({
      status: 'UNCONFIGURED',
      message: '尚未配置 ComfyUI',
    });
    const first = connection.setEndpoint(ENDPOINT, 'SESSION');
    const second = connection.beginLoad();
    connection.markConnected(first);
    expect(connection.view().status).toBe('CONNECTING');
    connection.markConnected(second);
    connection.markFrontend(second, '1.45.21');
    expect(connection.view()).toMatchObject({
      status: 'CONNECTED',
      endpoint: '127.0.0.1:8188',
      frontendReady: true,
      frontendVersion: '1.45.21',
      message: null,
    });
  });
  it('resets frontend readiness on reload and reports failures in Chinese', () => {
    const connection = new ComfyConnection();
    const revision = connection.setEndpoint(ENDPOINT, 'ENVIRONMENT');
    connection.markConnected(revision);
    connection.markFrontend(revision, null);
    const next = connection.beginLoad();
    expect(connection.view().frontendReady).toBe(false);
    connection.markFailed(next, 'ACCESS_DENIED');
    expect(connection.view()).toMatchObject({
      status: 'ACCESS_DENIED',
      message: 'ComfyUI 拒绝了访问',
    });
  });
  it('notifies subscribers and survives a throwing listener', () => {
    const connection = new ComfyConnection();
    const seen: string[] = [];
    connection.subscribe(() => {
      throw new Error('listener');
    });
    const off = connection.subscribe((view) => seen.push(view.status));
    connection.setEndpoint(ENDPOINT, 'SESSION');
    off();
    connection.markUnconfigured();
    expect(seen).toEqual(['CONNECTING']);
  });
});

describe('mirror security policy', () => {
  it('keeps the remote page sandboxed with no Node and an in-memory partition', () => {
    expect(MIRROR_WEB_PREFERENCES).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      partition: 'hairuibo-comfyui-mirror',
    });
    expect(MIRROR_WEB_PREFERENCES.partition.startsWith('persist:')).toBe(false);
  });
  it('allows only same-origin navigation and inert subframes', () => {
    expect(isMirrorNavigationAllowed(ENDPOINT, 'http://127.0.0.1:8188/?x', true)).toBe(true);
    expect(isMirrorNavigationAllowed(ENDPOINT, 'https://example.com/', true)).toBe(false);
    expect(isMirrorNavigationAllowed(ENDPOINT, 'file:///C:/Windows', true)).toBe(false);
    expect(isMirrorNavigationAllowed(ENDPOINT, 'about:blank', true)).toBe(false);
    expect(isMirrorNavigationAllowed(ENDPOINT, 'about:blank', false)).toBe(true);
    expect(isMirrorNavigationAllowed(null, 'http://127.0.0.1:8188/', true)).toBe(false);
  });
  it('grants only same-origin sanitized clipboard writes', () => {
    const origin = 'http://127.0.0.1:8188/';
    expect(isMirrorPermissionAllowed(ENDPOINT, 'clipboard-sanitized-write', origin)).toBe(true);
    for (const permission of [
      'media',
      'notifications',
      'geolocation',
      'clipboard-read',
      'openExternal',
    ])
      expect(isMirrorPermissionAllowed(ENDPOINT, permission, origin)).toBe(false);
    expect(
      isMirrorPermissionAllowed(ENDPOINT, 'clipboard-sanitized-write', 'https://example.com/'),
    ).toBe(false);
  });
  it('classifies the preflight from real HTTP evidence', () => {
    const at = (status: number, url = 'http://127.0.0.1:8188/') => ({
      status,
      ok: status < 300,
      url,
    });
    expect(classifyPreflight(ENDPOINT, null)).toEqual({ ok: false, status: 'UNREACHABLE' });
    expect(classifyPreflight(ENDPOINT, at(200))).toEqual({ ok: true });
    expect(classifyPreflight(ENDPOINT, at(401))).toEqual({ ok: false, status: 'ACCESS_DENIED' });
    expect(classifyPreflight(ENDPOINT, at(403))).toEqual({ ok: false, status: 'ACCESS_DENIED' });
    expect(classifyPreflight(ENDPOINT, at(502))).toEqual({ ok: false, status: 'UNREACHABLE' });
    expect(classifyPreflight(ENDPOINT, at(200, 'https://login.example.com/'))).toMatchObject({
      ok: false,
      status: 'ACCESS_DENIED',
      message: 'ComfyUI 地址跳转到了其他网站，已阻止访问。',
    });
  });
});

describe('IPC request parsing', () => {
  it('accepts exact layout, frame and connect shapes only', () => {
    expect(
      parseLayout({ visible: true, rect: { x: 200.4, y: 64, width: 824, height: 704 } }),
    ).toEqual({
      visible: true,
      rect: { x: 200, y: 64, width: 824, height: 704 },
    });
    expect(parseLayout({ visible: false, rect: null })).toEqual({ visible: false, rect: null });
    expect(parseLayout({
      visible: true, overlayOnly: true, rect: { x: 200, y: 64, width: 824, height: 704 },
    })).toMatchObject({ visible: true, overlayOnly: true });
    expect(parseFrame({ mode: 'EXPANDED' })).toEqual({ mode: 'EXPANDED' });
    expect(parseFrame({ mode: 'RECT', rect: { x: 1, y: 2, width: 48, height: 48 } })).toMatchObject(
      {
        mode: 'RECT',
      },
    );
    expect(parseConnect({ address: '127.0.0.1:8188' })).toEqual({ address: '127.0.0.1:8188' });
    for (const bad of [
      () => parseLayout({ visible: 'yes', rect: null }),
      () => parseLayout({ visible: true, rect: { x: NaN, y: 0, width: 1, height: 1 } }),
      () => parseLayout({ visible: true, rect: { x: 0, y: 0, width: -1, height: 1 } }),
      () => parseLayout({ visible: true, rect: null, extra: 1 }),
      () => parseLayout({ visible: true, rect: null, overlayOnly: 'yes' }),
      () => parseFrame({ mode: 'EXPANDED', rect: { x: 0, y: 0, width: 1, height: 1 } }),
      () => parseFrame({ mode: 'FULLSCREEN' }),
      () => parseConnect({ address: 'x'.repeat(3000) }),
      () => parseConnect({ address: 1 }),
    ])
      expect(bad).toThrow('ComfyUI 请求无效。');
  });
});

describe('frontend bridge read-back', () => {
  it('parses probe results defensively', () => {
    expect(parseFrontendProbe({ ready: true, version: '1.45.21' })).toEqual({
      ready: true,
      version: '1.45.21',
    });
    expect(parseFrontendProbe({ ready: 'true', version: '<script>' })).toEqual({
      ready: false,
      version: null,
    });
    expect(parseFrontendProbe(null)).toEqual({ ready: false, version: null });
  });
  it('confirms an open only with active name, one new tab and identical node ids', () => {
    const base = {
      status: 'LOADED',
      name: 'A',
      activeName: 'A',
      openCountBefore: 1,
      openCountAfter: 2,
      nodeIds: ['2', '1'],
    };
    expect(isConfirmedOpen(parseLoadReadback(base), ['1', '2'])).toBe(true);
    expect(isConfirmedOpen(parseLoadReadback({ ...base, activeName: 'B' }), ['1', '2'])).toBe(
      false,
    );
    expect(isConfirmedOpen(parseLoadReadback({ ...base, openCountAfter: 1 }), ['1', '2'])).toBe(
      false,
    );
    expect(isConfirmedOpen(parseLoadReadback({ ...base, nodeIds: ['1'] }), ['1', '2'])).toBe(false);
    expect(isConfirmedOpen(parseLoadReadback({ status: 'NAME_TAKEN' }), [])).toBe(false);
    expect(parseLoadReadback('garbage').status).toBe('FAILED');
  });
  it('detects modal dialogs only through standard ARIA semantics and strict booleans', () => {
    expect(MODAL_PROBE_SCRIPT).toContain('[role="dialog"][aria-modal="true"]');
    expect(MODAL_PROBE_SCRIPT).not.toMatch(/\.p-dialog|innerHTML|remove\(|appendChild/u);
    expect(parseModalProbe(true)).toBe(true);
    expect(parseModalProbe('true')).toBe(false);
    expect(parseModalProbe(null)).toBe(false);
  });
  it('embeds names and graphs only as JSON literals', () => {
    const script = buildLoadScript("x'); alert(1); ('", { nodes: [{ id: 1, type: '</script>' }] });
    expect(script).toContain(JSON.stringify("x'); alert(1); ('"));
    expect(script).toContain('app.loadGraphData(');
    expect(script).not.toContain('eval(');
  });
});

describe('uploadAndVerifyInput', () => {
  const bytes = Buffer.from('png-bytes');
  const hash = '4a7a0ac3b9fd8d0ca1fd17c0df3a5a65bd1b44f6c6a0dd4ab6d8a3a9c07f7c5f';
  it('rejects unsafe subfolders and filenames before any request', async () => {
    const fetcher = vi.fn();
    for (const input of [
      { subfolder: 'hairuibo/../x', filename: 'a.png' },
      { subfolder: 'hairuibo/id/images', filename: '../a.png' },
      { subfolder: 'C:\\x', filename: 'a.png' },
    ])
      await expect(
        uploadAndVerifyInput(
          fetcher,
          ENDPOINT,
          { ...input, bytes, hashSha256: hash },
          new AbortController().signal,
        ),
      ).rejects.toBeInstanceOf(ComfyUploadError);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('stops reading when upload verification returns more bytes than were sent', async () => {
    const subfolder = 'hairuibo/id/images';
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({
      start(stream) { stream.enqueue(new Uint8Array(bytes.length + 1)); },
      cancel,
    }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ name: 'a.png', subfolder }))
      .mockResolvedValueOnce(response);
    await expect(uploadAndVerifyInput(fetcher, ENDPOINT, {
      subfolder, filename: 'a.png', bytes, hashSha256: hash,
    }, new AbortController().signal)).rejects.toMatchObject({ reason: 'VERIFY' });
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('rejects a response for another subfolder', async () => {
    const fetcher = vi.fn(() =>
      Promise.resolve(Response.json({ name: 'a.png', subfolder: 'other' })),
    );
    await expect(
      uploadAndVerifyInput(
        fetcher,
        ENDPOINT,
        { subfolder: 'hairuibo/id/images', filename: 'a.png', bytes, hashSha256: hash },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ reason: 'RESPONSE' });
  });
});

it('accepts only reference asset identities at the video IPC boundary', () => {
  const request = { projectId: 'proj', label: '测试', prompt: 'test', durationSeconds: 5 };
  const reference = { assetId: 'asset', assetVersionId: 'ver', label: '参考' };
  expect(parseGenerateVideo({ ...request, referenceAssets: [reference] }).referenceAssets).toEqual([
    reference,
  ]);
  expect(() =>
    parseGenerateVideo({ ...request, referenceAssets: [{ ...reference, path: 'C:/private' }] }),
  ).toThrow();
  expect(() =>
    parseGenerateVideo({ ...request, referenceAssets: Array(16).fill(reference) }),
  ).toThrow();
});

it('opens the exact API prompt in the mirror and returns its serialized graph and client id', async () => {
  const prompt = { '1': { class_type: 'LoadImage', inputs: { image: 'staged/train.png' } } };
  const nodes = [{ id: 1, type: 'LoadImage' }];
  const serialized = { nodes };
  const loadApiJson = vi.fn();
  const app = {
    loadApiJson,
    canvas: undefined as { setGraph: () => void } | undefined,
    rootGraph: { nodes, serialize: () => serialized },
    api: { clientId: 'mirror-id' },
  };
  const script = buildVideoWorkflowLoadScript('测试工作流', prompt);
  await expect(
    runInNewContext(script, {
      window: { comfyAPI: { app: { app } } },
      setTimeout: (onReady: () => void) => {
        expect(loadApiJson).not.toHaveBeenCalled();
        app.canvas = { setGraph: vi.fn() };
        onReady();
      },
    }),
  ).resolves.toEqual({
    ready: true,
    clientId: 'mirror-id',
    workflow: serialized,
  });
  expect(loadApiJson).toHaveBeenCalledOnce();
  expect(loadApiJson).toHaveBeenCalledWith(prompt, '测试工作流');
  nodes[0]!.type = 'WrongNode';
  await expect(
    runInNewContext(script, { window: { comfyAPI: { app: { app } } } }),
  ).resolves.toEqual({ ready: false, reason: 'node-readback-mismatch' });
});
