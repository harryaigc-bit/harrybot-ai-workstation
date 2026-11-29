// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TerrainBindingController } from '../world-map-3d/terrain-binding';
import { TerrainPlacementDisplayAdapter } from '../world-map-3d/terrain-placement-display-adapter';
import { PreviewHost, RENDERER_POLL_MS, SESSION_POLL_MS } from './previewHost';
import { describePreview, type HostSnapshot } from './previewModel';
import {
  LIVE_PLACEMENT,
  OLD_PLACEMENT,
  createFakeApi,
  createFakeEnvironment,
  flush,
  installLayout,
  type FakeApi,
  type FakeVersionSpec,
} from './testing/hostTestKit';

const hosts: PreviewHost[] = [];
let restoreLayout: () => void;

beforeEach(() => {
  document.body.replaceChildren();
  restoreLayout = installLayout();
});
afterEach(() => {
  hosts.splice(0).forEach((host) => host.dispose());
  restoreLayout();
  vi.restoreAllMocks();
});

interface Setup {
  host: PreviewHost;
  fake: FakeApi;
  env: ReturnType<typeof createFakeEnvironment>;
  element: HTMLElement;
  snapshot: () => HostSnapshot;
  /** Test clock: static unless a test advances it (a session verified now stays fresh). */
  clock: { t: number };
  sessionChanges: string[];
}

function setup(
  options: {
    sessionPollMs?: number;
    rendererPollMs?: number;
    connected?: boolean;
    contextRestoreTimeoutMs?: number;
  } = {},
): Setup {
  const clock = { t: 1_000_000 };
  const sessionChanges: string[] = [];
  const env = createFakeEnvironment();
  const fake = createFakeApi();
  const element = document.createElement('div');
  if (options.connected !== false) document.body.append(element);
  const host = new PreviewHost({
    api: fake.api,
    element,
    createRenderer: env.createRenderer,
    sessionPollMs: options.sessionPollMs ?? 1_000_000,
    rendererPollMs: options.rendererPollMs ?? 10,
    now: () => clock.t,
    ...(options.contextRestoreTimeoutMs === undefined
      ? {}
      : { contextRestoreTimeoutMs: options.contextRestoreTimeoutMs }),
    onSessionChange: (reason) => sessionChanges.push(reason),
  });
  hosts.push(host);
  return { host, fake, env, element, snapshot: host.getSnapshot, clock, sessionChanges };
}

async function ready(s: Setup, projectId = 'p1', worldMapId = 'm1'): Promise<void> {
  s.host.setIdentity(projectId, worldMapId);
  await vi.waitFor(() => expect(s.snapshot().status).toBe('ready'), { timeout: 4000 });
}
const waitFor = (fn: () => void): Promise<void> => vi.waitFor(fn, { timeout: 4000 });
const translationOf = (
  call: { placement?: Parameters<typeof Object>[0] } | undefined,
): number[] => {
  const placement = call?.placement as ConstructorParameters<
    typeof TerrainPlacementDisplayAdapter
  >[0];
  return [...new TerrainPlacementDisplayAdapter(placement).transform.translation];
};

describe('defaults', () => {
  it('uses the approved polling intervals', () => {
    expect(SESSION_POLL_MS).toBe(5000);
    expect(RENDERER_POLL_MS).toBe(250);
    const spy = vi.spyOn(globalThis, 'setInterval');
    const env = createFakeEnvironment();
    const element = document.createElement('div');
    document.body.append(element);
    const host = new PreviewHost({
      api: createFakeApi().api,
      element,
      createRenderer: env.createRenderer,
    });
    hosts.push(host);
    expect(spy.mock.calls.map((c) => c[1])).toEqual(expect.arrayContaining([5000, 250]));
  });
});

describe('ownership and loading', () => {
  it('owns one host element, one renderer and one canvas, and shows the live terrain', async () => {
    const s = setup();
    await ready(s);
    expect(s.env.renderers).toHaveLength(1);
    expect(s.env.liveCanvases()).toBe(1);
    expect(s.element.querySelectorAll('canvas')).toHaveLength(1);
    const snap = s.snapshot();
    expect(snap).toMatchObject({
      hasTerrain: true,
      displayedLabel: '当前版本（实时）',
      stale: false,
      selectedVersionId: null,
      rendererInstance: 1,
    });
    // Current version is previewed through the live entry; only older versions are listed.
    expect(snap.versions.map((v) => v.id)).toEqual(['v0', 'v1']);
    expect(s.env.renderers[0]?.getTerrainStatus().state).toBe('ready');
    // The sealed controller is used, nothing else: the four approved reads only.
    expect(Object.keys(s.fake.calls).sort()).toEqual([
      'getCurrentProjectContext',
      'getWorldMapTerrain',
      'loadWorldMapRendererView',
      'readAssetVersionBytes',
    ]);
  });

  it('frames the terrain once when it first appears', async () => {
    const s = setup();
    const renderer0 = () => s.env.renderers[0]!;
    await vi.waitFor(() => expect(renderer0()).toBeDefined());
    const before = renderer0().getCameraState();
    await ready(s);
    const framed = renderer0().getCameraState();
    expect(framed.position).not.toEqual(before.position);
    // Switching versions of the same terrain keeps the user's camera when the bounds are alike.
    const spy = vi.spyOn(renderer0(), 'focusTerrain');
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().displayedLabel).toBe('历史 v2'.replace('历史 ', '')));
    expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('shows an explicit state for a map without terrain and makes no byte reads', async () => {
    const s = setup();
    s.host.setIdentity('p1', 'm3');
    await waitFor(() => expect(s.snapshot().status).toBe('no-terrain'));
    expect(s.fake.calls.readAssetVersionBytes).toBe(0);
    expect(describePreview(s.snapshot()).banner?.id).toBe('NO_TERRAIN');
    expect(describePreview(s.snapshot()).selectorDisabled).toBe(true);
    expect(() => s.host.focus()).not.toThrow();
  });

  it('does not adopt a different project reported by the API', async () => {
    const s = setup();
    s.fake.setContext({ projectId: 'other', sessionId: 'x' });
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot().gate).toBe('SESSION_INVALID');
    expect(s.fake.calls.loadWorldMapRendererView).toBe(0);
    expect(s.fake.calls.readAssetVersionBytes).toBe(0);
  });

  it('reports no open project', async () => {
    const s = setup();
    s.fake.setContext(null);
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.snapshot().gate).toBe('NO_PROJECT'));
    expect(describePreview(s.snapshot()).banner?.text).toBe('未打开项目');
  });
});

describe('display-origin contract (L-origin)', () => {
  it('uses the live placement origin as a MAP-frame display origin and never accumulates', async () => {
    const s = setup();
    await ready(s);
    const live = s.env.terrainCalls[0];
    // The origin is a map-frame (east, north, elevation) point taken from the live Placement
    // origin (x -> east, y -> north), not a terrain-local grid position.
    expect(live?.placement).toMatchObject({
      placement: LIVE_PLACEMENT,
      displayOrigin: { east: 100, north: 200, elevation: 50 },
    });
    expect(translationOf(live)).toEqual([0, 0, 0]);

    s.host.selectVersion('v1');
    await waitFor(() => expect(s.env.terrainCalls).toHaveLength(2));
    const old = s.env.terrainCalls[1];
    expect(old?.placement?.placement).toEqual(OLD_PLACEMENT);
    expect(old?.placement?.displayOrigin).toEqual(live?.placement?.displayOrigin);
    // (105-100, 52-50, 200-195): east, elevation, -north in display space.
    expect(translationOf(old)).toEqual([5, 2, 5]);

    s.host.selectVersion(null);
    await waitFor(() => expect(s.env.terrainCalls).toHaveLength(3));
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.env.terrainCalls).toHaveLength(4));
    expect(translationOf(s.env.terrainCalls[2])).toEqual([0, 0, 0]);
    expect(translationOf(s.env.terrainCalls[3])).toEqual([5, 2, 5]);
    expect(s.env.terrainCalls[3]?.placement?.placement).toEqual(OLD_PLACEMENT);
    // The host never rewrites Placement values (rotation and scale stay the recorded ones).
    expect(s.env.terrainCalls.map((c) => c.placement?.placement.scale)).toEqual([1, 2, 1, 2]);
    expect(s.env.liveCanvases()).toBe(1);
    expect(s.snapshot().rendererInstance).toBe(1);
  });

  it('falls back to the deterministic map-frame zero without a valid live placement', async () => {
    const s = setup();
    s.fake.maps[1] = { ...s.fake.maps[1]!, livePlacement: null };
    s.host.setIdentity('p1', 'm2');
    // CURRENT_LIVE needs a live placement, so the sealed controller refuses it honestly.
    await waitFor(() => expect(s.snapshot().errorCode).toBe('PLACEMENT_INVALID'));
    expect(s.env.terrainCalls).toHaveLength(0);
    expect(describePreview(s.snapshot()).banner?.id).toBe('PLACEMENT_INVALID');
  });

  it('re-derives the origin only on a full reload', async () => {
    const s = setup();
    await ready(s);
    s.fake.maps[0] = {
      ...s.fake.maps[0]!,
      livePlacement: { ...LIVE_PLACEMENT, origin: { x: 300, y: 400, elevation: 9 } },
    };
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.env.terrainCalls).toHaveLength(2));
    // Version switch reuses the cached origin: no drift mid-identity.
    expect(s.env.terrainCalls[1]?.placement?.displayOrigin).toEqual({
      east: 100,
      north: 200,
      elevation: 50,
    });
    s.host.refresh();
    await waitFor(() => expect(s.env.terrainCalls).toHaveLength(3));
    expect(s.env.terrainCalls[2]?.placement?.displayOrigin).toEqual({
      east: 300,
      north: 400,
      elevation: 9,
    });
  });
});

describe('current and historical selection', () => {
  it('reads the exact historical records and never the current ones', async () => {
    const s = setup();
    await ready(s);
    s.fake.terrainRequests.length = 0;
    s.fake.byteRequests.length = 0;
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().displayedLabel).toBe('v2'));
    expect(s.fake.terrainRequests).toEqual([
      { projectId: 'p1', terrainId: 't1', viewMode: 'HISTORICAL_VERSION', terrainVersionId: 'v1' },
    ]);
    expect(s.fake.byteRequests).toEqual([{ assetVersionId: 'av-v1' }]);
    // Previewing is read-only: the current-version pointer served by Main is unchanged.
    expect(s.fake.maps[0]?.currentVersionId).toBe('v2');
  });

  it('shows legacy versions with explicit blockers and never substitutes current data', async () => {
    const s = setup();
    await ready(s);
    const callsBefore = s.env.terrainCalls.length;
    s.fake.byteRequests.length = 0;
    s.host.selectVersion('v0');
    await waitFor(() => expect(s.snapshot().status).toBe('failed'));
    const snap = s.snapshot();
    expect(snap.errorCode).toBe('HISTORICAL_SNAPSHOT_MISSING');
    expect(snap.requestedBlockers).toEqual(['缺少采样配方', '缺少历史摆放']);
    expect(snap.versions.find((v) => v.id === 'v0')?.badge).toBe('缺少采样配方、缺少历史摆放');
    // No fallback: nothing was drawn for v0, its bytes were never fetched, and the previous
    // picture is kept but labelled stale.
    expect(s.env.terrainCalls).toHaveLength(callsBefore);
    expect(s.fake.byteRequests).toEqual([]);
    expect(snap.stale).toBe(true);
    const view = describePreview(snap);
    expect(view.banner?.text).toBe('此版本没有记录摆放信息，无法还原其历史位置');
    expect(view.banner?.details).toEqual(['缺少采样配方', '缺少历史摆放']);
    expect(view.staleTag).toBe('已过期 · 显示的是上一次成功的结果');
  });

  it('accepts a recorded identity placement but refuses a missing snapshot', async () => {
    const s = setup();
    s.fake.maps[0] = {
      ...s.fake.maps[0]!,
      versions: [
        { id: 'v0', number: 1, placement: 'MISSING' },
        {
          id: 'v1',
          number: 2,
          identity: true,
          placementValue: { ...LIVE_PLACEMENT, origin: { x: 0, y: 0, elevation: 0 } },
        },
        { id: 'v2', number: 3, placementValue: LIVE_PLACEMENT },
      ],
    };
    await ready(s);
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().displayedLabel).toBe('v2'));
    s.host.selectVersion('v0');
    await waitFor(() => expect(s.snapshot().errorCode).toBe('HISTORICAL_SNAPSHOT_MISSING'));
    expect(describePreview(s.snapshot()).banner?.id).toBe('SNAPSHOT_MISSING');
  });

  it('ignores unknown version ids and does not reload for a repeated selection', async () => {
    const s = setup();
    await ready(s);
    const reads = s.fake.calls.getWorldMapTerrain;
    s.host.selectVersion('nope');
    s.host.selectVersion(null);
    await flush();
    expect(s.fake.calls.getWorldMapTerrain).toBe(reads);
    expect(s.snapshot().selectedVersionId).toBeNull();
  });

  it('keeps only the latest of rapid consecutive selections', async () => {
    const s = setup();
    await ready(s);
    s.host.selectVersion('v1');
    s.host.selectVersion('v0');
    s.host.selectVersion(null);
    s.host.selectVersion('v1');
    s.host.selectVersion(null);
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    await flush();
    expect(s.snapshot().displayedLabel).toBe('当前版本（实时）');
    expect(s.snapshot().selectedVersionId).toBeNull();
    // Initial live + the single surviving live selection; no resource growth.
    expect(s.env.terrainCalls.length).toBeLessThanOrEqual(3);
    expect(s.env.renderers).toHaveLength(1);
    expect(s.env.liveCanvases()).toBe(1);
  });

  it('resets the version choice to CURRENT_LIVE when the map changes', async () => {
    const s = setup();
    await ready(s);
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().selectedVersionId).toBe('v1'));
    s.host.setIdentity('p1', 'm2');
    expect(s.snapshot().selectedVersionId).toBeNull();
    expect(s.snapshot().hasTerrain).toBe(false);
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().displayedLabel).toBe('当前版本（实时）');
  });
});

describe('blockers map to the approved states (L8)', () => {
  const cases: { name: string; spec: Partial<FakeVersionSpec>; code: string; banner: string }[] = [
    {
      name: 'missing recipe',
      spec: { recipe: 'MISSING' },
      code: 'SAMPLING_RECIPE_MISSING',
      banner: 'RECIPE_MISSING',
    },
    {
      name: 'missing snapshot',
      spec: { placement: 'MISSING' },
      code: 'HISTORICAL_SNAPSHOT_MISSING',
      banner: 'SNAPSHOT_MISSING',
    },
    {
      name: 'source gone',
      spec: { sourceAvailability: 'SOURCE_VERSION_GONE' },
      code: 'SOURCE_VERSION_GONE',
      banner: 'SOURCE_UNAVAILABLE',
    },
    {
      name: 'record mismatch',
      spec: { sourceAvailability: 'SOURCE_RECORD_MISMATCH' },
      code: 'SOURCE_RECORD_MISMATCH',
      banner: 'SOURCE_UNAVAILABLE',
    },
    {
      name: 'recipe integrity',
      spec: { recipe: 'INTEGRITY_FAILED' },
      code: 'HISTORICAL_INTEGRITY_FAILED',
      banner: 'INTEGRITY',
    },
    {
      name: 'placement integrity',
      spec: { placement: 'INTEGRITY_FAILED' },
      code: 'HISTORICAL_INTEGRITY_FAILED',
      banner: 'INTEGRITY',
    },
  ];
  for (const c of cases) {
    it(`${c.name}`, async () => {
      const s = setup();
      s.fake.maps[0] = {
        ...s.fake.maps[0]!,
        versions: [
          { id: 'v1', number: 1, ...c.spec },
          { id: 'v2', number: 2, placementValue: LIVE_PLACEMENT },
        ],
      };
      await ready(s);
      s.host.selectVersion('v1');
      await waitFor(() => expect(s.snapshot().status).toBe('failed'));
      expect(s.snapshot().errorCode).toBe(c.code);
      expect(describePreview(s.snapshot()).banner?.id).toBe(c.banner);
      expect(s.env.terrainCalls).toHaveLength(1);
    });
  }

  it('busy after the sealed retries offers a retry and recovers', async () => {
    const s = setup();
    await ready(s);
    const busy = { code: 'HAIRUIBO_ASSET_E_0091', message: '繁忙' };
    for (let i = 0; i < 3; i++) s.fake.failNext('readAssetVersionBytes', busy);
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('failed'));
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({
      id: 'BUSY',
      text: '读取繁忙，请稍后重试',
      actions: ['retry'],
    });
    expect(s.fake.byteRequests.filter((r) => r.assetVersionId === 'av-v1')).toHaveLength(3);
    s.host.retry();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().displayedLabel).toBe('v2');
  });

  it('an expired byte session becomes the session gate, not a blocker', async () => {
    const s = setup();
    await ready(s);
    s.fake.failNext('readAssetVersionBytes', { code: 'HAIRUIBO_ASSET_E_0090', message: '失效' });
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot().hasTerrain).toBe(false);
    expect(describePreview(s.snapshot()).banner?.text).toBe('项目会话已失效，请重新打开项目');
  });

  it('never surfaces raw exception text or internals', async () => {
    const s = setup();
    s.fake.failNext('loadWorldMapRendererView', new Error('SQLITE_CORRUPT at C:\\secret\\p.db'));
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.snapshot().status).toBe('failed'));
    const banner = describePreview(s.snapshot()).banner;
    const text = JSON.stringify(banner);
    expect(text).not.toMatch(/SQLITE|secret|\.db|Error/);
    expect(banner?.text).toBe('地形不可渲染');
  });

  it('re-reads once when the live version moves during loading', async () => {
    const s = setup();
    s.host.setIdentity('p1', 'm1');
    const hold = s.fake.hold('readAssetVersionBytes');
    await waitFor(() => expect(s.fake.calls.readAssetVersionBytes).toBe(1));
    s.fake.maps[0] = { ...s.fake.maps[0]!, currentVersionId: 'v1' };
    hold.resolve();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.fake.byteRequests.map((r) => r.assetVersionId)).toEqual(['av-v2', 'av-v1']);
  });
});

describe('asynchronous safety (L2, L3)', () => {
  it('map switching during an in-flight request displays only the latest map', async () => {
    const s = setup();
    const hold = s.fake.hold('loadWorldMapRendererView');
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.fake.calls.loadWorldMapRendererView).toBe(1));
    s.host.setIdentity('p1', 'm2');
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    hold.resolve();
    await flush(50);
    await new Promise((r) => setTimeout(r, 50));
    expect(s.env.terrainCalls).toHaveLength(1);
    expect(s.env.terrainCalls[0]?.placement?.displayOrigin).toEqual({
      east: 10,
      north: 20,
      elevation: 0,
    });
    expect(s.snapshot().versions.map((v) => v.id)).toEqual([]);
  });

  it('unmount during an in-flight selection mutates nothing and rejects nothing', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const s = setup();
      s.host.setIdentity('p1', 'm1');
      const hold = s.fake.hold('readAssetVersionBytes');
      await waitFor(() => expect(s.fake.calls.readAssetVersionBytes).toBe(1));
      s.host.dispose();
      hold.resolve();
      await new Promise((r) => setTimeout(r, 80));
      expect(s.env.terrainCalls).toHaveLength(0);
      expect(s.env.liveCanvases()).toBe(0);
      expect(s.env.renderers[0]?.getState()).toBe('destroyed');
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a held-then-failing request after unmount is consumed silently', async () => {
    const s = setup();
    s.host.setIdentity('p1', 'm1');
    const hold = s.fake.hold('getWorldMapTerrain');
    await waitFor(() => expect(s.fake.calls.getWorldMapTerrain).toBe(1));
    s.host.dispose();
    hold.reject(new Error('late failure'));
    await new Promise((r) => setTimeout(r, 50));
    expect(s.env.terrainCalls).toHaveLength(0);
  });

  it('is idempotent after dispose', () => {
    const s = setup();
    s.host.dispose();
    expect(() => {
      s.host.dispose();
      s.host.setIdentity('p1', 'm1');
      s.host.selectVersion('v1');
      s.host.refresh();
      s.host.retry();
      s.host.focus();
      s.host.resetCamera();
      s.host.recreate();
    }).not.toThrow();
    expect(s.env.renderers).toHaveLength(1);
  });
});

describe('project session guard (L4)', () => {
  it('clears the display and shows the gate when the project closes, then resumes the same project', async () => {
    const s = setup({ sessionPollMs: 15 });
    await ready(s);
    expect(s.snapshot().hasTerrain).toBe(true);
    s.fake.setContext(null);
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot().gate).toBe('NO_PROJECT');
    expect(s.snapshot().hasTerrain).toBe(false);
    expect(s.env.renderers[0]?.getTerrainStatus().state).toBe('idle');
    // A different project is never adopted.
    const reads = s.fake.calls.readAssetVersionBytes;
    s.fake.setContext({ projectId: 'p2', sessionId: 'x' });
    await new Promise((r) => setTimeout(r, 80));
    expect(s.snapshot().status).toBe('gate');
    expect(s.fake.calls.readAssetVersionBytes).toBe(reads);
    // The same project returning with a new session resumes automatically.
    s.fake.setContext({ projectId: 'p1', sessionId: 's2' });
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
  });

  it('treats a new session id of the same project as expired', async () => {
    const s = setup({ sessionPollMs: 15 });
    await ready(s);
    const seen: string[] = [];
    s.host.subscribe(() => seen.push(s.snapshot().status));
    s.fake.setContext({ projectId: 'p1', sessionId: 's-new' });
    await waitFor(() => expect(seen).toContain('gate'));
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().gate).toBeNull();
  });

  it('checks on window focus and when the document becomes visible', async () => {
    const s = setup();
    await ready(s);
    s.fake.setContext(null);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().gate).toBe('NO_PROJECT'));
    s.fake.setContext({ projectId: 'p1', sessionId: 's9' });
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
  });

  it('never overlaps session checks', async () => {
    const s = setup();
    await ready(s);
    const before = s.fake.calls.getCurrentProjectContext;
    const hold = s.fake.hold('getCurrentProjectContext');
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('focus'));
    await flush();
    expect(s.fake.calls.getCurrentProjectContext).toBe(before + 1);
    hold.resolve();
    await flush();
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(s.fake.calls.getCurrentProjectContext).toBe(before + 2);
  });

  it('keeps the display when the session check itself cannot be answered', async () => {
    const s = setup();
    await ready(s);
    s.fake.failNext('getCurrentProjectContext', new Error('temporarily unreadable'));
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(s.snapshot().status).toBe('ready');
  });

  it('stops all timers and listeners on dispose', async () => {
    const s = setup({ sessionPollMs: 10, rendererPollMs: 10 });
    await ready(s);
    s.host.dispose();
    const calls = s.fake.calls.getCurrentProjectContext;
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 80));
    expect(s.fake.calls.getCurrentProjectContext).toBe(calls);
  });

  it('retry never reuses the obsolete session identity', async () => {
    const s = setup();
    await ready(s);
    s.fake.setContext({ projectId: 'p1', sessionId: 's-2' });
    s.host.retry();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    // The new session id is the one now recorded: a check against it does not gate.
    window.dispatchEvent(new Event('focus'));
    await flush(30);
    expect(s.snapshot().status).toBe('ready');
  });
});

describe('refreshToken', () => {
  it('records a baseline, then re-reads without recreating the renderer', async () => {
    const s = setup();
    await ready(s);
    s.host.setRefreshToken(1);
    await flush();
    const reads = s.fake.calls.loadWorldMapRendererView;
    s.host.setRefreshToken(1);
    await flush();
    expect(s.fake.calls.loadWorldMapRendererView).toBe(reads);
    const hold = s.fake.hold('loadWorldMapRendererView');
    s.host.setRefreshToken(2);
    await waitFor(() => expect(s.snapshot().status).toBe('loading'));
    // The old picture stays (under the loading overlay) while the fresh read is pending.
    expect(s.snapshot()).toMatchObject({ hasTerrain: true, stale: false });
    expect(describePreview(s.snapshot()).banner?.id).toBe('LOADING');
    expect(describePreview(s.snapshot()).overlay).toBeNull();
    hold.resolve();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().rendererInstance).toBe(1);
    expect(s.env.renderers).toHaveLength(1);
    expect(s.env.liveCanvases()).toBe(1);
  });
});

describe('WebGL lifecycle (L5, L6, L7)', () => {
  it('context loss shows the overlay without refetching, and restoration clears it', async () => {
    const s = setup();
    await ready(s);
    const snapshotCalls = { ...s.fake.calls };
    const terrainCalls = s.env.terrainCalls.length;
    s.env.loseContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('context-lost'));
    expect(describePreview(s.snapshot()).overlay).toEqual({
      id: 'context-lost',
      text: '图形上下文丢失，正在恢复…',
    });
    expect(s.snapshot().hasTerrain).toBe(true);
    s.env.restoreContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('running'));
    expect(describePreview(s.snapshot()).overlay).toBeNull();
    expect(s.fake.calls).toEqual(snapshotCalls);
    expect(s.env.terrainCalls).toHaveLength(terrainCalls);
    expect(s.env.renderers).toHaveLength(1);
    expect(s.env.renderers[0]?.getTerrainStatus().state).toBe('ready');
    expect(s.snapshot().selectedVersionId).toBeNull();
  });

  it('an unrecoverable renderer error offers an explicit recreate that selects once', async () => {
    const s = setup();
    await ready(s);
    s.env.failNextRender();
    s.env.step();
    await waitFor(() => expect(s.snapshot().rendererFailure).toBe('RENDERER_FAILED'));
    expect(s.snapshot().hasTerrain).toBe(false);
    expect(s.env.liveCanvases()).toBe(0);
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({ id: 'RENDERER_FAILED', actions: ['recreate'] });
    // No automatic recreation loop: wait several poll periods.
    await new Promise((r) => setTimeout(r, 80));
    expect(s.env.renderers).toHaveLength(1);

    const reads = s.fake.calls.readAssetVersionBytes;
    s.host.recreate();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.env.renderers).toHaveLength(2);
    expect(s.env.liveCanvases()).toBe(1);
    expect(s.snapshot()).toMatchObject({ rendererInstance: 2, rendererFailure: null });
    expect(s.fake.calls.readAssetVersionBytes).toBe(reads + 1);
    expect(s.env.terrainCalls.filter((c) => c.instance === 1)).toHaveLength(1);
  });

  it('recreate disposes the controller before destroying the renderer', async () => {
    const dispose = vi.spyOn(TerrainBindingController.prototype, 'dispose');
    const s = setup();
    await ready(s);
    const destroy = vi.spyOn(s.env.renderers[0]!, 'destroy');
    s.host.recreate();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(dispose).toHaveBeenCalled();
    expect(Math.min(...dispose.mock.invocationCallOrder)).toBeLessThan(
      destroy.mock.invocationCallOrder[0]!,
    );
  });

  it('dispose disposes the controller before destroying the renderer and frees graphics', async () => {
    const dispose = vi.spyOn(TerrainBindingController.prototype, 'dispose');
    const s = setup();
    await ready(s);
    const renderer = s.env.renderers[0]!;
    const destroy = vi.spyOn(renderer, 'destroy');
    s.host.dispose();
    expect(Math.min(...dispose.mock.invocationCallOrder)).toBeLessThan(
      destroy.mock.invocationCallOrder[0]!,
    );
    expect(renderer.getState()).toBe('destroyed');
    expect(s.env.liveCanvases()).toBe(0);
    expect(s.env.backends.every((b) => b.disposed)).toBe(true);
    expect(s.env.backends[0]?.forceContextLoss).toHaveBeenCalled();
  });

  it('recreate in the middle of a selection ignores the old instance entirely', async () => {
    const s = setup();
    s.host.setIdentity('p1', 'm1');
    const hold = s.fake.hold('readAssetVersionBytes');
    await waitFor(() => expect(s.fake.calls.readAssetVersionBytes).toBe(1));
    s.host.recreate();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    hold.resolve();
    await new Promise((r) => setTimeout(r, 60));
    expect(s.env.terrainCalls.map((c) => c.instance)).toEqual([1]);
    expect(s.env.liveCanvases()).toBe(1);
  });

  it('reports unavailable WebGL, makes no data calls, and recreate can recover', async () => {
    const env = createFakeEnvironment();
    const fake = createFakeApi();
    const element = document.createElement('div');
    document.body.append(element);
    env.failNextCreate();
    const host = new PreviewHost({
      api: fake.api,
      element,
      createRenderer: env.createRenderer,
      sessionPollMs: 1_000_000,
      rendererPollMs: 10,
    });
    hosts.push(host);
    host.setIdentity('p1', 'm1');
    await flush(30);
    const view = describePreview(host.getSnapshot());
    expect(host.getSnapshot().rendererFailure).toBe('WEBGL_UNAVAILABLE');
    expect(view.banner).toMatchObject({
      id: 'WEBGL_UNAVAILABLE',
      text: '当前环境无法使用三维显示',
    });
    expect(fake.calls.loadWorldMapRendererView).toBe(0);
    host.recreate();
    await vi.waitFor(() => expect(host.getSnapshot().status).toBe('ready'), { timeout: 4000 });
    expect(host.getSnapshot().rendererFailure).toBeNull();
  });

  it('a detached host element is a renderer failure, not a WebGL problem', () => {
    const s = setup({ connected: false });
    expect(s.snapshot().rendererFailure).toBe('RENDERER_FAILED');
  });
});

describe('camera controls', () => {
  it('focuses the terrain and resets the camera', async () => {
    const s = setup();
    await ready(s);
    const renderer = s.env.renderers[0]!;
    renderer.setCameraState({ position: [1, 2, 3], target: [0, 0, 0] });
    s.host.focus();
    const focused = renderer.getCameraState();
    expect(focused.position).not.toEqual([1, 2, 3]);
    s.host.resetCamera();
    expect(renderer.getCameraState()).toEqual({ position: [10, 9, 12], target: [0, 0, 0] });
    expect(describePreview(s.snapshot())).toMatchObject({ canFocus: true, canReset: true });
  });
});

describe('superseded work (mutation-driven)', () => {
  it('a superseded request never reports failure while its successor is pending', async () => {
    const s = setup();
    await ready(s);
    const first = s.fake.hold('readAssetVersionBytes');
    const second = s.fake.hold('readAssetVersionBytes');
    const seen: string[] = [];
    s.host.subscribe(() => seen.push(s.snapshot().status));
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.fake.calls.readAssetVersionBytes).toBe(2));
    s.host.selectVersion(null);
    await waitFor(() => expect(s.fake.calls.readAssetVersionBytes).toBe(3));
    await new Promise((r) => setTimeout(r, 40));
    // The aborted v1 continuation has run by now; it must not have flipped the state.
    expect(s.snapshot().status).toBe('loading');
    expect(s.snapshot().errorCode).toBeNull();
    expect(seen).not.toContain('failed');
    first.resolve();
    second.resolve();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().displayedLabel).toBe('当前版本（实时）');
  });

  it('a session check during a retry never judges against the obsolete session id', async () => {
    const s = setup();
    await ready(s);
    s.fake.setContext({ projectId: 'p1', sessionId: 's-2' });
    const hold = s.fake.hold('getCurrentProjectContext');
    const seen: string[] = [];
    s.host.subscribe(() => seen.push(s.snapshot().status));
    const before = s.fake.calls.getCurrentProjectContext;
    s.host.retry();
    await waitFor(() => expect(s.fake.calls.getCurrentProjectContext).toBe(before + 1));
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.fake.calls.getCurrentProjectContext).toBe(before + 2));
    await flush(30);
    hold.resolve();
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(seen).not.toContain('gate');
  });
});

describe('CR-06b: unsupported MODEL-only sources', () => {
  it('says the source is unsupported, not that an AssetVersion disappeared, and reads nothing', async () => {
    const s = setup();
    s.fake.maps[0] = {
      ...s.fake.maps[0]!,
      versions: [
        { id: 'v1', number: 1, modelOnly: true },
        { id: 'v2', number: 2, placementValue: LIVE_PLACEMENT },
      ],
    };
    await ready(s);
    s.fake.byteRequests.length = 0;
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('failed'));
    expect(s.snapshot().errorCode).toBe('MODEL_SOURCE_UNSUPPORTED');
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({ id: 'UNSUPPORTED', text: '此地形来源暂不支持三维预览' });
    expect(view.banner?.text).not.toContain('来源文件不可用');
    expect(s.fake.byteRequests).toEqual([]);
    // The previous (heightmap) picture is kept and labelled stale; nothing was substituted.
    expect(s.snapshot().stale).toBe(true);
    expect(s.env.terrainCalls).toHaveLength(1);
  });

  it('applies to the current version too', async () => {
    const s = setup();
    s.fake.maps[0] = {
      ...s.fake.maps[0]!,
      versions: [{ id: 'v2', number: 1, modelOnly: true }],
    };
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.snapshot().errorCode).toBe('MODEL_SOURCE_UNSUPPORTED'));
    expect(describePreview(s.snapshot()).banner?.text).toBe('此地形来源暂不支持三维预览');
    expect(s.fake.calls.readAssetVersionBytes).toBe(0);
    expect(s.env.terrainCalls).toHaveLength(0);
  });
});

describe('CR-06c-B1-FINAL: historical selection when the current version is unsupported', () => {
  it('keeps valid historical height-map versions selectable and never substitutes data in either direction', async () => {
    const s = setup();
    s.fake.maps[0] = {
      ...s.fake.maps[0]!,
      currentVersionId: 'v2',
      versions: [
        { id: 'v1', number: 1, placementValue: LIVE_PLACEMENT },
        { id: 'v2', number: 2, modelOnly: true },
      ],
    };
    s.host.setIdentity('p1', 'm1');
    await waitFor(() => expect(s.snapshot().errorCode).toBe('MODEL_SOURCE_UNSUPPORTED'));
    // the live (current) version is unsupported and shows nothing; the selector is NOT disabled
    expect(s.snapshot().hasTerrain).toBe(false);
    expect(describePreview(s.snapshot()).selectorDisabled).toBe(false);
    expect(s.env.terrainCalls).toHaveLength(0);

    s.fake.byteRequests.length = 0;
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().selectedVersionId).toBe('v1');
    expect(s.snapshot().displayedLabel).toBe('v1');
    expect(s.fake.byteRequests).toHaveLength(1);
    expect(s.env.terrainCalls).toHaveLength(1);

    // an unknown version id is ignored, not mapped onto live data
    s.host.selectVersion('does-not-exist');
    await flush(20);
    expect(s.snapshot().selectedVersionId).toBe('v1');

    // back to live: the unsupported blocker returns; the historical picture is not passed off as live
    s.host.selectVersion(null);
    await waitFor(() => expect(s.snapshot().errorCode).toBe('MODEL_SOURCE_UNSUPPORTED'));
    expect(s.snapshot().displayedLabel).not.toBe('当前版本（实时）');
    expect(s.snapshot().stale).toBe(true);
  });
});

describe('CR-06b: unverified session is explicit', () => {
  it('flags an unreadable session check, keeps the picture, and clears on the next answer', async () => {
    const s = setup();
    await ready(s);
    s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({ id: 'SESSION_UNVERIFIED', text: '正在确认项目会话…' });
    expect(s.snapshot().hasTerrain).toBe(true);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(false));
    expect(describePreview(s.snapshot()).banner).toBeNull();
  });

  it('performs no protected read while the session cannot be confirmed', async () => {
    const s = setup();
    await ready(s);
    const protectedReads = () =>
      s.fake.calls.loadWorldMapRendererView +
      s.fake.calls.getWorldMapTerrain +
      s.fake.calls.readAssetVersionBytes;
    const before = protectedReads();
    s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('failed'));
    expect(protectedReads()).toBe(before);
  });
});

// ---- CR-06c-B1: session interaction safety, fail-closed, parent callback, WebGL timeout -----------

describe('CR-06c-B1: preview input is held back until the session is verified', () => {
  const wheel = (): WheelEvent =>
    new WheelEvent('wheel', { deltaY: 120, cancelable: true, bubbles: true });
  const distance = (s: Setup): number => {
    const c = s.env.renderers[0]!.getCameraState();
    return Math.hypot(...c.position.map((v, i) => v - c.target[i]!));
  };

  it('lets input through while the session is fresh, holds it back when stale, releases it after verification', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    // a TARGET-phase listener on the canvas, like the camera controls themselves
    const probe = vi.fn();
    canvas.addEventListener('wheel', probe);
    const start = distance(s);

    canvas.dispatchEvent(wheel());
    s.env.step();
    expect(probe).toHaveBeenCalledTimes(1);
    const afterFresh = distance(s);
    expect(afterFresh).not.toBeCloseTo(start, 3); // the real controls zoomed

    s.clock.t += 5000; // the verification is now old
    const hold = s.fake.hold('getCurrentProjectContext');
    const checks = s.fake.calls.getCurrentProjectContext;
    const blocked = wheel();
    canvas.dispatchEvent(blocked);
    s.env.step();
    expect(probe).toHaveBeenCalledTimes(1); // never reached the canvas listeners
    expect(blocked.defaultPrevented).toBe(true);
    expect(distance(s)).toBeCloseTo(afterFresh, 6); // the controls did not move
    // while the check is pending the verdict is NOT assumed: more input stays blocked, one check only
    canvas.dispatchEvent(wheel());
    canvas.dispatchEvent(wheel());
    s.env.step();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(s.fake.calls.getCurrentProjectContext).toBe(checks + 1);
    expect(distance(s)).toBeCloseTo(afterFresh, 6);

    hold.resolve();
    await waitFor(() => expect(s.fake.calls.getCurrentProjectContext).toBe(checks + 1));
    await flush(30);
    canvas.dispatchEvent(wheel());
    s.env.step();
    expect(probe).toHaveBeenCalledTimes(2); // verified: input flows again
    expect(distance(s)).not.toBeCloseTo(afterFresh, 3);
  });

  it('hovering the canvas proactively verifies a stale session, so the following gesture is not held back', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    const probe = vi.fn();
    canvas.addEventListener('wheel', probe);
    s.clock.t += 5000; // verification is old
    const checks = s.fake.calls.getCurrentProjectContext;
    const move = new MouseEvent('pointermove', { bubbles: true, cancelable: true });
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false); // the hover is never consumed
    await waitFor(() => expect(s.fake.calls.getCurrentProjectContext).toBe(checks + 1));
    await flush(30);
    canvas.dispatchEvent(wheel());
    s.env.step();
    expect(probe).toHaveBeenCalledTimes(1); // verified by the hover: the very first wheel flows
    // no event was replayed: exactly the one wheel we dispatched reached the canvas
  });

  it('a hover never lets input through while the check is unreadable or the session changed', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    const probe = vi.fn();
    canvas.addEventListener('wheel', probe);
    s.clock.t += 5000;
    s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    await flush(30);
    canvas.dispatchEvent(wheel());
    s.env.step();
    expect(probe).not.toHaveBeenCalled(); // unreadable check is not a verification
  });

  it('pointer-down is guarded the same way and never blocks elements outside the canvas host', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    const outside = document.createElement('button');
    document.body.append(outside);
    const onCanvas = vi.fn();
    const onOutside = vi.fn();
    canvas.addEventListener('pointerdown', onCanvas);
    outside.addEventListener('pointerdown', onOutside);
    s.clock.t += 5000;
    s.fake.hold('getCurrentProjectContext');
    canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(onCanvas).not.toHaveBeenCalled();
    expect(onOutside).toHaveBeenCalledTimes(1);
  });

  it('keyboard input inside the canvas host is guarded as well', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    const probe = vi.fn();
    canvas.addEventListener('keydown', probe);
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(probe).toHaveBeenCalledTimes(1);
    s.clock.t += 5000;
    s.fake.hold('getCurrentProjectContext');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('a check that finds a changed session clears the picture; the held input is never applied', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    const probe = vi.fn();
    canvas.addEventListener('wheel', probe);
    s.fake.setContext({ projectId: 'p1', sessionId: 'other-session' });
    s.clock.t += 5000;
    canvas.dispatchEvent(wheel());
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot().gate).toBe('SESSION_INVALID');
    expect(s.snapshot().hasTerrain).toBe(false);
    expect(probe).not.toHaveBeenCalled();
    expect(s.sessionChanges).toEqual(['SESSION_INVALID']);
  });

  it('interaction-triggered checks are spaced at least one second apart', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    s.clock.t += 5000;
    const before = s.fake.calls.getCurrentProjectContext;
    s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
    canvas.dispatchEvent(wheel());
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));
    expect(s.fake.calls.getCurrentProjectContext).toBe(before + 1);
    // 400 ms later: still unverified, the next input does NOT trigger another check
    s.clock.t += 400;
    canvas.dispatchEvent(wheel());
    await flush(20);
    expect(s.fake.calls.getCurrentProjectContext).toBe(before + 1);
    // after one second it may check again, and a readable answer verifies the session
    s.clock.t += 700;
    canvas.dispatchEvent(wheel());
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(false));
    expect(s.fake.calls.getCurrentProjectContext).toBe(before + 2);
  });

  it('camera buttons are input too: they run only after the session is verified', async () => {
    const s = setup();
    await ready(s);
    const renderer = s.env.renderers[0]!;
    renderer.setCameraState({ position: [1, 2, 3], target: [0, 0, 0] });
    s.clock.t += 5000;
    const hold = s.fake.hold('getCurrentProjectContext');
    s.host.resetCamera();
    const unmoved = renderer.getCameraState().position;
    [1, 2, 3].forEach((v, i) => expect(unmoved[i]).toBeCloseTo(v, 6)); // not yet
    hold.resolve();
    await waitFor(() =>
      expect(renderer.getCameraState()).toEqual({ position: [10, 9, 12], target: [0, 0, 0] }),
    );
    // a changed session never runs the command
    renderer.setCameraState({ position: [1, 2, 3], target: [0, 0, 0] });
    s.clock.t += 5000;
    s.fake.setContext(null);
    s.host.resetCamera();
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    const held = renderer.getCameraState().position;
    expect(held[0]).toBeCloseTo(1, 6);
    expect(held[1]).toBeCloseTo(2, 6);
    expect(held[2]).toBeCloseTo(3, 6);
  });

  it('removes its input guards on dispose', async () => {
    const s = setup();
    await ready(s);
    const canvas = s.element.querySelector('canvas')!;
    s.host.dispose();
    const calls = s.fake.calls.getCurrentProjectContext;
    s.clock.t += 5000;
    const probe = vi.fn();
    canvas.addEventListener('wheel', probe);
    canvas.dispatchEvent(wheel());
    expect(probe).toHaveBeenCalledTimes(1);
    expect(s.fake.calls.getCurrentProjectContext).toBe(calls);
  });
});

describe('CR-06c-B1: unreadable sessions fail closed', () => {
  it('three consecutive unreadable checks clear the terrain and show the fail-closed gate', async () => {
    const s = setup();
    await ready(s);
    const protectedReads = (): number =>
      s.fake.calls.loadWorldMapRendererView +
      s.fake.calls.getWorldMapTerrain +
      s.fake.calls.readAssetVersionBytes;
    const before = protectedReads();
    for (let i = 0; i < 3; i++)
      s.fake.failNext('getCurrentProjectContext', new Error('unreadable'));
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().sessionUnverified).toBe(true));
    expect(describePreview(s.snapshot()).banner?.text).toBe('正在确认项目会话…');
    expect(s.snapshot().hasTerrain).toBe(true); // 1 failure: picture kept, flagged
    window.dispatchEvent(new Event('focus'));
    await flush(30);
    expect(s.snapshot().status).toBe('ready'); // 2 failures: still not closed
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.snapshot()).toMatchObject({ gate: 'UNVERIFIABLE', hasTerrain: false });
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({
      id: 'SESSION_UNVERIFIABLE',
      text: '无法确认项目会话',
      tone: 'error',
      actions: ['retry'],
    });
    expect(view.overlay).toEqual({ id: 'unavailable', text: '三维预览不可用' });
    expect(s.env.renderers[0]?.getTerrainStatus().state).toBe('idle');
    expect(protectedReads()).toBe(before); // no protected read under an unverified identity
    // not a confirmed change: the parent is not told
    expect(s.sessionChanges).toEqual([]);
  });

  it('a readable answer in between resets the count', async () => {
    const s = setup();
    await ready(s);
    for (const outcome of ['fail', 'fail', 'ok', 'fail', 'fail']) {
      if (outcome === 'fail') s.fake.failNext('getCurrentProjectContext', new Error('x'));
      window.dispatchEvent(new Event('focus'));
      await flush(30);
    }
    expect(s.snapshot().status).toBe('ready');
    expect(s.snapshot().sessionUnverified).toBe(true);
  });

  it('recovers from the fail-closed gate when the session becomes readable again', async () => {
    const s = setup();
    await ready(s);
    for (let i = 0; i < 3; i++) s.fake.failNext('getCurrentProjectContext', new Error('x'));
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new Event('focus'));
      await flush(30);
    }
    await waitFor(() => expect(s.snapshot().gate).toBe('UNVERIFIABLE'));
    window.dispatchEvent(new Event('focus')); // readable now: same project resumes
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    expect(s.snapshot().hasTerrain).toBe(true);
  });

  it('an unreadable context while (re)loading is the same policy: unverified, then closed', async () => {
    const s = setup();
    await ready(s);
    for (let i = 0; i < 3; i++) s.fake.failNext('getCurrentProjectContext', new Error('x'));
    s.host.retry();
    await waitFor(() => expect(s.snapshot().errorCode).toBe('SESSION_UNREADABLE'));
    expect(describePreview(s.snapshot()).banner).toMatchObject({
      id: 'UNVERIFIED',
      text: '正在确认项目会话…',
      actions: ['retry'],
    });
    s.host.retry();
    await flush(40);
    s.host.retry();
    await waitFor(() => expect(s.snapshot().gate).toBe('UNVERIFIABLE'));
    expect(s.fake.calls.readAssetVersionBytes).toBe(1); // only the very first load read bytes
  });
});

describe('CR-06c-B1: parent notification (onSessionChange)', () => {
  it('reports each confirmed transition once, never repeats for an unchanged gate', async () => {
    const s = setup();
    await ready(s);
    s.fake.setContext(null);
    for (let i = 0; i < 4; i++) {
      window.dispatchEvent(new Event('focus'));
      await flush(20);
    }
    expect(s.sessionChanges).toEqual(['NO_PROJECT']);
    // resumed, then a different session: a new transition, reported once
    s.fake.setContext({ projectId: 'p1', sessionId: 's-2' });
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    s.fake.setContext({ projectId: 'p1', sessionId: 's-3' });
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new Event('focus'));
      await flush(20);
    }
    expect(s.sessionChanges).toEqual(['NO_PROJECT', 'SESSION_INVALID']);
  });

  it('a byte read that reports an expired session is a transition too', async () => {
    const s = setup();
    await ready(s);
    s.fake.failNext('readAssetVersionBytes', { code: 'HAIRUIBO_ASSET_E_0090', message: 'x' });
    s.host.selectVersion('v1');
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.sessionChanges).toEqual(['SESSION_INVALID']);
  });

  it('the host never adopts another project by itself', async () => {
    const s = setup();
    await ready(s);
    s.fake.setContext({ projectId: 'other', sessionId: 'x' });
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.snapshot().status).toBe('gate'));
    expect(s.sessionChanges).toEqual(['SESSION_INVALID']);
    const reads = s.fake.calls.loadWorldMapRendererView;
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new Event('focus'));
      await flush(20);
    }
    expect(s.fake.calls.loadWorldMapRendererView).toBe(reads);
    expect(s.sessionChanges).toEqual(['SESSION_INVALID']);
  });
});

describe('CR-06c-B1: context restoration timeout and bounded recreation', () => {
  it('after the timeout "重新创建" is offered; nothing is recreated automatically; recovery cancels it', async () => {
    const s = setup({ contextRestoreTimeoutMs: 8000 });
    await ready(s);
    const reads = { ...s.fake.calls };
    s.env.loseContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('context-lost'));
    s.clock.t += 7900;
    await flush(40);
    await new Promise((r) => setTimeout(r, 40));
    expect(s.snapshot().contextTimedOut).toBe(false);
    expect(describePreview(s.snapshot()).banner).toBeNull();
    s.clock.t += 200;
    await waitFor(() => expect(s.snapshot().contextTimedOut).toBe(true));
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({
      id: 'CONTEXT_NOT_RESTORED',
      text: '图形上下文未能恢复',
      actions: ['recreate'],
    });
    expect(view.overlay?.id).toBe('context-lost');
    await new Promise((r) => setTimeout(r, 80));
    expect(s.env.renderers).toHaveLength(1); // no automatic renderer
    expect(s.fake.calls).toEqual(reads); // and no refetch

    s.env.restoreContext(); // it came back after all
    await waitFor(() => expect(s.snapshot().rendererState).toBe('running'));
    expect(s.snapshot().contextTimedOut).toBe(false);
    expect(describePreview(s.snapshot()).banner).toBeNull();
    expect(s.fake.calls).toEqual(reads);
  });

  it('the timeout is re-armed by a project/map switch and cancelled by explicit recreation and dispose', async () => {
    const s = setup({ contextRestoreTimeoutMs: 8000 });
    await ready(s);
    s.env.loseContext();
    await waitFor(() => expect(s.snapshot().rendererState).toBe('context-lost'));
    s.clock.t += 7000;
    await new Promise((r) => setTimeout(r, 40));
    s.host.setIdentity('p1', 'm2'); // switch: the clock restarts
    await new Promise((r) => setTimeout(r, 40));
    s.clock.t += 7000;
    await new Promise((r) => setTimeout(r, 60));
    expect(s.snapshot().contextTimedOut).toBe(false);
    s.clock.t += 1500;
    await waitFor(() => expect(s.snapshot().contextTimedOut).toBe(true));
    s.host.recreate(); // explicit recreation clears it
    await waitFor(() => expect(s.snapshot().rendererInstance).toBe(2));
    expect(s.snapshot().contextTimedOut).toBe(false);
    expect(s.snapshot().recreationsLeft).toBe(2);
    // dispose cancels everything: no timer or poll runs afterwards
    s.host.dispose();
    s.clock.t += 60_000;
    await new Promise((r) => setTimeout(r, 60));
    expect(s.snapshot().contextTimedOut).toBe(false);
  });

  it('allows at most three manual recreations per mount, then points back to 2D', async () => {
    const s = setup();
    await ready(s);
    for (let i = 0; i < 3; i++) {
      s.host.recreate();
      await waitFor(() => expect(s.snapshot().status).toBe('ready'));
    }
    expect(s.snapshot()).toMatchObject({ rendererInstance: 4, recreationsLeft: 0 });
    s.host.recreate(); // the fourth is ignored
    await flush(30);
    expect(s.snapshot().rendererInstance).toBe(4);
    expect(s.env.renderers).toHaveLength(4);
    s.env.failNextRender();
    s.env.step();
    await waitFor(() => expect(s.snapshot().rendererFailure).toBe('RENDERER_FAILED'));
    const view = describePreview(s.snapshot());
    expect(view.banner).toMatchObject({
      id: 'RECREATE_EXHAUSTED',
      text: '请返回 2D 地图后重新进入',
      actions: [],
    });
  });

  it('WebGL unavailable also respects the exhausted budget', async () => {
    const view = describePreview({
      ...setup().snapshot(),
      rendererFailure: 'WEBGL_UNAVAILABLE',
      recreationsLeft: 0,
    });
    expect(view.banner).toMatchObject({ id: 'RECREATE_EXHAUSTED', actions: [] });
  });
});
