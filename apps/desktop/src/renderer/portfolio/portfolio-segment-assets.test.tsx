/** @vitest-environment jsdom */
import { afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { PortfolioGenerationControls } from './portfolio-generation-controls';
import { PortfolioProductionView } from './portfolio-production-view';
import { portfolioUiFixture } from './portfolio-test-fixture';
import { settle } from '../testing/dom-helpers';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
});
it('removes shot UI, saves material IDs against the segment, and keeps generation controls in video', async () => {
  const f = portfolioUiFixture(),
    data = f.state.production!.state,
    segment = data.segments[0]!,
    shot = data.shots[0]!;
  f.state.sources!.assets = [
    {
      id: '00000080-1000-4000-8000-000000000000',
      label: '车站参考图',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  segment.linkedAssetIds = [];
  f.state.segmentView!.shots = [
    { shot, promptBinding: { promptBindingId: 'binding' }, generationSegmentCount: 0 },
  ] as unknown as NonNullable<typeof f.state.segmentView>['shots'];
  const before = JSON.stringify(data.shots);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioProductionView
        state={f.state}
        store={f.store}
        sceneMode
        onOpenPrompt={() => undefined}
      />,
    ),
  );
  await settle();
  expect([...host.querySelectorAll('.pf-management [role=tab]')].map((x) => x.textContent)).toEqual([
    '提示词',
    '角色',
    '素材',
  ]);
  expect(host.querySelector('[data-panel=SHOT]')).toBeNull();
  expect(host.querySelector('.pf-side-preview [aria-label="生成目标配置"]')).toBeNull();
  expect(host.querySelector('.pf-side-preview [data-od-id="pf-video-generate-btn"]')).not.toBeNull();
  const tabs = host.querySelectorAll<HTMLButtonElement>('[role=tab]');
  await act(async () => tabs[2]?.click());
  const add = [...host.querySelectorAll('button')].find((x) => x.textContent === '关联素材');
  await act(async () => add?.click());
  const checkbox = document.querySelector<HTMLInputElement>('.pf-material-picker input');
  expect(checkbox).not.toBeNull();
  if (!checkbox) throw Error('Missing material checkbox');
  await act(async () => {
    checkbox.checked = true;
    Simulate.change(checkbox);
  });
  const form = document.querySelector<HTMLFormElement>('.pf-modal form');
  await act(async () => Simulate.submit(form!));
  await settle();
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'set-segment-assets',
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId: segment.id,
    assetIds: [f.state.sources!.assets[0]!.id],
  });
  expect(JSON.stringify(data.shots)).toBe(before);
});

it('video preparation uses the segment material selection instead of legacy shot assets', async () => {
  const f = portfolioUiFixture(),
    data = f.state.production!.state,
    segment = data.segments[0]!,
    shot = data.shots[0]!;
  shot.coreShotId = 'source-shot';
  shot.linkedAssetIds = ['legacy-only'];
  segment.linkedAssetIds = ['segment-reference'];
  f.state.models = {
    targets: [],
    planning: [],
    execution: [
      {
        id: 'profile',
        providerId: 'provider',
        label: '视频配置',
        available: true,
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
      },
    ],
  };
  f.state.segmentView!.shots = [
    { shot, promptBinding: { promptBindingId: 'binding' }, generationSegmentCount: 0 },
  ] as unknown as NonNullable<typeof f.state.segmentView>['shots'];
  f.state.segmentView!.prompt.bindings = [
    {
      binding: { id: 'binding' },
      version: {
        shotId: 'source-shot',
        version: 1,
        prompt: '既有提示词',
        legacyVersion: { creation: { userEdited: false } },
      },
      configuration: { targetModel: 'minimax_h3', modelVersion: 'h3' },
      stale: false,
      sourceGap: false,
    },
  ] as unknown as NonNullable<typeof f.state.segmentView>['prompt']['bindings'];
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioGenerationControls state={f.state} store={f.store} shot={shot} />),
  );
  await settle();
  const model = host.querySelector<HTMLSelectElement>('[aria-label="生成目标配置"]');
  if (!model) throw Error('Missing video configuration');
  await act(async () => {
    model.value = 'profile';
    Simulate.change(model);
  });
  await settle();
  const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (btn) => btn.textContent === '准备生成',
  );
  expect(button?.disabled).toBe(false);
  await act(async () => button?.click());
  await settle();
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'create-generation',
      segmentId: segment.id,
      shotId: shot.shotId,
      assetIds: ['segment-reference'],
    }),
  );
});

it('shows matched unimaged and imaged scene/prop entries, asset metadata badges, and categorized picker filters', async () => {
  const f = portfolioUiFixture(),
    data = f.state.production!.state,
    segment = data.segments[0]!;
  const charAssetId = '00000080-1000-4000-8000-000000000011';
  const charFaceAssetId = '00000080-1000-4000-8000-000000000014';
  const sceneAssetId = '00000080-1000-4000-8000-000000000012';
  const propAssetId = '00000080-1000-4000-8000-000000000013';

  f.state.sources!.works = [
    {
      id: segment.workId,
      title: '古城迷踪',
      category: 'SHORT_DRAMA',
    },
  ] as unknown as NonNullable<typeof f.state.sources>['works'];
  f.state.sources!.assets = [
    {
      id: charAssetId,
      label: '林之夏_校服_四视图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: charFaceAssetId,
      label: '林之夏_面部特写.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: sceneAssetId,
      label: '古城夜景.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: propAssetId,
      label: '炎龙剑设定图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  f.state.sources!.assetMeta = {
    [charAssetId]: {
      kind: 'CHARACTER',
      ownerName: '林之夏',
      stateName: '校服状态',
      roleLabel: '四视图',
      isTurnaround: true,
    },
    [charFaceAssetId]: {
      kind: 'CHARACTER',
      ownerName: '林之夏',
      stateName: '校服状态',
      roleLabel: '面部特写',
      isTurnaround: false,
    },
    [sceneAssetId]: {
      kind: 'SCENE',
      ownerName: '古城城门',
      roleLabel: '主图',
    },
    [propAssetId]: {
      kind: 'PROP',
      ownerName: '炎龙剑',
      roleLabel: '主图',
    },
  };
  segment.linkedAssetIds = [charAssetId];
  f.state.segmentView!.characters = [
    {
      binding: {
        id: 'char-bind-1',
        characterId: 'char-1',
        selectedAssetIds: [charAssetId, charFaceAssetId],
      },
      character: { id: 'char-1', name: '林之夏' },
      resolvedAssets: [],
    },
  ] as unknown as NonNullable<typeof f.state.segmentView>['characters'];
  f.state.segmentView!.matchedMaterials = {
    scenes: [
      {
        id: 'entry-scene-1',
        name: '古城街道',
        kind: 'SCENE',
        source: 'WORK_ENTRY',
        description: '青石板长街夜雨',
        assetIds: [],
      },
    ],
    props: [
      {
        id: 'entry-prop-1',
        name: '炎龙剑',
        kind: 'PROP',
        source: 'WORK_ENTRY',
        description: '赤红龙纹长剑',
        assetIds: [propAssetId],
      },
    ],
    costumes: [],
  };

  const composed: Array<{ projectId?: string; text?: string; provider?: string }> = [];
  const onCompose = (event: Event): void => {
    composed.push((event as CustomEvent<{ projectId?: string; text?: string; provider?: string }>).detail);
  };
  window.addEventListener('hairuibo:assistant:compose', onCompose);

  try {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(
        <PortfolioProductionView
          state={f.state}
          store={f.store}
          sceneMode
          onOpenPrompt={() => undefined}
        />,
      ),
    );
    await settle();

    const tabs = host.querySelectorAll<HTMLButtonElement>('[role=tab]');
    await act(async () => tabs[2]?.click());
    await settle();

    // Verify metadata badge & subtitle on linked character turnaround sheet (四视图)
    const card = host.querySelector('.pf-material-card');
    expect(card?.textContent).toContain('四视图');
    expect(card?.textContent).toContain('林之夏 · 校服状态');

    // Verify matched unimaged scene & imaged prop panel
    const matchedPanel = host.querySelector('[data-od-id="pf-matched-entities"]');
    expect(matchedPanel).not.toBeNull();
    const sceneRow = host.querySelector('[data-od-id="pf-matched-entry-entry-scene-1"]');
    expect(sceneRow?.textContent).toContain('古城街道');
    expect(sceneRow?.textContent).toContain('待生图');

    // Trigger Codex生图 for unimaged scene
    const codexBtn = host.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-matched-codex-entry-scene-1"]',
    );
    expect(codexBtn).not.toBeNull();
    await act(async () => codexBtn?.click());
    expect(composed).toHaveLength(1);
    expect(composed[0]?.provider).toBe('codex');
    expect(composed[0]?.text).toContain('workEntryId=entry-scene-1');

    // Add already-imaged prop entry into segment
    const propRow = host.querySelector('[data-od-id="pf-matched-entry-entry-prop-1"]');
    const joinBtn = [...(propRow?.querySelectorAll('button') ?? [])].find((btn) =>
      btn.textContent?.includes('加入本段'),
    );
    expect(joinBtn).not.toBeUndefined();
    await act(async () => joinBtn?.click());
    expect(f.mutate).toHaveBeenCalledWith({
      action: 'set-segment-assets',
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      segmentId: segment.id,
      assetIds: [charAssetId, propAssetId],
    });

    // Open upgraded 关联素材 modal and verify category tabs, search, and one-click recommended
    const addBtn = [...host.querySelectorAll('button')].find((btn) => btn.textContent === '关联素材');
    await act(async () => addBtn?.click());
    await settle();

    expect(document.querySelector('[data-od-id="pf-material-tabs"]')).not.toBeNull();
    expect(document.querySelector('[data-od-id="pf-picker-tab-CHARACTER"]')).toBeNull();
    expect(document.querySelector('[data-od-id="pf-picker-tab-TURNAROUND"]')).not.toBeNull();
    // Non-turnaround FACE_CLOSEUP character assets stay in 角色 page and never pollute 素材 picker.
    expect(document.querySelector('.pf-material-picker')?.textContent).not.toContain(
      '林之夏_面部特写.png',
    );
    const turnaroundTab = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-picker-tab-TURNAROUND"]',
    );
    await act(async () => turnaroundTab?.click());
    expect(document.querySelectorAll('.pf-material-picker .pf-picker-card')).toHaveLength(1);
    expect(document.querySelector('.pf-material-picker')?.textContent).toContain(
      '林之夏_校服_四视图.png',
    );

    const sceneTab = document.querySelector<HTMLButtonElement>('[data-od-id="pf-picker-tab-SCENE"]');
    await act(async () => sceneTab?.click());
    expect(
      [...document.querySelectorAll('.pf-material-picker .pf-picker-card')].map((el) => el.textContent),
    ).toHaveLength(1);
    expect(document.querySelector('.pf-material-picker')?.textContent).toContain('古城夜景.png');

    const allTab = document.querySelector<HTMLButtonElement>('[data-od-id="pf-picker-tab-ALL"]');
    await act(async () => allTab?.click());
    const searchInput = document.querySelector<HTMLInputElement>('[data-od-id="pf-material-search"]');
    expect(searchInput).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        searchInput,
        '炎龙',
      );
      Simulate.change(searchInput!);
    });
    expect(document.querySelectorAll('.pf-material-picker .pf-picker-card')).toHaveLength(1);
    expect(document.querySelector('.pf-material-picker')?.textContent).toContain('炎龙剑设定图.png');

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        searchInput,
        '',
      );
      Simulate.change(searchInput!);
    });
    const recBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-picker-select-recommended"]',
    );
    expect(recBtn).not.toBeNull();
    await act(async () => recBtn?.click());
    const form = document.querySelector<HTMLFormElement>('.pf-modal form');
    await act(async () => Simulate.submit(form!));
    await settle();

    expect(f.mutate).toHaveBeenLastCalledWith({
      action: 'set-segment-assets',
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      segmentId: segment.id,
      assetIds: [charAssetId, propAssetId],
    });
  } finally {
    window.removeEventListener('hairuibo:assistant:compose', onCompose);
  }
});

it('hides detached crop assets, shows legacy crop cleanup notice, and syncs scene characters', async () => {
  const f = portfolioUiFixture(),
    data = f.state.production!.state,
    segment = data.segments[0]!;
  const turnaroundId = '00000080-1000-4000-8000-000000000021';
  const detachedCropId = '00000080-1000-4000-8000-000000000022';

  f.state.sources!.assets = [
    {
      id: turnaroundId,
      label: '默认状态 · sheet (Nano精修)',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: detachedCropId,
      label: '台风夜雨衣湿身装（第一幕夜） · front (Nano精修)',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  f.state.sources!.assetMeta = {
    [turnaroundId]: {
      kind: 'CHARACTER',
      ownerName: '周建国',
      stateName: '默认状态',
      roleLabel: '四视图',
      isTurnaround: true,
    },
    [detachedCropId]: {
      kind: 'CHARACTER',
      roleLabel: '旧版裁切图',
      isTurnaround: false,
    },
  };
  segment.linkedAssetIds = [turnaroundId, detachedCropId];

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioProductionView
        state={f.state}
        store={f.store}
        sceneMode
        onOpenPrompt={() => undefined}
      />,
    ),
  );
  await settle();

  const tabs = host.querySelectorAll<HTMLButtonElement>('[role=tab]');
  await act(async () => tabs[1]?.click());
  await settle();
  const syncCharBtn = host.querySelector<HTMLButtonElement>(
    '[data-od-id="pf-sync-segment-characters"]',
  );
  expect(syncCharBtn).not.toBeNull();
  await act(async () => syncCharBtn?.click());
  await settle();
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'sync-scene-assets',
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
  });

  await act(async () => tabs[2]?.click());
  await settle();
  const notice = host.querySelector('[data-od-id="pf-legacy-crop-notice"]');
  expect(notice?.textContent).toContain('检测到 1 张角色单视图/旧版裁切图');
  const cleanBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-legacy-crop-clean"]');
  expect(cleanBtn).not.toBeNull();
  f.mutate.mockClear();
  await act(async () => cleanBtn?.click());
  await settle();
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'sync-scene-assets',
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
  });

  const addBtn = [...host.querySelectorAll('button')].find((btn) => btn.textContent === '关联素材');
  await act(async () => addBtn?.click());
  await settle();
  const pickerText = document.querySelector('.pf-material-picker')?.textContent ?? '';
  expect(pickerText).toContain('默认状态 · sheet (Nano精修)');
  expect(pickerText).not.toContain('台风夜雨衣湿身装（第一幕夜） · front (Nano精修)');
});

it('switches between multi-state WORK_ENTRY variants inline and inside the asset preview modal', async () => {
  const f = portfolioUiFixture(),
    data = f.state.production!.state,
    segment = data.segments[0]!;
  const assetCoverId = '00000080-1000-4000-8000-000000000031';
  const assetNewYearId = '00000080-1000-4000-8000-000000000032';

  f.state.sources!.assets = [
    {
      id: assetCoverId,
      label: '黑木大门日景.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: assetNewYearId,
      label: '黑木大门除夕夜.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  f.state.sources!.assetMeta = {
    [assetCoverId]: {
      kind: 'SCENE',
      ownerName: '栖霞里老街与19号院黑木大门',
      stateName: '日常日景',
      roleLabel: '场景设定图',
      entryId: 'we-alley',
      sceneNumbers: [3],
      stateNote: '平时青苔石阶',
    },
    [assetNewYearId]: {
      kind: 'SCENE',
      ownerName: '栖霞里老街与19号院黑木大门',
      stateName: '除夕夜·红灯笼',
      roleLabel: '场景设定图',
      entryId: 'we-alley',
      sceneNumbers: [21, 22],
      stateNote: '门挂双排红灯笼',
    },
  };
  f.state.segmentView!.matchedMaterials = {
    scenes: [
      {
        id: 'we-alley',
        source: 'WORK_ENTRY',
        kind: 'SCENE',
        name: '栖霞里老街与19号院黑木大门',
        description: '江南青石板老街',
        assetIds: [assetNewYearId],
        variants: [
          {
            assetId: assetCoverId,
            label: '日常日景',
            role: 'COVER',
            scenes: [3],
            note: '平时青苔石阶',
            recommended: false,
          },
          {
            assetId: assetNewYearId,
            label: '除夕夜·红灯笼',
            role: 'REFERENCE',
            scenes: [21, 22],
            note: '门挂双排红灯笼',
            recommended: true,
          },
        ],
      },
    ],
    props: [],
    costumes: [],
  };
  segment.linkedAssetIds = [assetCoverId];

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioProductionView
        state={f.state}
        store={f.store}
        sceneMode
        onOpenPrompt={() => undefined}
      />,
    ),
  );
  await settle();

  const tabs = host.querySelectorAll<HTMLButtonElement>('[role=tab]');
  await act(async () => tabs[2]?.click());
  await settle();

  const variantBtn = host.querySelector<HTMLButtonElement>(
    `[data-od-id="pf-matched-variant-${assetNewYearId}"]`,
  );
  expect(variantBtn).not.toBeNull();
  expect(variantBtn?.textContent).toBe('使用此状态');
  await act(async () => variantBtn?.click());
  await settle();

  expect(f.mutate).toHaveBeenCalledWith({
    action: 'set-segment-assets',
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId: segment.id,
    assetIds: [assetNewYearId],
  });

  f.mutate.mockClear();
  const previewBtn = host.querySelector<HTMLButtonElement>(
    `[data-od-id="pf-material-preview-${assetCoverId}"]`,
  );
  expect(previewBtn).not.toBeNull();
  await act(async () => previewBtn?.click());
  await settle();

  const modal = document.querySelector('[data-od-id="pf-asset-preview-modal"]');
  expect(modal).not.toBeNull();
  expect(modal?.textContent).toContain('日常日景');
  expect(modal?.textContent).toContain('除夕夜·红灯笼');

  const modalUseBtn = modal?.querySelector<HTMLButtonElement>(
    `[data-od-id="pf-preview-use-${assetNewYearId}"]`,
  );
  expect(modalUseBtn).not.toBeNull();
  await act(async () => modalUseBtn?.click());
  await settle();

  expect(f.mutate).toHaveBeenCalledWith({
    action: 'set-segment-assets',
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId: segment.id,
    assetIds: [assetNewYearId],
  });
});
