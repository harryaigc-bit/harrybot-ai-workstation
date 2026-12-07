/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import { emptyPortfolioUi } from './portfolio-ui-state';
import type { PortfolioUiState } from './portfolio-ui-state';
import type { PortfolioStore } from './portfolio-store';
import { portfolioDisabled, selectedUnitDetached } from './portfolio-view-props';
import {
  PortfolioNavigation,
  PortfolioTimeline,
  PortfolioProductionView,
  PortfolioCharacterPanel,
} from './portfolio-views';
function state(): PortfolioUiState {
  const business = productionFixture();
  return {
    ...emptyPortfolioUi(),
    production: {
      id: 'test-only',
      projectId: business.projectId,
      revision: 4,
      createdAt: '',
      updatedAt: '',
      state: business,
    },
    navigation: {
      ...createPortfolioWorkspace(
        business.projectId,
        business.works[0]!.id,
        business.divisions[0]!.id,
      ),
      route: 'PRODUCTION',
      selectedSegmentId: business.segments[0]!.id,
    },
    sources: {
      works: [{ id: business.works[0]!.id, title: '正式来源作品', sourceGap: false }],
      divisions: [
        {
          id: business.divisions[0]!.id,
          workId: business.works[0]!.id,
          title: '第一幕',
          sourceGap: false,
        },
      ],
      assets: [],
      characters: [],
      promptHistory: null,
    },
    segmentView: {
      prompt: { segmentId: business.segments[0]!.id, bindings: [] },
      characters: [],
      shots: [],
      packages: [],
      results: [],
    },
  };
}
const store = { getState: emptyPortfolioUi } as PortfolioStore; // Static view-only fixture; A13 verifies actual IPC interactions.
it('U2 starts with independent platforms and advertising unavailable', () => {
  const s = state();
  s.navigation!.route = 'PLATFORM';
  s.navigation!.workId = null;
  s.navigation!.actOrEpisodeId = null;
  const html = renderToStaticMarkup(<PortfolioNavigation state={s} store={store} />);
  expect(html).toContain('电影台');
  expect(html).toContain('短剧台');
  expect(html).toContain('创意广告');
  expect(html).toContain('即将上线');
  expect(html).not.toContain('第一幕');
});
it('U2 work list lists works cleanly without redundant U2 add-work button', () => {
  const s = state();
  s.navigation!.route = 'WORK_LIST';
  s.navigation!.workId = null;
  s.navigation!.actOrEpisodeId = null;
  const html = renderToStaticMarkup(<PortfolioNavigation state={s} store={store} />);
  expect(html).not.toContain('添加作品');
  expect(html).toContain('正式来源作品');
  expect(html).not.toContain('第一幕');
});
it.each(['MOVIE', 'SHORT_DRAMA'] as const)(
  'U2 %s work overview precedes the actual 幕/集',
  (kind) => {
    const s = state();
    s.production!.state.works[0]!.kind = kind;
    s.production!.state.divisions[0]!.kind = kind === 'MOVIE' ? 'ACT' : 'EPISODE';
    s.navigation!.platform = kind;
    const html = renderToStaticMarkup(<PortfolioNavigation state={s} store={store} />);
    expect(html).toContain('作品总览');
    expect(html).toContain(kind === 'MOVIE' ? '幕' : '集');
  },
);
it('an archived (detached) unit is listed apart, marked and read-only; the active list never shows it', () => {
  const s = state();
  const unit = s.production!.state.divisions[0]!;
  s.production!.state.divisions.push({
    ...unit,
    id: '00000009-1000-4000-8000-000000000000',
    detachedTitle: '第二幕 · 已移除',
    detachedAt: '2026-10-28T00:00:00.000Z',
  });
  s.sources!.divisions.push({
    id: '00000009-1000-4000-8000-000000000000',
    workId: unit.workId,
    title: '第二幕 · 已移除',
    sourceGap: true,
  });
  const html = renderToStaticMarkup(<PortfolioNavigation state={s} store={store} />);
  const archivedAt = html.indexOf('已归档（已从写作台移除）');
  expect(archivedAt).toBeGreaterThan(html.indexOf('第一幕'));
  expect(archivedAt).toBeGreaterThan(html.indexOf('添加'));
  expect(html.slice(archivedAt)).toContain('第二幕 · 已移除');
  expect(html.slice(0, archivedAt)).not.toContain('第二幕 · 已移除');
  expect(html).toContain('data-archived');
  // selecting it makes the whole production page read-only and says why
  s.navigation!.actOrEpisodeId = '00000009-1000-4000-8000-000000000000';
  expect(portfolioDisabled(s)).toBe(true);
  expect(selectedUnitDetached(s)).toBe(true);
  expect(
    renderToStaticMarkup(
      <PortfolioProductionView state={s} store={store} onOpenPrompt={() => undefined} />,
    ),
  ).toContain('这是已归档的制作历史');
  s.navigation!.actOrEpisodeId = unit.id;
  expect(selectedUnitDetached(s)).toBe(false);
});
it('renders linear timeline with long true duration, Chinese segment and midpoint selection', () => {
  const html = renderToStaticMarkup(<PortfolioTimeline state={state()} store={store} />);
  for (const label of ['总时长', '600', '开场', '尾声', '第1段', '+'])
    expect(html).toContain(label);
  expect(html).not.toContain('aria-label="时间比例"');
  expect(html).not.toContain('max="15"');
  expect(html).not.toContain('超过15秒');
  expect(html).not.toContain('Segment 1');
});
it('one U3 scroll orders real three panels with fixed video area below timeline', () => {
  const s = state();
  s.production!.state.works[0]!.kind = 'SHORT_DRAMA';
  s.production!.state.divisions[0]!.kind = 'EPISODE';
  s.navigation!.platform = 'SHORT_DRAMA';
  const html = renderToStaticMarkup(
    <PortfolioProductionView state={s} store={store} onOpenPrompt={() => {}} />,
  );
  for (const label of ['提示词管理', '角色资产', '本段素材', '视频区域', '时间线'])
    expect(html).toContain(label);
  expect(html).not.toContain('作品简介');
  expect(html).not.toContain('PROTOTYPE');
  expect(html.indexOf('时间线')).toBeLessThan(html.indexOf('视频区域'));
});
it('one rectangular card contains portrait, snapshot name, identity and management; sync is explicit', () => {
  const s = state(),
    binding = s.production!.state.characterBindings[0]!;
  s.segmentView!.characters = [
    {
      binding,
      sourceGap: false,
      updateAvailable: true,
      snapshot: {
        schemaVersion: 'hairuibo-work-character/1',
        id: 'test-only',
        projectId: binding.projectId,
        workId: binding.workId,
        characterId: binding.characterId,
        version: 1,
        name: '确认的角色',
        identity: '记者',
        sourceFingerprint: 'test-only',
        createdAt: '',
      },
    },
  ];
  const html = renderToStaticMarkup(<PortfolioCharacterPanel state={s} store={store} />);
  for (const label of ['面部特写', '确认的角色', '记者', '管理角色关联', '请添加角色', '一键同步'])
    expect(html).toContain(label);
  expect(html).not.toContain('pf-character-refs');
});

it('deduplicates multiple bindings for the same characterId into strictly one card with combined state label', () => {
  const s = state(),
    binding = s.production!.state.characterBindings[0]!;
  s.sources!.assets = [
    {
      id: '00000080-1000-4000-8000-000000000021',
      label: '四视图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  s.sources!.assetMeta = {
    '00000080-1000-4000-8000-000000000021': {
      kind: 'CHARACTER',
      ownerName: '林之夏',
      roleLabel: '四视图',
      isTurnaround: true,
    },
  };
  s.segmentView!.characters = [
    {
      binding: {
        ...binding,
        id: '10000000-0000-4000-8000-000000000001',
        stateId: 'st-1',
        selectedAssetIds: ['00000080-1000-4000-8000-000000000021'],
      },
      sourceGap: false,
      updateAvailable: false,
      snapshot: {
        schemaVersion: 'hairuibo-work-character/1',
        id: 'snap-1',
        projectId: binding.projectId,
        workId: binding.workId,
        characterId: binding.characterId,
        version: 1,
        name: '林之夏',
        identity: '主角',
        stateId: 'st-1',
        stateName: '常服',
        sourceFingerprint: 'fp-1',
        createdAt: '',
      },
    },
    {
      binding: {
        ...binding,
        id: '10000000-0000-4000-8000-000000000002',
        stateId: 'st-2',
        selectedAssetIds: [],
      },
      sourceGap: false,
      updateAvailable: false,
      snapshot: {
        schemaVersion: 'hairuibo-work-character/1',
        id: 'snap-2',
        projectId: binding.projectId,
        workId: binding.workId,
        characterId: binding.characterId,
        version: 2,
        name: '林之夏',
        identity: '主角',
        stateId: 'st-2',
        stateName: '战损',
        sourceFingerprint: 'fp-2',
        createdAt: '',
      },
    },
  ];
  const html = renderToStaticMarkup(<PortfolioCharacterPanel state={s} store={store} />);
  expect(html.match(/class="pf-character-card/g)).toHaveLength(2); // 1 character card + 1 添加角色 button
  expect(html).toContain('常服 → 战损');
  expect(html).toContain('✓ 四视图已就绪');
});
it('renders pure-visual CleanSceneStudio for MOVIE works while keeping SHORT_DRAMA original', () => {
  const movieState = state();
  const projectCtx = {
    projectId: movieState.production!.projectId,
    sessionId: 'sess-view-test',
    projectRoot: '',
    projectDbPath: '',
    openedAt: '',
    projectFormatVersion: 1,
    readOnly: false,
  };
  movieState.project = projectCtx;
  const movieHtml = renderToStaticMarkup(
    <PortfolioProductionView state={movieState} store={store} onOpenPrompt={() => undefined} />,
  );
  expect(movieHtml).toContain('clean-scene-topbar');
  expect(movieHtml).toContain('本场影调');
  expect(movieHtml).toContain('导出本场影片');
  expect(movieHtml).toContain('clean-scene-studio');
  expect(movieHtml).not.toContain('pf-film-stepper');
  expect(movieHtml).not.toContain('① 定调与配音定长');
  expect(movieHtml).not.toContain('场记选片室');

  const dramaState = state();
  dramaState.project = projectCtx;
  dramaState.production!.state.works[0]!.kind = 'SHORT_DRAMA';
  dramaState.production!.state.divisions[0]!.kind = 'EPISODE';
  dramaState.navigation!.platform = 'SHORT_DRAMA';
  const dramaHtml = renderToStaticMarkup(
    <PortfolioProductionView state={dramaState} store={store} onOpenPrompt={() => undefined} />,
  );
  expect(dramaHtml).not.toContain('clean-scene-topbar');
  expect(dramaHtml).not.toContain('clean-scene-studio');
  expect(dramaHtml).not.toContain('pf-film-stepper');
  expect(dramaHtml).toContain('pf-production');
});
