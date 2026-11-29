/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PortfolioProductionView } from './portfolio-production-view';
import { PortfolioTimeline } from './portfolio-timeline';
import { PortfolioPromptSaveDialog } from './portfolio-prompt-save';
import { portfolioUiFixture } from './portfolio-test-fixture';
import { byText, settle } from '../testing/dom-helpers';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const roots: ReturnType<typeof createRoot>[] = [];
function container(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
}
async function render(el: React.ReactElement): Promise<HTMLDivElement> {
  const target = container();
  const root = createRoot(target);
  roots.push(root);
  await act(async () => {
    root.render(el);
  });
  return target;
}

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('PortfolioProductionView offers remove-segment and reset-segment actions from the trash button', async () => {
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  const dom = await render(
    <PortfolioProductionView state={f.state} store={f.store} onOpenPrompt={() => {}} sceneMode />,
  );

  const trash = dom.querySelector<HTMLButtonElement>('[aria-label="删除当前段"]');
  expect(trash).not.toBeNull();
  await act(async () => trash!.click());

  expect(document.querySelector('[data-od-id="pf-delete-segment-dialog"]')).not.toBeNull();
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-od-id="pf-remove-segment-confirm"]')?.click();
  });
  await settle();

  expect(f.mutate).toHaveBeenCalledWith({
    action: 'remove-segment',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    segmentId: seg.id,
    confirmArchive: true,
  });
});

it('PortfolioTimeline sceneMode houses prompt-segmentation link, asset-sync, remove and clear in the more menu without mechanical H3 alignment', async () => {
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  const onOpenPrompt = vi.fn();
  const dom = await render(
    <PortfolioTimeline state={f.state} store={f.store} sceneMode onOpenPrompt={onOpenPrompt} />,
  );

  // Cluttered top-bar buttons/badges and mechanical H3 alignment were removed.
  expect(dom.querySelector('[data-od-id="pf-align-h3-duration"]')).toBeNull();
  expect(dom.querySelector('[data-od-id="pf-sync-scene-assets"]')).toBeNull();
  expect(dom.querySelector('[data-od-id="pf-toolbar-remove-segment"]')).toBeNull();
  expect(dom.querySelector('[data-od-id="pf-toolbar-clear-segments"]')).toBeNull();
  expect(dom.querySelector('[data-od-id="pf-scene-status-pill"]')).not.toBeNull();

  const moreBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-timeline-more-btn"]');
  expect(moreBtn).not.toBeNull();
  await act(async () => moreBtn!.click());

  expect(dom.querySelector('[data-od-id="pf-menu-align-duration"]')).toBeNull();
  const promptEntryBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-menu-open-prompt"]');
  expect(promptEntryBtn).not.toBeNull();
  await act(async () => promptEntryBtn!.click());
  expect(onOpenPrompt).toHaveBeenCalledTimes(1);

  await act(async () => moreBtn!.click());
  const clearBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-menu-clear-segments"]');
  expect(clearBtn).not.toBeNull();
  await act(async () => clearBtn!.click());

  const modal = dom.querySelector('.pf-modal');
  expect(modal).not.toBeNull();
  const confirmBtn = byText(modal!, 'button', '清空全部段') as HTMLButtonElement | null;
  expect(confirmBtn).not.toBeNull();
  await act(async () => confirmBtn!.click());
  await settle();

  expect(f.mutate).toHaveBeenCalledWith({
    action: 'clear-scene-segments',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    confirmArchive: true,
  });

  // Render cleared state (timeline remains at 0 duration, 0 active segments/nodes).
  const cleared = portfolioUiFixture();
  for (const n of cleared.state.production!.state.nodes) n.state = 'ARCHIVED';
  for (const s of cleared.state.production!.state.segments) s.state = 'ARCHIVED';
  cleared.state.production!.state.timelines[0]!.totalDurationSeconds = 0;
  cleared.state.navigation!.selectedSegmentId = null;

  const emptyDom = await render(<PortfolioTimeline state={cleared.state} store={cleared.store} sceneMode />);
  expect(emptyDom.querySelector('[data-od-id="pf-timeline-empty"]')).not.toBeNull();
  expect(emptyDom.querySelector('[aria-label="创建首段"]')).not.toBeNull();
  expect(emptyDom.querySelector('[data-od-id="pf-menu-clear-segments"]')).toBeNull();
});

it('PortfolioPromptSaveDialog enables saving a generated result directly into an empty 0-segment scene', async () => {
  const f = portfolioUiFixture();
  const business = f.state.production!.state;
  const work = business.works[0]!;
  const actDiv = business.divisions[0]!;
  const sceneId = crypto.randomUUID();
  business.divisions.push({
    id: sceneId,
    projectId: business.projectId,
    workId: work.id,
    kind: 'SCENE',
    parentActId: actDiv.id,
  });
  const scene = business.divisions.find((d) => d.id === sceneId)!;
  // Archive all segments so the scene has 0 active segments.
  for (const n of business.nodes) n.state = 'ARCHIVED';
  for (const s of business.segments) s.state = 'ARCHIVED';
  business.timelines[0]!.totalDurationSeconds = 0;
  f.state.sources = {
    works: [{ id: work.id, title: '长街灯火', sourceGap: false }],
    divisions: [
      { id: actDiv.id, workId: work.id, title: '第一幕', sourceGap: false },
      { id: scene.id, workId: work.id, title: '第1场', sourceGap: false },
    ],
    characters: [],
    assets: [],
    promptHistory: null,
  };

  Object.assign(window, {
    hairuiboAPI: {
      getCurrentProjectContext: vi.fn(async () => f.state.project),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      listCharactersByProject: vi.fn(async () => ({ characters: [] })),
      listCharacterStates: vi.fn(async () => ({ states: [] })),
      promptWorkspace: {
        MODEL_OPTIONS: vi.fn(async () => null),
      },
      portfolio: {
        LOAD: vi.fn(async () => ({
          production: f.state.production,
          sources: f.state.sources,
        })),
        PREFERENCE_GET: vi.fn(async () => 'TOP'),
        WORKSPACE_LOAD: vi.fn(async () => null),
        WORKSPACE_SAVE: vi.fn(async () => ({ revision: 1, state: f.state.navigation })),
        MUTATE: vi.fn(async () => {
          const next = structuredClone(f.state.production!);
          const tlId = next.state.timelines[0]!.id;
          const n0 = {
            id: crypto.randomUUID(),
            projectId: business.projectId,
            workId: work.id,
            actOrEpisodeId: scene.id,
            timelineId: tlId,
            order: 0,
            timeSeconds: 0,
            label: '开始',
            state: 'ACTIVE' as const,
          };
          const n1 = {
            ...n0,
            id: crypto.randomUUID(),
            order: 1,
            timeSeconds: 15,
            label: '节点2',
          };
          next.state.nodes.push(n0, n1);
          const createdSeg = {
            id: crypto.randomUUID(),
            projectId: business.projectId,
            workId: work.id,
            actOrEpisodeId: scene.id,
            timelineId: tlId,
            startNodeId: n0.id,
            endNodeId: n1.id,
            order: 0,
            durationSeconds: 15,
            sourceRevision: 1,
            state: 'ACTIVE' as const,
          };
          next.state.segments.push(createdSeg);
          next.state.promptBindings.push({
            id: crypto.randomUUID(),
            projectId: business.projectId,
            workId: work.id,
            actOrEpisodeId: scene.id,
            segmentId: createdSeg.id,
            promptVariantId: 'pv-1',
            promptVersionId: 'pver-1',
            stale: false,
            needsRegeneration: false,
            provenance: {
              sourceId: 'src-1',
              sourceRevision: 'res-1',
              createdAt: new Date().toISOString(),
              confirmed: true,
            },
          });
          next.revision += 1;
          return next;
        }),
      },
    },
  });

  await render(
    <PortfolioPromptSaveDialog
      projectId={business.projectId}
      versionId="pver-1"
      focusWorkId={work.id}
      initialDivisionId={scene.id}
      generatedResult={{
        resultId: 'res-1',
        versionIds: ['pver-1'],
        durationSeconds: 15,
        targetSegmentCount: 1,
      }}
      onClose={() => {}}
    />,
  );
  await settle();

  const dialog = document.querySelector('[data-od-id="prompt-save-dialog"]');
  expect(dialog?.textContent).toContain('自动按本次结果对齐创建 1 个制作段');
  const saveBtn = byText(document, 'button', '保存并查看') as HTMLButtonElement | null;
  expect(saveBtn).not.toBeNull();
  expect(saveBtn?.disabled).toBe(false);
});

it('PortfolioPromptSaveDialog performs in-place update when segments match and requires opt-in before appending on mismatch', async () => {
  const f = portfolioUiFixture();
  const business = f.state.production!.state;
  const work = business.works[0]!;
  const actDiv = business.divisions[0]!;
  const sceneId = crypto.randomUUID();
  business.divisions.push({
    id: sceneId,
    projectId: business.projectId,
    workId: work.id,
    kind: 'SCENE',
    parentActId: actDiv.id,
  });
  const tlId = crypto.randomUUID();
  const n0 = crypto.randomUUID();
  const n1 = crypto.randomUUID();
  const segId = crypto.randomUUID();
  business.timelines.push({
    id: tlId,
    projectId: business.projectId,
    workId: work.id,
    actOrEpisodeId: sceneId,
    totalDurationSeconds: 15,
    displayScale: 1,
  });
  business.nodes.push(
    { id: n0, projectId: business.projectId, workId: work.id, actOrEpisodeId: sceneId, timelineId: tlId, order: 0, timeSeconds: 0, label: '开始', state: 'ACTIVE' },
    { id: n1, projectId: business.projectId, workId: work.id, actOrEpisodeId: sceneId, timelineId: tlId, order: 1, timeSeconds: 15, label: 'N1', state: 'ACTIVE' },
  );
  business.segments.push({
    id: segId,
    projectId: business.projectId,
    workId: work.id,
    actOrEpisodeId: sceneId,
    timelineId: tlId,
    startNodeId: n0,
    endNodeId: n1,
    order: 0,
    durationSeconds: 15,
    sourceRevision: 1,
    state: 'ACTIVE',
    adoptedPromptBindingId: 'pb-existing',
  });
  business.promptBindings.push({
    id: 'pb-existing',
    projectId: business.projectId,
    workId: work.id,
    actOrEpisodeId: sceneId,
    segmentId: segId,
    promptVariantId: 'pv-1',
    promptVersionId: 'pver-1',
    stale: false,
    needsRegeneration: false,
    provenance: { sourceId: 'src-1', sourceRevision: 'res-1', createdAt: new Date().toISOString(), confirmed: true },
  });

  const mutateSpy = vi.fn(async () => ({ revision: 2, state: business }));
  Object.assign(window, {
    hairuiboAPI: {
      listCharactersByProject: vi.fn(async () => ({ characters: [] })),
      listCharacterStates: vi.fn(async () => ({ states: [] })),
      getCurrentProjectContext: vi.fn(async () => f.state.project),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      promptWorkspace: {
        MODEL_OPTIONS: vi.fn(async () => null),
      },
      portfolio: {
        LOAD: vi.fn(async () => ({
          production: { revision: 1, state: business },
          sources: {
            works: [{ id: work.id, title: '长街灯火', sourceGap: false }],
            divisions: [{ id: sceneId, workId: work.id, title: '第1场', sourceGap: false }],
            characters: [],
            assets: [],
            promptHistory: {
              core: { versions: [{ id: 'pver-2', prompt: 'V2 新提示词' }] },
              origins: {},
            },
          },
        })),
        PREFERENCE_GET: vi.fn(async () => 'TOP'),
        WORKSPACE_LOAD: vi.fn(async () => null),
        WORKSPACE_SAVE: vi.fn(async () => ({ revision: 1, state: {} })),
        MUTATE: mutateSpy,
      },
    },
  });

  // Matching layout -> in-place update-existing without duplicate segments.
  await render(
    <PortfolioPromptSaveDialog
      projectId={business.projectId}
      versionId="pver-2"
      focusWorkId={work.id}
      initialDivisionId={sceneId}
      generatedResult={{
        resultId: 'res-2',
        versionIds: ['pver-2'],
        durationSeconds: 15,
        targetSegmentCount: 1,
        segmentDurations: [15],
      }}
      onClose={() => {}}
    />,
  );
  await settle();
  expect(document.querySelector('[data-od-id="prompt-save-dialog"]')?.textContent).toContain(
    '不重复建段',
  );
  const saveMatchBtn = byText(document, 'button', '保存并查看') as HTMLButtonElement | null;
  expect(saveMatchBtn?.disabled).toBe(false);
  await act(async () => saveMatchBtn!.click());
  await settle();
  expect(mutateSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({ action: 'fill-prompts', mode: 'update-existing' }),
    }),
  );

  // Clean up first dialog before rendering mismatch scenario.
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mutateSpy.mockClear();

  // Mismatched layout ([10, 12] vs [15]) -> disabled until user picks overwrite or append.
  await render(
    <PortfolioPromptSaveDialog
      projectId={business.projectId}
      versionId="pver-2"
      focusWorkId={work.id}
      initialDivisionId={sceneId}
      generatedResult={{
        resultId: 'res-3',
        versionIds: ['pver-2', 'pver-3'],
        durationSeconds: 22,
        targetSegmentCount: 2,
        segmentDurations: [10, 12],
      }}
      onClose={() => {}}
    />,
  );
  await settle();
  const saveMismatchBtn = byText(document, 'button', '保存并查看') as HTMLButtonElement | null;
  expect(saveMismatchBtn?.disabled).toBe(true);
  const overwriteRadio = document.querySelector<HTMLInputElement>(
    '[data-od-id="prompt-save-allow-overwrite"]',
  );
  expect(overwriteRadio).not.toBeNull();
  await act(async () => {
    overwriteRadio!.click();
  });
  await settle();
  expect(saveMismatchBtn?.disabled).toBe(false);
  await act(async () => saveMismatchBtn!.click());
  await settle();
  expect(mutateSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({ action: 'fill-prompts', mode: 'overwrite' }),
    }),
  );

  mutateSpy.mockClear();
  const appendRadio = document.querySelector<HTMLInputElement>('[data-od-id="prompt-save-allow-append"]');
  expect(appendRadio).not.toBeNull();
  await act(async () => {
    appendRadio!.click();
  });
  await settle();
  await act(async () => saveMismatchBtn!.click());
  await settle();
  expect(mutateSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({ action: 'fill-prompts', mode: 'append' }),
    }),
  );
});

it('PortfolioTimeline shows snapshot rollback button and dispatches restore-scene-snapshot', async () => {
  const f = portfolioUiFixture();
  const prod = f.state.production!.state;
  const seg = prod.segments[0]!;
  const snapId = '77777777-7777-4777-8777-777777777777';
  prod.sceneSnapshots = [
    {
      id: snapId,
      projectId: prod.projectId,
      workId: seg.workId,
      actOrEpisodeId: seg.actOrEpisodeId,
      timelineId: seg.timelineId,
      createdAt: '2026-11-23T09:10:00.000Z',
      reason: '覆盖生成前自动备份',
      totalDurationSeconds: 18,
      nodes: prod.nodes.map((n) => ({
        id: n.id,
        order: n.order,
        timeSeconds: n.timeSeconds,
        label: n.label,
      })),
      segments: [
        { id: seg.id, order: seg.order, durationSeconds: seg.durationSeconds },
      ],
    },
  ];

  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const rollbackBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-scene-snapshots-btn"]');
  expect(rollbackBtn?.textContent).toContain('历史版本 (1)');
  await act(async () => rollbackBtn!.click());

  const dialog = document.querySelector('[data-od-id="pf-scene-snapshots-dialog"]');
  expect(dialog?.textContent).toContain('覆盖生成前自动备份');
  const restoreBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-restore-snapshot-btn"]');
  expect(restoreBtn).not.toBeNull();
  await act(async () => restoreBtn!.click());
  await settle();

  expect(f.mutate).toHaveBeenCalledWith({
    action: 'restore-scene-snapshot',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    snapshotId: snapId,
  });

  await act(async () => rollbackBtn!.click());
  const confirmSpy = vi.fn(() => false);
  vi.stubGlobal('confirm', confirmSpy);
  const deleteSnapBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-delete-snapshot-btn"]');
  expect(deleteSnapBtn).not.toBeNull();
  await act(async () => deleteSnapBtn!.click());
  await settle();
  expect(confirmSpy).not.toHaveBeenCalled();

  const confirmBar = document.querySelector('[data-od-id="pf-delete-snapshot-confirm-bar"]');
  expect(confirmBar?.textContent).toContain('确认永久删除这条快照');
  const cancelBtn = [...confirmBar!.querySelectorAll<HTMLButtonElement>('button')].find(
    (btn) => btn.textContent === '取消',
  );
  await act(async () => cancelBtn!.click());
  expect(document.querySelector('[data-od-id="pf-delete-snapshot-confirm-bar"]')).toBeNull();

  await act(async () => deleteSnapBtn!.click());
  const confirmDeleteBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-delete-snapshot-confirm"]');
  expect(confirmDeleteBtn).not.toBeNull();
  await act(async () => confirmDeleteBtn!.click());
  await settle();
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'delete-scene-snapshot',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    snapshotId: snapId,
  });
});

it('PortfolioTimeline collapses long snapshot durations and supports deleting all snapshots', async () => {
  const f = portfolioUiFixture();
  const prod = f.state.production!.state;
  const seg = prod.segments[0]!;
  const snap1 = '77777777-7777-4777-8777-777777777771';
  const snap2 = '77777777-7777-4777-8777-777777777772';
  const nodeSnapshots = prod.nodes.map((n) => ({
    id: n.id,
    order: n.order,
    timeSeconds: n.timeSeconds,
    label: n.label,
  }));
  const twelveSegs = Array.from({ length: 12 }, (_, idx) => ({
    id: `seg-dummy-${idx}`,
    order: idx,
    durationSeconds: 10 + (idx % 3),
  }));
  prod.sceneSnapshots = [
    {
      id: snap1,
      projectId: prod.projectId,
      workId: seg.workId,
      actOrEpisodeId: seg.actOrEpisodeId,
      timelineId: seg.timelineId,
      createdAt: '2026-11-23T05:26:00.000Z',
      reason: '剧本重新生成覆盖前自动备份',
      totalDurationSeconds: 132,
      nodes: nodeSnapshots,
      segments: twelveSegs,
    },
    {
      id: snap2,
      projectId: prod.projectId,
      workId: seg.workId,
      actOrEpisodeId: seg.actOrEpisodeId,
      timelineId: seg.timelineId,
      createdAt: '2026-11-23T06:45:00.000Z',
      reason: '清空前自动备份',
      totalDurationSeconds: 20,
      nodes: nodeSnapshots,
      segments: [{ id: seg.id, order: seg.order, durationSeconds: seg.durationSeconds }],
    },
  ];

  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const rollbackBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-scene-snapshots-btn"]');
  expect(rollbackBtn?.textContent).toContain('历史版本 (2)');
  await act(async () => rollbackBtn!.click());

  const dialog = document.querySelector('[data-od-id="pf-scene-snapshots-dialog"]')!;
  expect(dialog.querySelectorAll('.pf-snapshot-dur-details')).toHaveLength(1);
  expect(dialog.querySelector('.pf-snapshot-dur-details summary')?.textContent).toContain(
    '查看全部 12 段时长分布',
  );

  const deleteAllBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-delete-all-snapshots-btn"]');
  expect(deleteAllBtn).not.toBeNull();
  await act(async () => deleteAllBtn!.click());
  const confirmAllBtn = document.querySelector<HTMLButtonElement>(
    '[data-od-id="pf-delete-all-snapshots-confirm"]',
  );
  expect(confirmAllBtn).not.toBeNull();
  await act(async () => confirmAllBtn!.click());
  await settle();

  expect(f.mutate).toHaveBeenCalledTimes(2);
  expect(f.mutate).toHaveBeenNthCalledWith(1, {
    action: 'delete-scene-snapshot',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    snapshotId: snap2,
  });
  expect(f.mutate).toHaveBeenNthCalledWith(2, {
    action: 'delete-scene-snapshot',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    snapshotId: snap1,
  });
});

it('PortfolioPromptPanel regenerates a single segment in-place without leaving Portfolio', async () => {
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  const generateSpy = vi.fn(async () => ({
    revision: 2,
    state: {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId: seg.workId, characters: [], assets: [] },
      input: { kind: 'NATURAL_LANGUAGE', text: '' },
      controls: {},
      director: {
        resultId: 'res-single-1',
        portfolioFill: { workId: seg.workId, actOrEpisodeId: seg.actOrEpisodeId, targets: [{ segmentId: seg.id }] },
        planning: { directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }] }] } } },
      },
      history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    },
  }));
  const compileSpy = vi.fn(async () => ({
    revision: 3,
    state: {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      director: {
        resultId: 'res-single-1',
        planning: { directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }] }] } } },
      },
      history: {
        core: {
          versions: [{ id: 'pver_regen_1', shotId: 'shot-1', prompt: '新生成的雨夜细节' }],
          descriptors: [],
        },
        origins: { pver_regen_1: { resultId: 'res-single-1' } },
        needsRegeneration: false,
      },
    },
  }));
  Object.assign(window, {
    hairuiboAPI: {
      listCharactersByProject: vi.fn(async () => ({ characters: [] })),
      listCharacterStates: vi.fn(async () => ({ states: [] })),
      promptWorkspace: {
        LOAD: vi.fn(async () => ({
          revision: 1,
          state: {
            configuration: {
              professionalLevel: 'director',
              tokenMode: 'balanced',
              generationMode: 't2v',
              targetModel: 'minimax_h3',
              modelVersion: 'h3',
              outputMode: 'hairuibo_native_h3',
            },
            selection: { characters: [], assets: [] },
            controls: {},
            history: { core: { versions: [], descriptors: [] }, origins: {} },
          },
        })),
        MODEL_OPTIONS: vi.fn(async () => ({
          planning: [{ id: 'api-plan-1', providerId: 'p', label: 'API', available: true }],
          targets: [],
        })),
        GENERATE: generateSpy,
        COMPILE: compileSpy,
      },
    },
  });

  const dom = await render(
    <PortfolioTimeline state={f.state} store={f.store} sceneMode onOpenPrompt={() => {}} />,
  );
  await settle();
  const moreBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-timeline-more-btn"]');
  expect(moreBtn).not.toBeNull();
  await act(async () => moreBtn!.click());
  const regenBtn = dom.querySelector<HTMLButtonElement>('[data-od-id="pf-menu-regenerate-segment"]');
  expect(regenBtn).not.toBeNull();
  await act(async () => regenBtn!.click());

  expect(document.querySelector('[data-od-id="pf-regenerate-segment-dialog"]')).not.toBeNull();
  const confirmBtn = document.querySelector<HTMLButtonElement>(
    '[data-od-id="pf-regenerate-segment-confirm"]',
  );
  await act(async () => confirmBtn!.click());
  await settle();

  expect(generateSpy).toHaveBeenCalledTimes(1);
  expect(compileSpy).toHaveBeenCalledTimes(1);
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'bind-prompt',
      segmentId: seg.id,
      versionId: 'pver_regen_1',
      adopt: true,
    }),
  );
});

it('single-segment regeneration drops off-screen scene characters when plannedCharacters is [] and keeps explicit segment bindings', async () => {
  const f = portfolioUiFixture();
  const seg = f.state.production!.state.segments[0]!;
  seg.plannedCharacters = [];
  f.state.production!.state.characterBindings = [
    {
      id: 'cb-scene-fallback',
      projectId: seg.projectId,
      workId: seg.workId,
      actOrEpisodeId: seg.actOrEpisodeId,
      segmentId: seg.id,
      characterId: 'char-zhou',
      role: '主角',
      usage: '本场出场',
      stateId: 'state-zhou',
      selectedAssetIds: [],
      state: 'ACTIVE',
      provenance: { sourceId: 'scene', sourceRevision: '1', createdAt: '2026-11-23T00:00:00Z', confirmed: true },
    },
  ];
  const generateSpy = vi.fn(async () => ({
    revision: 2,
    state: {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId: seg.workId, characters: [], assets: [] },
      input: { kind: 'NATURAL_LANGUAGE', text: '' },
      controls: {},
      director: {
        resultId: 'res-scoped-1',
        planning: { directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }] }] } } },
      },
      history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    },
  }));
  const compileSpy = vi.fn(async () => ({
    revision: 3,
    state: {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      director: {
        resultId: 'res-scoped-1',
        planning: { directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }] }] } } },
      },
      history: {
        core: {
          versions: [{ id: 'pver_scoped_1', shotId: 'shot-1', prompt: '空镜头老街' }],
          descriptors: [],
        },
        origins: { pver_scoped_1: { resultId: 'res-scoped-1' } },
        needsRegeneration: false,
      },
    },
  }));
  Object.assign(window, {
    hairuiboAPI: {
      listCharactersByProject: vi.fn(async () => ({ characters: [] })),
      listCharacterStates: vi.fn(async () => ({ states: [] })),
      promptWorkspace: {
        LOAD: vi.fn(async () => ({
          revision: 1,
          state: {
            configuration: {
              professionalLevel: 'director',
              tokenMode: 'balanced',
              generationMode: 't2v',
              targetModel: 'minimax_h3',
              modelVersion: 'h3',
              outputMode: 'hairuibo_native_h3',
            },
            selection: {
              characters: [
                { characterId: 'char-zhou', stateId: 'state-zhou' },
                { characterId: 'char-chen', stateId: 'state-chen' },
              ],
              assets: [],
            },
            controls: {},
            history: { core: { versions: [], descriptors: [] }, origins: {} },
          },
        })),
        MODEL_OPTIONS: vi.fn(async () => ({
          planning: [{ id: 'api-plan-1', providerId: 'p', label: 'API', available: true }],
          targets: [],
        })),
        GENERATE: generateSpy,
        COMPILE: compileSpy,
      },
    },
  });

  const dom = await render(
    <PortfolioTimeline state={f.state} store={f.store} sceneMode onOpenPrompt={() => {}} />,
  );
  await settle();
  await act(async () =>
    dom.querySelector<HTMLButtonElement>('[data-od-id="pf-timeline-more-btn"]')!.click(),
  );
  await act(async () =>
    dom.querySelector<HTMLButtonElement>('[data-od-id="pf-menu-regenerate-segment"]')!.click(),
  );
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[data-od-id="pf-regenerate-segment-confirm"]')!.click(),
  );
  await settle();

  expect(generateSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      draft: expect.objectContaining({
        selection: expect.objectContaining({ characters: [] }),
      }),
    }),
  );

  f.state.production!.state.characterBindings.push({
    id: 'cb-explicit-chen',
    projectId: seg.projectId,
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    segmentId: seg.id,
    characterId: 'char-chen',
    role: '主角',
    usage: '剧本出场',
    stateId: 'state-chen-bound',
    selectedAssetIds: [],
    state: 'ACTIVE',
    provenance: { sourceId: 'script', sourceRevision: '1', createdAt: '2026-11-23T00:00:00Z', confirmed: true },
  });
  await act(async () =>
    dom.querySelector<HTMLButtonElement>('[data-od-id="pf-timeline-more-btn"]')!.click(),
  );
  await act(async () =>
    dom.querySelector<HTMLButtonElement>('[data-od-id="pf-menu-regenerate-segment"]')!.click(),
  );
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[data-od-id="pf-regenerate-segment-confirm"]')!.click(),
  );
  await settle();

  expect(generateSpy).toHaveBeenLastCalledWith(
    expect.objectContaining({
      draft: expect.objectContaining({
        selection: expect.objectContaining({
          characters: [{ characterId: 'char-chen', stateId: 'state-chen-bound' }],
        }),
      }),
    }),
  );
});
