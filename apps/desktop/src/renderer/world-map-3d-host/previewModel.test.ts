import { describe, expect, it } from 'vitest';
import {
  INITIAL_SNAPSHOT,
  buildVersionOptions,
  classifyError,
  describePreview,
  deriveDisplayOrigin,
  versionBlockers,
  type HostSnapshot,
} from './previewModel';

const snap = (over: Partial<HostSnapshot>): HostSnapshot => ({
  ...INITIAL_SNAPSHOT,
  rendererState: 'running',
  ...over,
});

describe('error classification (L8)', () => {
  const table: [string, string, string][] = [
    ['SAMPLING_RECIPE_MISSING', 'RECIPE_MISSING', '此版本没有记录采样配方，无法还原三维形状'],
    ['SAMPLING_RECIPE_NOT_READY', 'RECIPE_MISSING', '此版本没有记录采样配方，无法还原三维形状'],
    [
      'HISTORICAL_SNAPSHOT_MISSING',
      'SNAPSHOT_MISSING',
      '此版本没有记录摆放信息，无法还原其历史位置',
    ],
    ['SOURCE_VERSION_GONE', 'SOURCE_UNAVAILABLE', '此版本的来源文件不可用'],
    ['SOURCE_RECORD_MISMATCH', 'SOURCE_UNAVAILABLE', '此版本的来源文件不可用'],
    ['HAIRUIBO_ASSET_E_0011', 'SOURCE_UNAVAILABLE', '此版本的来源文件不可用'],
    ['HISTORICAL_INTEGRITY_FAILED', 'INTEGRITY', '此版本的记录未通过完整性校验'],
    ['HAIRUIBO_ASSET_E_0004', 'INTEGRITY', '此版本的记录未通过完整性校验'],
    ['HAIRUIBO_ASSET_E_0091', 'BUSY', '读取繁忙，请稍后重试'],
    ['CURRENT_VERSION_CHANGED', 'CHANGED', '地形或版本已发生变化，请刷新后重试'],
    ['PNG_INTERLACED', 'UNSUPPORTED', '此地形来源暂不支持三维预览'],
    ['RECIPE_UNSUPPORTED_OR_MISMATCH', 'UNSUPPORTED', '此地形来源暂不支持三维预览'],
    ['PNG_BUDGET', 'UNSUPPORTED', '此地形来源暂不支持三维预览'],
    ['PLACEMENT_INVALID', 'PLACEMENT_INVALID', '地形摆放记录无效，无法显示'],
    ['TERRAIN_RENDER_FAILED', 'RENDER_FAILED', '地形渲染失败'],
    ['SOMETHING_NEW', 'GENERIC', '地形不可渲染'],
  ];
  for (const [code, cls, text] of table) {
    it(`${code}`, () => {
      expect(classifyError(code)).toBe(cls);
      const banner = describePreview(
        snap({ status: 'failed', errorCode: code, hasTerrain: false }),
      ).banner;
      expect(banner?.text).toBe(text);
    });
  }
  for (const code of [
    'HAIRUIBO_ASSET_E_0090',
    'ASSET_VERSION_BYTES_SESSION_EXPIRED',
    'PROJECT_SESSION_MISMATCH',
  ])
    it(`${code} is a session problem`, () => expect(classifyError(code)).toBe('SESSION'));

  it('shows an unknown code only when it is a safe identifier', () => {
    const safe = describePreview(snap({ status: 'failed', errorCode: 'ODD_CODE_1' })).banner;
    expect(safe?.details).toEqual(['代码：ODD_CODE_1']);
    const unsafe = describePreview(
      snap({ status: 'failed', errorCode: 'C:\\x\\secret.db failed' }),
    ).banner;
    expect(unsafe?.details).toEqual([]);
  });
});

describe('describePreview states', () => {
  it('loading, ready, stale, gate, no terrain', () => {
    expect(describePreview(snap({ status: 'loading' })).overlay).toEqual({
      id: 'loading',
      text: '正在读取地形…',
    });
    const ready = describePreview(snap({ status: 'ready', hasTerrain: true }));
    expect(ready).toMatchObject({ banner: null, overlay: null, staleTag: null, canFocus: true });
    const stale = describePreview(
      snap({
        status: 'failed',
        errorCode: 'SAMPLING_RECIPE_MISSING',
        hasTerrain: true,
        stale: true,
      }),
    );
    expect(stale.staleTag).toBe('已过期 · 显示的是上一次成功的结果');
    expect(describePreview(snap({ status: 'gate', gate: 'SESSION_INVALID' })).banner).toMatchObject(
      { id: 'SESSION_INVALID', text: '项目会话已失效，请重新打开项目', actions: ['retry'] },
    );
    expect(describePreview(snap({ status: 'gate', gate: 'NO_PROJECT' })).banner?.text).toBe(
      '未打开项目',
    );
    expect(describePreview(snap({ status: 'no-terrain' })).banner?.text).toBe('此地图尚未绑定地形');
  });

  it('renderer problems win over everything and offer recreate', () => {
    const webgl = describePreview(
      snap({ rendererFailure: 'WEBGL_UNAVAILABLE', rendererState: 'error', status: 'loading' }),
    );
    expect(webgl.banner).toMatchObject({ text: '当前环境无法使用三维显示', actions: ['recreate'] });
    expect(webgl).toMatchObject({ canFocus: false, canReset: false, selectorDisabled: true });
    const failed = describePreview(snap({ rendererFailure: 'RENDERER_FAILED' }));
    expect(failed.banner?.actions).toEqual(['recreate']);
  });

  it('context loss is an overlay, not a failure, and keeps the selection', () => {
    const view = describePreview(
      snap({ rendererState: 'context-lost', status: 'ready', hasTerrain: true }),
    );
    expect(view.overlay).toEqual({ id: 'context-lost', text: '图形上下文丢失，正在恢复…' });
    expect(view.banner).toBeNull();
    expect(view.canFocus).toBe(false);
  });
});

describe('display origin', () => {
  it('maps the live placement origin x/y/elevation to east/north/elevation', () => {
    expect(
      deriveDisplayOrigin({
        contractVersion: '1.0.0',
        origin: { x: 7, y: 8, elevation: 9 },
        rotationDegrees: 30,
        scale: 3,
      }),
    ).toEqual({ east: 7, north: 8, elevation: 9 });
  });
  it('is the map-frame zero without a placement', () => {
    expect(deriveDisplayOrigin(null)).toEqual({ east: 0, north: 0, elevation: 0 });
    expect(deriveDisplayOrigin(undefined)).toEqual({ east: 0, north: 0, elevation: 0 });
  });
});

describe('versions', () => {
  const v = (id: string, n: number, historical?: object) =>
    ({ terrainVersionId: id, versionNumber: n, historical }) as never;
  it('lists older versions only and states every blocker', () => {
    const options = buildVersionOptions({
      currentVersion: v('c', 3),
      versions: [
        v('a', 1, { placementSnapshot: 'MISSING', samplingRecipe: 'MISSING' }),
        v('b', 2, { placementSnapshot: 'RECORDED', samplingRecipe: 'RECORDED' }),
        v('c', 3, { placementSnapshot: 'RECORDED', samplingRecipe: 'RECORDED' }),
      ],
    });
    expect(options.map((o) => [o.id, o.badge])).toEqual([
      ['a', '缺少采样配方、缺少历史摆放'],
      ['b', '可重建'],
    ]);
    expect(
      versionBlockers(
        v('x', 1, { placementSnapshot: 'RECORDED', samplingRecipe: 'NOT_APPLICABLE' }),
      ),
    ).toEqual(['没有高度图来源']);
    expect(buildVersionOptions(null)).toEqual([]);
  });
});

describe('CR-06c-B1 states of the reserved status strip', () => {
  it('loading speaks through the strip; only a canvas without a picture also gets the overlay', () => {
    const withPicture = describePreview(snap({ status: 'loading', hasTerrain: true }));
    expect(withPicture.banner).toMatchObject({
      id: 'LOADING',
      tone: 'info',
      text: '正在读取地形…',
    });
    expect(withPicture.overlay).toBeNull();
    const without = describePreview(snap({ status: 'loading', hasTerrain: false }));
    expect(without.banner?.id).toBe('LOADING');
    expect(without.overlay).toEqual({ id: 'loading', text: '正在读取地形…' });
  });

  it('every session gate is an error with a retry and a centered "preview unavailable"', () => {
    for (const [gate, id, text] of [
      ['NO_PROJECT', 'NO_PROJECT', '未打开项目'],
      ['SESSION_INVALID', 'SESSION_INVALID', '项目会话已失效，请重新打开项目'],
      ['UNVERIFIABLE', 'SESSION_UNVERIFIABLE', '无法确认项目会话'],
    ] as const) {
      const v = describePreview(snap({ status: 'gate', gate }));
      expect(v.banner).toMatchObject({ id, tone: 'error', text, actions: ['retry'] });
      expect(v.overlay).toEqual({ id: 'unavailable', text: '三维预览不可用' });
      expect(v.staleTag).toBeNull();
    }
  });

  it('unsupported sources are information, not errors, and do not trap the version selector', () => {
    const v = describePreview(
      snap({ status: 'failed', errorCode: 'MODEL_SOURCE_UNSUPPORTED', hasTerrain: false }),
    );
    expect(v.banner).toMatchObject({ id: 'UNSUPPORTED', tone: 'info' });
    expect(v.selectorDisabled).toBe(false);
  });

  it('an empty map shows the strip text and a centered empty state', () => {
    const v = describePreview(snap({ status: 'no-terrain' }));
    expect(v.banner).toMatchObject({ id: 'NO_TERRAIN', tone: 'info', text: '此地图尚未绑定地形' });
    expect(v.overlay).toEqual({ id: 'empty', text: '此地图尚未绑定地形' });
    expect(v.selectorDisabled).toBe(true);
  });

  it('context lost: overlay only; after the timeout the recreate action appears (budget permitting)', () => {
    const lost = describePreview(
      snap({ rendererState: 'context-lost', status: 'ready', hasTerrain: true }),
    );
    expect(lost.banner).toBeNull();
    expect(lost.overlay?.id).toBe('context-lost');
    const timedOut = describePreview(
      snap({
        rendererState: 'context-lost',
        status: 'ready',
        hasTerrain: true,
        contextTimedOut: true,
      }),
    );
    expect(timedOut.banner).toMatchObject({
      id: 'CONTEXT_NOT_RESTORED',
      text: '图形上下文未能恢复',
      tone: 'error',
      actions: ['recreate'],
    });
    expect(timedOut.overlay?.id).toBe('context-lost');
    const exhausted = describePreview(
      snap({
        rendererState: 'context-lost',
        status: 'ready',
        hasTerrain: true,
        contextTimedOut: true,
        recreationsLeft: 0,
      }),
    );
    expect(exhausted.banner).toMatchObject({ id: 'RECREATE_EXHAUSTED', actions: [] });
  });

  it('a stale picture is a separate chip next to the failure text', () => {
    const v = describePreview(
      snap({
        status: 'failed',
        errorCode: 'SAMPLING_RECIPE_MISSING',
        hasTerrain: true,
        stale: true,
        requestedBlockers: ['缺少采样配方', '缺少历史摆放'],
      }),
    );
    expect(v.staleTag).toBe('已过期 · 显示的是上一次成功的结果');
    expect(v.banner?.text).toBe('此版本没有记录采样配方，无法还原三维形状');
    expect(v.banner?.details).toEqual(['缺少采样配方', '缺少历史摆放']);
  });

  it('the unreadable session during a load is a warning with retry', () => {
    const v = describePreview(snap({ status: 'failed', errorCode: 'SESSION_UNREADABLE' }));
    expect(v.banner).toMatchObject({ id: 'UNVERIFIED', tone: 'warning', actions: ['retry'] });
  });
});
