import { describe, expect, it } from 'vitest';
import {
  normalizeComfyEndpoint,
  comfyEndpointFromEnvironment,
  isComfyOriginUrl,
  summarizeComfyImport,
  clampComfyRect,
  placeComfyPopup,
  COMFY_IMPORT_MESSAGES,
  COMFY_CONNECTION_MESSAGES,
} from './index';
import type { ComfyImportUnitResult } from './index';

const hasHan = (text: string) => /\p{Script=Han}/u.test(text);

describe('normalizeComfyEndpoint', () => {
  it('accepts loopback and private http and adds a scheme when missing', () => {
    expect(normalizeComfyEndpoint('127.0.0.1:8188')).toEqual({
      origin: 'http://127.0.0.1:8188',
      baseUrl: 'http://127.0.0.1:8188/',
      display: '127.0.0.1:8188',
    });
    expect(normalizeComfyEndpoint(' http://localhost:8188/ ').origin).toBe('http://localhost:8188');
    expect(normalizeComfyEndpoint('http://192.168.1.20:8188').baseUrl).toBe(
      'http://192.168.1.20:8188/',
    );
    expect(normalizeComfyEndpoint('http://[::1]:8188').origin).toBe('http://[::1]:8188');
  });
  it('accepts https remote endpoints with a path prefix', () => {
    expect(normalizeComfyEndpoint('https://example.test/comfy')).toEqual({
      origin: 'https://example.test',
      baseUrl: 'https://example.test/comfy/',
      display: 'example.test/comfy/',
    });
  });
  it.each([
    ['', '请输入 ComfyUI 地址。'],
    ['file:///C:/Windows', '仅支持 http 或 https 开头的 ComfyUI 地址。'],
    ['javascript://x', '仅支持 http 或 https 开头的 ComfyUI 地址。'],
    ['http://user:pass@127.0.0.1:8188', 'ComfyUI 地址中不能包含用户名或密码。'],
    ['https://example.test/?token=abc', 'ComfyUI 地址中不能包含查询参数或片段。'],
    ['https://example.test/#x', 'ComfyUI 地址中不能包含查询参数或片段。'],
    ['http://example.test:8188', '公网 ComfyUI 地址必须使用 https。'],
    ['http://8.8.8.8:8188', '公网 ComfyUI 地址必须使用 https。'],
    ['http://local host', 'ComfyUI 地址格式无效。'],
    ['http://172.32.0.1:8188', '公网 ComfyUI 地址必须使用 https。'],
  ])('rejects %j with a Chinese reason', (raw, message) => {
    expect(() => normalizeComfyEndpoint(raw)).toThrow(message);
    expect(hasHan(message)).toBe(true);
  });
  it('never echoes a credential-bearing input in its error', () => {
    try {
      normalizeComfyEndpoint('https://example.test/?token=sk-secret');
    } catch (error) {
      expect(String((error as Error).message)).not.toContain('sk-secret');
      expect((error as { code: string }).code).toBe('COMFY_ENDPOINT');
    }
  });
});

describe('comfyEndpointFromEnvironment', () => {
  it('returns null unless both documented variables are set', () => {
    expect(comfyEndpointFromEnvironment(undefined, '8188')).toBeNull();
    expect(comfyEndpointFromEnvironment('127.0.0.1', '')).toBeNull();
  });
  it('builds a validated endpoint and rejects bad ports or public http', () => {
    expect(comfyEndpointFromEnvironment('127.0.0.1', '8188')?.baseUrl).toBe(
      'http://127.0.0.1:8188/',
    );
    expect(comfyEndpointFromEnvironment('::1', '8188')?.origin).toBe('http://[::1]:8188');
    expect(() => comfyEndpointFromEnvironment('127.0.0.1', '70000')).toThrow('ComfyUI 端口无效。');
    expect(() => comfyEndpointFromEnvironment('example.test', '8188')).toThrow('https');
  });
});

describe('isComfyOriginUrl', () => {
  const endpoint = normalizeComfyEndpoint('http://127.0.0.1:8188');
  it('allows only the exact origin', () => {
    expect(isComfyOriginUrl(endpoint, 'http://127.0.0.1:8188/api/userdata')).toBe(true);
    expect(isComfyOriginUrl(endpoint, 'http://127.0.0.1:8189/')).toBe(false);
    expect(isComfyOriginUrl(endpoint, 'https://127.0.0.1:8188/')).toBe(false);
    expect(isComfyOriginUrl(endpoint, 'http://localhost:8188/')).toBe(false);
    expect(isComfyOriginUrl(endpoint, 'file:///C:/')).toBe(false);
    expect(isComfyOriginUrl(endpoint, 'not a url')).toBe(false);
  });
});

function unit(order: number, state: ComfyImportUnitResult['state']): ComfyImportUnitResult {
  return {
    order,
    label: `工作流 ${order + 1}`,
    generationSegmentId: null,
    state,
    failureCode: state === 'FAILED' ? 'TARGET_LOAD_FAILED' : null,
    message: state === 'FAILED' ? COMFY_IMPORT_MESSAGES.TARGET_LOAD_FAILED : null,
  };
}

describe('summarizeComfyImport', () => {
  it('reports success only when every unit was confirmed opened, in source order', () => {
    const outcome = summarizeComfyImport('PACKAGE', [unit(1, 'OPENED'), unit(0, 'OPENED')]);
    expect(outcome.status).toBe('SUCCEEDED');
    expect(outcome.units.map((item) => item.order)).toEqual([0, 1]);
    expect(outcome.message).toBe(
      '导入成功 · 已在 ComfyUI 中打开 2 个工作流，请在 ComfyUI 的工作流标签中切换。',
    );
  });
  it('surfaces warnings of opened graphs as the success detail', () => {
    const outcome = summarizeComfyImport('JSON', [
      { ...unit(0, 'OPENED'), warning: 'ComfyUI 缺少 1 种节点：X，工作流已打开，但暂时无法运行。' },
    ]);
    expect(outcome.status).toBe('SUCCEEDED');
    expect(outcome.detail).toBe('ComfyUI 缺少 1 种节点：X，工作流已打开，但暂时无法运行。');
    expect(summarizeComfyImport('JSON', [unit(0, 'OPENED')]).detail).toBeNull();
  });
  it('never reports success for an empty unit list', () => {
    const outcome = summarizeComfyImport('PACKAGE', []);
    expect(outcome.status).toBe('FAILED');
    expect(outcome.failureCode).toBe('TARGET_LOAD_FAILED');
  });
  it('reports explicit partial results', () => {
    const outcome = summarizeComfyImport('PACKAGE', [
      unit(0, 'OPENED'),
      unit(1, 'FAILED'),
      unit(2, 'NOT_ATTEMPTED'),
    ]);
    expect(outcome).toMatchObject({
      status: 'PARTIAL',
      openedCount: 1,
      failedCount: 2,
      message: '部分工作流未成功打开，请查看失败原因。',
      detail: '已打开 1 个，失败 2 个',
    });
  });
  it('fails with the global reason before any load', () => {
    const outcome = summarizeComfyImport('JSON', [], { code: 'API_FORMAT_UNSUPPORTED' });
    expect(outcome.status).toBe('FAILED');
    expect(outcome.message).toBe(COMFY_IMPORT_MESSAGES.API_FORMAT_UNSUPPORTED);
  });
  it('fails with the first unit reason when nothing opened', () => {
    const outcome = summarizeComfyImport('PACKAGE', [unit(0, 'FAILED'), unit(1, 'NOT_ATTEMPTED')]);
    expect(outcome.status).toBe('FAILED');
    expect(outcome.failureCode).toBe('TARGET_LOAD_FAILED');
  });
  it('keeps cancellation distinct from failure and success', () => {
    expect(summarizeComfyImport('JSON', [], { code: 'CANCELLED' }).status).toBe('CANCELLED');
    expect(
      summarizeComfyImport('PACKAGE', [unit(0, 'OPENED'), unit(1, 'NOT_ATTEMPTED')], {
        code: 'CANCELLED',
      }).detail,
    ).toBe('已打开 1 个，未完成 1 个');
  });
  it('uses Chinese for every user-visible message', () => {
    for (const message of [
      ...Object.values(COMFY_IMPORT_MESSAGES),
      ...Object.values(COMFY_CONNECTION_MESSAGES),
    ])
      expect(hasHan(message)).toBe(true);
  });
});

describe('overlay geometry', () => {
  const bounds = { x: 200, y: 40, width: 824, height: 728 };
  it('clamps the ball inside U3 with the safety margin', () => {
    expect(clampComfyRect({ x: 0, y: 0, width: 48, height: 48 }, bounds)).toEqual({
      x: 216,
      y: 56,
      width: 48,
      height: 48,
    });
    expect(clampComfyRect({ x: 5000, y: 5000, width: 48, height: 48 }, bounds)).toEqual({
      x: 960,
      y: 704,
      width: 48,
      height: 48,
    });
  });
  it('shrinks rather than escapes when bounds are tiny', () => {
    const rect = clampComfyRect(
      { x: 0, y: 0, width: 48, height: 48 },
      { x: 0, y: 0, width: 40, height: 40 },
    );
    expect(rect.x + rect.width).toBeLessThanOrEqual(40);
    expect(rect.y + rect.height).toBeLessThanOrEqual(40);
  });
  it('rejects non-finite geometry', () => {
    expect(() => clampComfyRect({ x: NaN, y: 0, width: 1, height: 1 }, bounds)).toThrow(
      '界面尺寸无效。',
    );
  });
  it('opens the menu above and right-aligned from the default lower-right ball', () => {
    const ball = { x: 1024 - 24 - 48, y: 768 - 24 - 48, width: 48, height: 48 };
    const popup = placeComfyPopup(ball, { width: 200, height: 96 }, bounds);
    expect(popup).toMatchObject({ placement: 'ABOVE', align: 'RIGHT' });
    expect(popup.x + popup.width).toBe(ball.x + ball.width);
    expect(popup.y + popup.height).toBe(ball.y - 8);
  });
  it('flips below and left-aligned near the top-left corner and stays inside U3', () => {
    const ball = { x: 216, y: 56, width: 48, height: 48 };
    const popup = placeComfyPopup(ball, { width: 200, height: 96 }, bounds);
    expect(popup).toMatchObject({ placement: 'BELOW', align: 'LEFT', x: 216, y: 112 });
  });
});
