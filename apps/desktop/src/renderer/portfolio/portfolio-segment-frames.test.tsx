/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { withCharacterBehaviors } from '@hairuibo/shared-types';
import { PortfolioPromptPanel } from './portfolio-prompt-panel';
import {
  loadSceneSegmentFrames,
  loadWorkFrameAspect,
  parseAspectRatioValue,
  resolveWorkDefaultAspectRatio,
  saveWorkFrameAspect,
  setSegmentFrame,
  swapSegmentFrames,
} from './portfolio-segment-frames';
import { portfolioUiFixture } from './portfolio-test-fixture';
import { createFakePortfolioApi } from './testing/fake-portfolio-api';
import { settle } from '../testing/dom-helpers';

let root: ReturnType<typeof createRoot> | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

it('persists, swaps, and cleans up segment first/last frames in localStorage', () => {
  const projectId = 'p-frames';
  const divisionId = 'd-frames';
  const segId = 'seg-1';

  expect(loadSceneSegmentFrames(projectId, divisionId)).toEqual({});

  const afterFirst = setSegmentFrame(projectId, divisionId, segId, 'first', {
    assetId: 'asset-a',
    assetVersionId: 'ver-a1',
    label: '首帧A',
    updatedAt: '2026-11-25T05:00:00Z',
  });
  expect(afterFirst[segId]?.first?.assetId).toBe('asset-a');
  expect(afterFirst[segId]?.last).toBeUndefined();

  const afterLast = setSegmentFrame(projectId, divisionId, segId, 'last', {
    assetId: 'asset-b',
    label: '尾帧B',
    updatedAt: '2026-11-25T05:01:00Z',
  });
  expect(afterLast[segId]?.first?.assetId).toBe('asset-a');
  expect(afterLast[segId]?.last?.assetId).toBe('asset-b');

  const swapped = swapSegmentFrames(projectId, divisionId, segId);
  expect(swapped[segId]?.first?.assetId).toBe('asset-b');
  expect(swapped[segId]?.last?.assetId).toBe('asset-a');
  expect(loadSceneSegmentFrames(projectId, divisionId)[segId]?.first?.assetId).toBe('asset-b');

  setSegmentFrame(projectId, divisionId, segId, 'first', null);
  const afterClearAll = setSegmentFrame(projectId, divisionId, segId, 'last', null);
  expect(afterClearAll).toEqual({});
  expect(loadSceneSegmentFrames(projectId, divisionId)).toEqual({});
});

it('renders 首尾帧画面 below the prompt, picks an image asset, swaps, inherits previous last frame, and clears', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = portfolioUiFixture();
  const fake = createFakePortfolioApi();
  const production = f.state.production!;
  const baseSeg = production.state.segments[0]!;
  const seg2Id = 'seg-2';

  f.state.project = {
    projectId: baseSeg.projectId,
    sessionId: 'sess-frames',
    readOnly: false,
  } as unknown as typeof f.state.project;
  production.state.segments = [
    { ...baseSeg, order: 0, linkedAssetIds: ['img-1'] },
    { ...baseSeg, id: seg2Id, order: 1, startNodeId: baseSeg.endNodeId, endNodeId: 'node-end-2' },
  ];
  f.state.navigation = {
    ...f.state.navigation!,
    workId: baseSeg.workId,
    actOrEpisodeId: baseSeg.actOrEpisodeId,
    selectedSegmentId: baseSeg.id,
  };
  f.state.sources = {
    works: [],
    divisions: [],
    characters: [],
    promptHistory: null,
    assets: [
      { id: 'img-1', label: '栖霞里黑木大门', type: 'IMAGE', versionIds: ['v-img-1'] },
      { id: 'img-2', label: '鲜红腾退通知书', type: 'IMAGE', versionIds: ['v-img-2'] },
    ],
    assetMeta: {},
  } as unknown as typeof f.state.sources;

  // Pre-seed segment 1 last frame so when switching to segment 2 we can test 沿用上段尾帧
  setSegmentFrame(baseSeg.projectId, baseSeg.actOrEpisodeId, baseSeg.id, 'last', {
    assetId: 'img-2',
    assetVersionId: 'v-img-2',
    label: '鲜红腾退通知书',
    updatedAt: '2026-11-25T05:00:00Z',
  });

  (f.store as { api?: unknown; scope?: () => unknown }).api = {
    ...fake.api,
    portfolio: {
      ...fake.portfolio,
      MEDIA: vi.fn(async ({ assetId }: { assetId: string }) => ({
        mimeType: 'image/png',
        data: Buffer.from(`fake-${assetId}`).toString('base64'),
      })),
    },
  };
  (f.store as { scope?: () => unknown }).scope = () => ({
    projectId: baseSeg.projectId,
    sessionId: 'sess-frames',
    workId: baseSeg.workId,
    actOrEpisodeId: baseSeg.actOrEpisodeId,
    segmentId: baseSeg.id,
  });

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  expect(document.querySelector('[data-od-id="pf-segment-frames"]')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-frame-slot-first"]')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-frame-slot-last"]')).not.toBeNull();

  // Open picker for first frame & pick img-1
  const pickFirst = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-pick-first"]');
  expect(pickFirst).not.toBeNull();
  await act(async () => pickFirst!.click());
  await settle();

  const modal = document.querySelector('[data-od-id="pf-frame-picker-modal"]');
  expect(modal).not.toBeNull();
  expect(modal!.textContent).toContain('本段已关联素材（1）');

  const item1 = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-pick-item-img-1"]');
  expect(item1).not.toBeNull();
  await act(async () => item1!.click());
  await settle();

  expect(document.querySelector('[data-od-id="pf-frame-picker-modal"]')).toBeNull();
  expect(document.querySelector('[data-od-id="pf-frame-slot-first"]')?.textContent).toContain('栖霞里黑木大门');
  expect(loadSceneSegmentFrames(baseSeg.projectId, baseSeg.actOrEpisodeId)[baseSeg.id]?.first?.assetId).toBe(
    'img-1',
  );

  // Swap first and last frames
  const swapBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-swap"]');
  expect(swapBtn).not.toBeNull();
  await act(async () => swapBtn!.click());
  await settle();

  const swappedPair = loadSceneSegmentFrames(baseSeg.projectId, baseSeg.actOrEpisodeId)[baseSeg.id];
  expect(swappedPair?.first?.assetId).toBe('img-2');
  expect(swappedPair?.last?.assetId).toBe('img-1');

  // Switch to segment 2 and inherit segment 1's last frame (img-1)
  f.state.navigation = { ...f.state.navigation!, selectedSegmentId: seg2Id };
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={{ ...f.state }} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  const inheritBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-inherit-prev"]');
  expect(inheritBtn).not.toBeNull();
  await act(async () => inheritBtn!.click());
  await settle();

  expect(loadSceneSegmentFrames(baseSeg.projectId, baseSeg.actOrEpisodeId)[seg2Id]?.first?.assetId).toBe(
    'img-1',
  );

  // Clear first frame on segment 2
  const clearBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-clear-first"]');
  expect(clearBtn).not.toBeNull();
  await act(async () => clearBtn!.click());
  await settle();

  expect(loadSceneSegmentFrames(baseSeg.projectId, baseSeg.actOrEpisodeId)[seg2Id]).toBeUndefined();
});

it('hides behavior button when segment has no relevant characters, and shows 插入特征行为 inside edit mode when bound', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = portfolioUiFixture();
  const fake = createFakePortfolioApi();
  const seg = f.state.production!.state.segments[0]!;
  seg.plannedCharacters = [];
  f.state.project = { projectId: seg.projectId, readOnly: false } as unknown as typeof f.state.project;
  f.state.navigation = {
    ...f.state.navigation!,
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    selectedSegmentId: seg.id,
  };
  f.state.segmentView = {
    prompt: {
      segmentId: seg.id,
      bindings: [
        {
          binding: { id: 'pb-seg1', promptVersionId: 'pver_seg1' },
          adopted: true,
          version: {
            prompt: '街道办干事走近黑木大门贴通知书。',
            version: 1,
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof f.state.segmentView;

  const meta = withCharacterBehaviors(null, [
    {
      id: 'beh-fan',
      kind: 'HABIT_ACTION',
      name: '摇蒲扇踱步',
      triggers: ['摇蒲扇'],
      videoPrompt: '左手摇蒲扇，右手扶钥匙串',
    },
  ]);

  Object.assign(window, {
    hairuiboAPI: {
      ...fake.api,
      listCharactersByProject: async () => ({
        characters: [
          {
            id: 'char-zhou',
            collectionId: 'col-1',
            name: '周建国',
            defaultStateId: 'st-zhou',
            archiveStatus: 'ACTIVE',
          },
        ],
      }),
      listCharacterStates: async () => ({
        states: [{ id: 'st-zhou', characterId: 'char-zhou', name: '默认状态', metadata: meta }],
      }),
    },
  });

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  // Read mode on Segment 1: no 展开特征行为 / 插入特征行为
  expect(document.querySelector('[data-od-id="pf-expand-behavior-pb-seg1"]')).toBeNull();
  expect(host.textContent).not.toContain('展开特征行为');

  // Enter edit mode on Segment 1: still hidden because segment has no bound/planned/matched character
  const editBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-edit-prompt-pb-seg1"]');
  expect(editBtn).not.toBeNull();
  await act(async () => editBtn!.click());
  await settle();

  expect(document.querySelector('[data-od-id="pf-expand-behavior-pb-seg1"]')).toBeNull();

  // Now bind 周建国 to the segment -> read mode stays clean, edit mode reveals 插入特征行为
  const cancelBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-cancel-prompt-pb-seg1"]');
  await act(async () => cancelBtn!.click());
  await settle();

  f.state.segmentView = {
    ...f.state.segmentView!,
    characters: [
      {
        binding: { characterId: 'char-zhou' },
        snapshot: { name: '周建国' },
      },
    ],
  } as unknown as typeof f.state.segmentView;

  await act(async () =>
    root?.render(<PortfolioPromptPanel state={{ ...f.state }} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  // Still hidden in read mode
  expect(document.querySelector('[data-od-id="pf-expand-behavior-pb-seg1"]')).toBeNull();

  // Click 编辑提示词 -> 插入特征行为 appears in edit mode
  await act(async () => document.querySelector<HTMLButtonElement>('[data-od-id="pf-edit-prompt-pb-seg1"]')?.click());
  await settle();

  const insertBehBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-expand-behavior-pb-seg1"]');
  expect(insertBehBtn).not.toBeNull();
  expect(insertBehBtn!.textContent).toBe('插入特征行为');
});

it('edits single-card prompts in-place inside .pf-final-wrap with a single toolbar row and Escape cancel', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  f.state.project = { projectId: seg.projectId, readOnly: false } as unknown as typeof f.state.project;
  f.state.navigation = {
    ...f.state.navigation!,
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    selectedSegmentId: seg.id,
  };
  f.state.segmentView = {
    prompt: {
      segmentId: seg.id,
      bindings: [
        {
          binding: { id: 'pb-inline', promptVersionId: 'pver_inline' },
          adopted: true,
          version: {
            prompt: '雨后青石板老街长镜头。',
            version: 1,
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof f.state.segmentView;

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  expect(document.querySelector('[data-od-id="pf-output-surface"] pre.pf-prompt-box')).not.toBeNull();
  const editBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-edit-prompt-pb-inline"]');
  expect(editBtn).not.toBeNull();
  await act(async () => editBtn!.click());
  await settle();

  // Replaced <pre> in-place inside .pf-output-surface > .pf-final-wrap without duplicate action bars
  const textarea = document.querySelector<HTMLTextAreaElement>(
    '[data-od-id="pf-output-surface"] [data-od-id="pf-prompt-box"] textarea.pf-prompt-box.pf-prompt-edit-area.is-main-editing',
  );
  expect(textarea).not.toBeNull();
  expect(document.querySelector('.pf-prompt-editor-actions')).toBeNull();
  expect(document.querySelector('[data-od-id="pf-edit-prompt-pb-inline"]')).toBeNull();

  const toolsBar = document.querySelector('.pf-prompt-main-single .pf-prompt-tools');
  expect(toolsBar).not.toBeNull();
  expect(toolsBar!.querySelector('[data-od-id="pf-save-prompt-pb-inline"]')?.textContent).toBe('保存修改');
  expect(toolsBar!.querySelector('[data-od-id="pf-cancel-prompt-pb-inline"]')?.textContent).toBe('取消');

  // Press Escape -> restores read mode
  await act(async () => Simulate.keyDown(textarea!, { key: 'Escape' }));
  await settle();

  expect(document.querySelector('[data-od-id="pf-output-surface"] pre.pf-prompt-box')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-edit-prompt-pb-inline"]')).not.toBeNull();
});

it('parses aspect ratios, resolves work defaults, migrates legacy presets, and persists 21:9 / 16:9', () => {
  expect(parseAspectRatioValue('21:9')).toEqual({
    cssRatio: '21 / 9',
    numeric: 21 / 9,
    label: '21:9',
  });
  expect(parseAspectRatioValue('2.39：1')?.cssRatio).toBe('2.39 / 1');
  expect(parseAspectRatioValue('9/16')?.numeric).toBeCloseTo(9 / 16, 6);
  expect(parseAspectRatioValue('10:1')).toBeNull();
  expect(parseAspectRatioValue('bad')).toBeNull();

  expect(resolveWorkDefaultAspectRatio('MOVIE').label).toBe('21:9');
  expect(resolveWorkDefaultAspectRatio('SHORT_DRAMA').label).toBe('16:9');
  expect(resolveWorkDefaultAspectRatio('MOVIE', '2.39:1').label).toBe('21:9');
  expect(resolveWorkDefaultAspectRatio('MOVIE', '16:9').label).toBe('16:9');

  expect(loadWorkFrameAspect('p-ar', 'w-ar')).toEqual({ preset: '21:9' });
  expect(loadWorkFrameAspect('p-ar', 'w-ar', '16:9')).toEqual({ preset: '16:9' });

  saveWorkFrameAspect('p-ar', 'w-ar', { preset: '16:9' });
  expect(loadWorkFrameAspect('p-ar', 'w-ar')).toEqual({ preset: '16:9' });

  // Migrate legacy stored presets cleanly back to valid defaults or 21:9.
  for (const legacy of [
    { preset: 'CUSTOM', customRatio: '2.35:1' },
    { preset: '9:16' },
    { preset: 'NATURAL' },
    { preset: 'AUTO' },
  ]) {
    window.localStorage.setItem('hairuibo.portfolio.frameAspect.v1.p-ar.w-legacy', JSON.stringify(legacy));
    expect(loadWorkFrameAspect('p-ar', 'w-legacy', '16:9')).toEqual({ preset: '16:9' });
  }
  window.localStorage.setItem(
    'hairuibo.portfolio.frameAspect.v1.p-ar.w-legacy',
    JSON.stringify({ preset: '2.39:1' }),
  );
  expect(loadWorkFrameAspect('p-ar', 'w-legacy', '16:9')).toEqual({ preset: '21:9' });
});

it('restricts 首尾帧画面 aspect ratio toggle to 21:9 and 16:9 with locked fixed frame stage metadata', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  f.state.production!.state.works[0]!.kind = 'MOVIE';
  f.state.project = { projectId: seg.projectId, readOnly: false } as unknown as typeof f.state.project;
  f.state.navigation = {
    ...f.state.navigation!,
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    selectedSegmentId: seg.id,
  };

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  const framesSec = document.querySelector<HTMLElement>('[data-od-id="pf-segment-frames"]');
  expect(framesSec).not.toBeNull();
  expect(framesSec!.style.getPropertyValue('--pf-frame-ar')).toBe('21 / 9');
  expect(Number(framesSec!.style.getPropertyValue('--pf-frame-ar-num'))).toBeCloseTo(21 / 9, 5);
  expect(framesSec!.getAttribute('data-frame-orientation')).toBe('landscape');
  expect(framesSec!.getAttribute('data-frame-ratio-mode')).toBe('fixed');
  expect(framesSec!.getAttribute('data-frame-ratio')).toBe('21:9');

  expect(document.querySelector('[data-od-id="pf-frame-aspect-select"]')).toBeNull();
  expect(document.querySelector('[data-od-id="pf-frame-aspect-custom"]')).toBeNull();

  const toggleGroup = document.querySelector<HTMLElement>('[data-od-id="pf-frame-aspect-toggle"]');
  expect(toggleGroup).not.toBeNull();
  const btn21 = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-aspect-21-9"]')!;
  const btn16 = document.querySelector<HTMLButtonElement>('[data-od-id="pf-frame-aspect-16-9"]')!;
  expect(btn21.getAttribute('aria-pressed')).toBe('true');
  expect(btn16.getAttribute('aria-pressed')).toBe('false');

  // Switch to 16:9
  await act(async () => btn16.click());
  await settle();

  expect(framesSec!.style.getPropertyValue('--pf-frame-ar')).toBe('16 / 9');
  expect(Number(framesSec!.style.getPropertyValue('--pf-frame-ar-num'))).toBeCloseTo(16 / 9, 5);
  expect(framesSec!.getAttribute('data-frame-ratio')).toBe('16:9');
  expect(btn16.getAttribute('aria-pressed')).toBe('true');
  expect(btn21.getAttribute('aria-pressed')).toBe('false');
  expect(loadWorkFrameAspect(seg.projectId, seg.workId)).toEqual({ preset: '16:9' });

  // Switch back to 21:9
  await act(async () => btn21.click());
  await settle();

  expect(framesSec!.style.getPropertyValue('--pf-frame-ar')).toBe('21 / 9');
  expect(btn21.getAttribute('aria-pressed')).toBe('true');
  expect(loadWorkFrameAspect(seg.projectId, seg.workId)).toEqual({ preset: '21:9' });
});
