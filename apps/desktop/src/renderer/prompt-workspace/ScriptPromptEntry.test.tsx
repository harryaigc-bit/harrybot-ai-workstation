/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { PromptProvider } from './PromptProvider';
import { ScriptPromptEntry } from './ScriptPromptEntry';
import { createFakePromptApi } from './testing/fake-prompt-api';
import { byText, press, selectOption, settle } from '../testing/dom-helpers';
import type { PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment, TimelineNode } from '@hairuibo/portfolio-domain';
import { writePromptSegmentationPrefs } from '../settings/settings-preferences';

function splitH3Durations(total: number, max = 15): number[] {
  const ticks = Math.round(total * 10);
  const maxTicks = Math.round(max * 10);
  const full = Math.floor(ticks / maxTicks);
  const rem = ticks % maxTicks;
  const out = Array.from({ length: full }, () => maxTicks / 10);
  if (rem > 0) out.push(rem / 10);
  return out;
}

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function createIntegratedHarness(options: { initialDuration?: number } = {}) {
  const fake = createFakePromptApi({ planning: true });
  const storyId = '11111111-1111-4111-8111-111111111111';
  const workId = storyId;
  const actId = '22222222-2222-4222-8222-222222222222';
  const scene1Id = '33333333-3333-4333-8333-333333333333';
  const scene2Id = '44444444-4444-4444-8444-444444444444';
  const h1Id = '55555555-5555-4555-8555-555555555555';
  const h2Id = '66666666-6666-4666-8666-666666666666';

  fake.stories.push({ id: storyId, label: '长街灯火' });
  fake.state.selection = { storyId, characters: [], assets: [] };

  let batchSeq = 0;
  let currentResultId = '';
  const versionResultIds = new Map<string, string>();
  const attachOrigins = (v: PromptWorkspaceView): PromptWorkspaceView => {
    for (const ver of fake.versions) {
      const rid = versionResultIds.get(ver.id);
      if (rid) {
        v.state.history.origins[ver.id] = {
          resultId: rid,
          projectId: fake.project.projectId,
          sourceFingerprint: 'fp-1',
          configuration: structuredClone(fake.state.configuration) as never,
        };
      }
    }
    return {
      ...v,
      state: {
        ...v.state,
        ...(currentResultId
          ? {
              director: {
                ...(fake.state.director as Record<string, unknown>),
                resultId: currentResultId,
              } as PromptWorkspaceView['state']['director'],
            }
          : {}),
      },
    };
  };

  const baseGenerate = fake.promptWorkspace.GENERATE;
  fake.promptWorkspace.GENERATE = vi.fn(async (request) => {
    const view = (await baseGenerate(request)) as unknown as PromptWorkspaceView;
    batchSeq += 1;
    currentResultId = `res-${batchSeq}`;
    for (const ver of fake.versions) {
      if (!versionResultIds.has(ver.id)) versionResultIds.set(ver.id, currentResultId);
    }
    fake.state.director = {
      ...(fake.state.director as Record<string, unknown>),
      resultId: currentResultId,
    };
    return attachOrigins(view);
  });

  const baseCompile = fake.promptWorkspace.COMPILE;
  fake.promptWorkspace.COMPILE = vi.fn(async (request) => {
    const view = (await baseCompile(request)) as unknown as PromptWorkspaceView;
    for (const ver of fake.versions) {
      if (!versionResultIds.has(ver.id) && currentResultId) {
        versionResultIds.set(ver.id, currentResultId);
      }
    }
    return attachOrigins(view);
  });

  const baseSave = fake.promptWorkspace.SAVE;
  fake.promptWorkspace.SAVE = vi.fn(async () => {
    const view = (await baseSave()) as unknown as PromptWorkspaceView;
    return attachOrigins(view);
  });

  const baseLoad = fake.promptWorkspace.LOAD;
  fake.promptWorkspace.LOAD = vi.fn(async () => {
    const view = (await baseLoad()) as unknown as PromptWorkspaceView;
    return attachOrigins(view);
  });

  const nodes: TimelineNode[] = [];
  const segments: PortfolioSegment[] = [];
  let portRev = 1;

  const rebuildSceneSegments = (divisionId: string, durations: number[]): void => {
    for (const n of nodes) if (n.actOrEpisodeId === divisionId) n.state = 'ARCHIVED';
    for (const s of segments) if (s.actOrEpisodeId === divisionId) s.state = 'ARCHIVED';
    const tlId = `tl-${divisionId}`;
    let t = 0;
    const startNode: TimelineNode = {
      id: `n-${divisionId}-0-${portRev}`,
      projectId: fake.project.projectId,
      workId,
      actOrEpisodeId: divisionId,
      timelineId: tlId,
      order: 0,
      timeSeconds: 0,
      label: '开始',
      state: 'ACTIVE',
    };
    nodes.push(startNode);
    let prev = startNode;
    durations.forEach((dur, idx) => {
      t = Math.round((t + dur) * 10) / 10;
      const nextNode: TimelineNode = {
        id: `n-${divisionId}-${idx + 1}-${portRev}`,
        projectId: fake.project.projectId,
        workId,
        actOrEpisodeId: divisionId,
        timelineId: tlId,
        order: idx + 1,
        timeSeconds: t,
        label: `节点${idx + 2}`,
        state: 'ACTIVE',
      };
      nodes.push(nextNode);
      segments.push({
        id: `seg-${divisionId}-${idx + 1}-${portRev}`,
        projectId: fake.project.projectId,
        workId,
        actOrEpisodeId: divisionId,
        timelineId: tlId,
        startNodeId: prev.id,
        endNodeId: nextNode.id,
        order: idx,
        durationSeconds: dur,
        sourceRevision: 1,
        state: 'ACTIVE',
        sourceSceneId: divisionId,
      });
      prev = nextNode;
    });
  };

  if (options.initialDuration) {
    rebuildSceneSegments(scene2Id, [options.initialDuration]);
  }

  const promptBindings: { id: string; segmentId: string; promptVersionId: string }[] = [];
  const portfolioApi = {
    LOAD: vi.fn(async () => ({
      production: {
        id: 'prod-1',
        projectId: fake.project.projectId,
        revision: portRev,
        createdAt: '',
        updatedAt: '',
        state: {
          schemaVersion: 'hairuibo-portfolio-production/1',
          projectId: fake.project.projectId,
          works: [{ id: workId, projectId: fake.project.projectId, kind: 'MOVIE' as const }],
          divisions: [
            { id: actId, projectId: fake.project.projectId, workId, kind: 'ACT' as const },
            {
              id: scene1Id,
              projectId: fake.project.projectId,
              workId,
              kind: 'SCENE' as const,
              parentActId: actId,
            },
            {
              id: scene2Id,
              projectId: fake.project.projectId,
              workId,
              kind: 'SCENE' as const,
              parentActId: actId,
            },
          ],
          timelines: [
            ...(segments.some((s) => s.actOrEpisodeId === scene1Id && s.state === 'ACTIVE')
              ? [
                  {
                    id: `tl-${scene1Id}`,
                    projectId: fake.project.projectId,
                    workId,
                    actOrEpisodeId: scene1Id,
                    totalDurationSeconds: segments
                      .filter((s) => s.actOrEpisodeId === scene1Id && s.state === 'ACTIVE')
                      .reduce((a, b) => a + b.durationSeconds, 0),
                    displayScale: 1 as const,
                  },
                ]
              : []),
            ...(segments.some((s) => s.actOrEpisodeId === scene2Id && s.state === 'ACTIVE')
              ? [
                  {
                    id: `tl-${scene2Id}`,
                    projectId: fake.project.projectId,
                    workId,
                    actOrEpisodeId: scene2Id,
                    totalDurationSeconds: segments
                      .filter((s) => s.actOrEpisodeId === scene2Id && s.state === 'ACTIVE')
                      .reduce((a, b) => a + b.durationSeconds, 0),
                    displayScale: 1 as const,
                  },
                ]
              : []),
          ],
          nodes,
          segments,
          promptBindings,
          characterBindings: [],
          shots: [],
          shotPromptBindings: [],
          generationSegments: [],
          packageBindings: [],
          results: [],
        },
      },
      sources: {
        works: [{ id: workId, title: '长街灯火', sourceGap: false }],
        divisions: [
          { id: actId, workId, title: '第一幕', sourceGap: false },
          {
            id: scene1Id,
            workId,
            title: '第1场：暴雨天井',
            sourceGap: false,
            scene: { location: '天井', timeOfDay: '日', summary: null, estimatedDurationSeconds: 480 },
          },
          {
            id: scene2Id,
            workId,
            title: '第2场：修表摊',
            sourceGap: false,
            scene: { location: '修表摊', timeOfDay: '夜', summary: null, estimatedDurationSeconds: 90 },
          },
        ],
        characters: [],
        assets: [],
        promptHistory: {
          core: { versions: fake.versions, descriptors: [] },
          origins: {},
          needsRegeneration: false,
        },
      },
    })),
    MUTATE: vi.fn(async (req: { command: Record<string, unknown> }) => {
      portRev += 1;
      const cmd = req.command;
      if (cmd['action'] === 'align-scene-duration') {
        const durs = splitH3Durations(
          Number(cmd['targetDurationSeconds']),
          Number(cmd['maxSegmentSeconds'] ?? 15),
        );
        rebuildSceneSegments(String(cmd['actOrEpisodeId']), durs);
      }
      return (await portfolioApi.LOAD()).production;
    }),
    WORKSPACE_LOAD: vi.fn(async () => null),
    WORKSPACE_SAVE: vi.fn(async () => ({ revision: 1, state: {} })),
  };

  Object.assign(window, {
    hairuiboAPI: {
      ...fake.api,
      portfolio: portfolioApi,
      listCharactersByProject: vi.fn(async () => ({ characters: [] })),
      listCharacterStates: vi.fn(async () => ({ states: [] })),
      listScriptDocuments: vi.fn(async () => ({
        records: [
          {
            id: 'script-1',
            projectId: fake.project.projectId,
            storyId,
            title: '长街灯火剧本',
            status: 'ACTIVE',
            documentType: 'MAIN',
          },
        ],
      })),
      getScriptDocument: vi.fn(async () => ({
        document: {
          id: 'script-1',
          projectId: fake.project.projectId,
          storyId,
          title: '长街灯火剧本',
          status: 'ACTIVE',
          documentType: 'MAIN',
        },
        references: [],
        blocks: [
          {
            id: h1Id,
            index: 0,
            type: 'SCENE_HEADING',
            sceneId: null,
            text: '第1场 外/内景 栖霞里老街与19号天井 日 预计时长：8分钟',
          },
          { id: 'b1', index: 1, type: 'ACTION', sceneId: null, text: '林知夏仰望雨幕。' },
          {
            id: h2Id,
            index: 2,
            type: 'SCENE_HEADING',
            sceneId: null,
            text: '第2场 内景 老修表摊 夜 预计时长：1分30秒',
          },
          { id: 'b2', index: 3, type: 'ACTION', sceneId: null, text: '陈默低头修表。' },
        ],
      })),
    },
  });

  return { fake, portfolioApi, storyId, scene1Id, scene2Id, h1Id, h2Id, segments, nodes, promptBindings };
}

describe('ScriptPromptEntry streamlined settings-driven flow', () => {
  it('omits manual segment planning UI, updates preview on scene change, and generates directly per settings mode', async () => {
    const h = createIntegratedHarness();
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        <FeedbackProvider>
          <PromptProvider
            project={{ projectId: h.fake.project.projectId, sessionId: 's-1', readOnly: false } as never}
            readOnly={false}
            active
            subRoute=""
            navigate={vi.fn()}
          >
            <ScriptPromptEntry projectId={h.fake.project.projectId} storyId={h.storyId} />
          </PromptProvider>
        </FeedbackProvider>,
      ),
    );
    await settle();

    await press(container.querySelector('[data-od-id="script-to-prompt"]'));
    await settle();

    // No manual segmentation buttons or editors remain inside ScriptPromptEntry.
    expect(document.querySelector('[data-od-id="script-plan-segments-btn"]')).toBeNull();
    expect(document.querySelector('[data-od-id="script-write-portfolio-btn"]')).toBeNull();
    expect(document.querySelector('[data-od-id="script-open-work-planner"]')).toBeNull();
    expect(document.querySelector('[data-od-id="script-segment-plan-row"]')).toBeNull();
    expect(document.querySelector('[aria-label="本场预计时长（秒）"]')).toBeNull();

    expect(document.querySelector('[data-od-id="script-settings-mode-summary"]')?.textContent).toContain(
      '按剧情节拍自动分段',
    );
    const preview1 = document.querySelector<HTMLElement>('[aria-label="剧本预览"]');
    expect(preview1?.textContent).toContain('林知夏仰望雨幕');
    if (preview1) preview1.scrollTop = 120;

    await selectOption(document.querySelector('[aria-label="选择场次"]'), h.h2Id);
    await settle();

    const preview2 = document.querySelector<HTMLElement>('[aria-label="剧本预览"]');
    expect(preview2?.textContent).toContain('陈默低头修表');
    expect(preview2?.scrollTop).toBe(0);

    const genBtn = byText(document, 'button', '生成提示词') as HTMLButtonElement | null;
    expect(genBtn?.disabled).toBe(false);
    await press(genBtn);
    await settle();

    expect(h.fake.promptWorkspace.GENERATE).toHaveBeenCalledTimes(1);
    const sentDraft = h.fake.promptWorkspace.GENERATE.mock.calls[0]?.[0]?.draft as {
      controls?: { targetDuration?: number; segmentationMode?: string; maxSegmentSeconds?: number };
      input?: { kind?: string; sceneHeadingBlockId?: string; portfolioUnit?: { id: string } };
    };
    expect(sentDraft.controls?.segmentationMode).toBe('story_beat');
    expect(sentDraft.controls?.maxSegmentSeconds).toBe(15);
    expect(sentDraft.controls?.targetDuration).toBe(90);
    expect(sentDraft.input?.sceneHeadingBlockId).toBe(h.h2Id);
    expect(sentDraft.input?.portfolioUnit?.id).toBe(h.scene2Id);
  });

  it('offers reuse vs overwrite for existing Portfolio segments and supports single-segment regeneration', async () => {
    writePromptSegmentationPrefs({
      segmentationMode: 'fixed_duration',
      maxSegmentSecondsMode: 'custom',
      customMaxSegmentSeconds: 10,
      existingSegmentPolicy: 'ask',
    });

    const h = createIntegratedHarness();
    const tlId = `tl-${h.scene2Id}`;
    const n0 = '00000000-0000-4000-8000-000000000001';
    const n1 = '00000000-0000-4000-8000-000000000002';
    const n2 = '00000000-0000-4000-8000-000000000003';
    const s1 = '00000000-0000-4000-8000-000000000011';
    const s2 = '00000000-0000-4000-8000-000000000012';
    h.nodes.push(
      { id: n0, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 0, timeSeconds: 0, label: '开始', state: 'ACTIVE' },
      { id: n1, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 1, timeSeconds: 12, label: 'N1', state: 'ACTIVE' },
      { id: n2, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 2, timeSeconds: 25, label: 'N2', state: 'ACTIVE' },
    );
    h.segments.push(
      { id: s1, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, startNodeId: n0, endNodeId: n1, order: 0, durationSeconds: 12, sourceRevision: 1, state: 'ACTIVE', adoptedPromptBindingId: 'pb-1' },
      { id: s2, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, startNodeId: n1, endNodeId: n2, order: 1, durationSeconds: 13, sourceRevision: 1, state: 'ACTIVE' },
    );
    h.promptBindings.push({ id: 'pb-1', segmentId: s1, promptVersionId: 'ver-prev' });

    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        <FeedbackProvider>
          <PromptProvider
            project={{ projectId: h.fake.project.projectId, sessionId: 's-1', readOnly: false } as never}
            readOnly={false}
            active
            subRoute=""
            navigate={vi.fn()}
          >
            <ScriptPromptEntry projectId={h.fake.project.projectId} storyId={h.storyId} />
          </PromptProvider>
        </FeedbackProvider>,
      ),
    );
    await settle();

    // 1) Choose overwrite on existing occupied segments.
    await press(container.querySelector('[data-od-id="script-to-prompt"]'));
    await settle();
    await selectOption(document.querySelector('[aria-label="选择场次"]'), h.h2Id);
    await settle();

    expect(document.querySelector('[data-od-id="script-settings-mode-summary"]')?.textContent).toContain(
      '按固定时长均匀分段 · 单段上限 10 秒',
    );
    expect(document.querySelector('[data-od-id="script-existing-segments-choice"]')).not.toBeNull();
    const overwriteRadio = document.querySelector<HTMLInputElement>(
      '[data-od-id="script-existing-overwrite"]',
    );
    await act(async () => overwriteRadio!.click());
    await settle();

    await press(byText(document, 'button', '生成提示词'));
    await settle();

    const firstSent = h.fake.promptWorkspace.GENERATE.mock.calls[0]?.[0]?.draft as {
      controls?: { segmentationMode?: string; maxSegmentSeconds?: number; overwriteExistingSegments?: boolean };
    };
    expect(firstSent.controls?.segmentationMode).toBe('fixed_duration');
    expect(firstSent.controls?.maxSegmentSeconds).toBe(10);
    expect(firstSent.controls?.overwriteExistingSegments).toBe(true);

    // 2) Reopen dialog, switch to Scene 2, and choose single segment 2 in scope dropdown.
    h.fake.promptWorkspace.GENERATE.mockClear();
    await press(container.querySelector('[data-od-id="script-to-prompt"]'));
    await settle();
    await selectOption(document.querySelector('[aria-label="选择场次"]'), h.h2Id);
    await settle();

    await selectOption(document.querySelector('[data-od-id="script-segment-scope"]'), s2);
    await settle();

    expect(document.querySelector('[data-od-id="script-existing-segments-choice"]')).toBeNull();
    const regenSingleBtn = byText(document, 'button', '重新生成第 2 段') as HTMLButtonElement | null;
    expect(regenSingleBtn?.disabled).toBe(false);
    await press(regenSingleBtn);
    await settle();

    const singleSent = h.fake.promptWorkspace.GENERATE.mock.calls[0]?.[0]?.draft as {
      controls?: { targetDuration?: number; overwriteExistingSegments?: boolean };
      input?: { portfolioSegmentId?: string };
    };
    expect(singleSent.input?.portfolioSegmentId).toBe(s2);
    expect(singleSent.controls?.targetDuration).toBe(13);
    expect(singleSent.controls?.overwriteExistingSegments).toBeUndefined();
  });

  it('defaults existing placeholder segments without prompts or planned entities to overwrite while keeping prompted segments on reuse', async () => {
    const h = createIntegratedHarness();
    const tl1 = `tl-${h.scene1Id}`;
    const n10 = '00000000-0000-4000-8000-000000000101';
    const n11 = '00000000-0000-4000-8000-000000000102';
    const seg1 = '00000000-0000-4000-8000-000000000111';
    h.nodes.push(
      { id: n10, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene1Id, timelineId: tl1, order: 0, timeSeconds: 0, label: '开始', state: 'ACTIVE' },
      { id: n11, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene1Id, timelineId: tl1, order: 1, timeSeconds: 10, label: 'S1', state: 'ACTIVE' },
    );
    // Scene 1 only has fallback character/asset links, no prompts and no plannedCharacters
    h.segments.push({
      id: seg1,
      projectId: h.fake.project.projectId,
      workId: h.storyId,
      actOrEpisodeId: h.scene1Id,
      timelineId: tl1,
      startNodeId: n10,
      endNodeId: n11,
      order: 0,
      durationSeconds: 10,
      sourceRevision: 1,
      state: 'ACTIVE',
      linkedAssetIds: ['fallback-turnaround'],
    });

    const tl2 = `tl-${h.scene2Id}`;
    const n20 = '00000000-0000-4000-8000-000000000201';
    const n21 = '00000000-0000-4000-8000-000000000202';
    const seg2 = '00000000-0000-4000-8000-000000000211';
    h.nodes.push(
      { id: n20, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tl2, order: 0, timeSeconds: 0, label: '开始', state: 'ACTIVE' },
      { id: n21, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tl2, order: 1, timeSeconds: 12, label: 'S2', state: 'ACTIVE' },
    );
    // Scene 2 has an adopted prompt binding
    h.segments.push({
      id: seg2,
      projectId: h.fake.project.projectId,
      workId: h.storyId,
      actOrEpisodeId: h.scene2Id,
      timelineId: tl2,
      startNodeId: n20,
      endNodeId: n21,
      order: 0,
      durationSeconds: 12,
      sourceRevision: 1,
      state: 'ACTIVE',
      adoptedPromptBindingId: 'pb-real',
    });

    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        <FeedbackProvider>
          <PromptProvider
            project={{ projectId: h.fake.project.projectId, sessionId: 's-1', readOnly: false } as never}
            readOnly={false}
            active
            subRoute=""
            navigate={vi.fn()}
          >
            <ScriptPromptEntry projectId={h.fake.project.projectId} storyId={h.storyId} />
          </PromptProvider>
        </FeedbackProvider>,
      ),
    );
    await settle();

    await press(container.querySelector('[data-od-id="script-to-prompt"]'));
    await settle();

    const overwriteS1 = document.querySelector<HTMLInputElement>('[data-od-id="script-existing-overwrite"]');
    const reuseS1 = document.querySelector<HTMLInputElement>('[data-od-id="script-existing-reuse"]');
    expect(overwriteS1?.checked).toBe(true);
    expect(reuseS1?.checked).toBe(false);

    await selectOption(document.querySelector('[aria-label="选择场次"]'), h.h2Id);
    await settle();

    const overwriteS2 = document.querySelector<HTMLInputElement>('[data-od-id="script-existing-overwrite"]');
    const reuseS2 = document.querySelector<HTMLInputElement>('[data-od-id="script-existing-reuse"]');
    expect(reuseS2?.checked).toBe(true);
    expect(overwriteS2?.checked).toBe(false);
  });

  it('defaults to resume-from-breakpoint when some segments already have prompts and others are unfilled', async () => {
    const h = createIntegratedHarness();
    const tlId = `tl-${h.scene2Id}`;
    const n0 = '00000000-0000-4000-8000-000000000301';
    const n1 = '00000000-0000-4000-8000-000000000302';
    const n2 = '00000000-0000-4000-8000-000000000303';
    const n3 = '00000000-0000-4000-8000-000000000304';
    const s1 = '00000000-0000-4000-8000-000000000311';
    const s2 = '00000000-0000-4000-8000-000000000312';
    const s3 = '00000000-0000-4000-8000-000000000313';
    h.nodes.push(
      { id: n0, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 0, timeSeconds: 0, label: '起', state: 'ACTIVE' },
      { id: n1, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 1, timeSeconds: 10, label: 'S1', state: 'ACTIVE' },
      { id: n2, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 2, timeSeconds: 20, label: 'S2', state: 'ACTIVE' },
      { id: n3, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, order: 3, timeSeconds: 30, label: 'S3', state: 'ACTIVE' },
    );
    h.segments.push(
      { id: s1, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, startNodeId: n0, endNodeId: n1, order: 0, durationSeconds: 10, sourceRevision: 1, state: 'ACTIVE', adoptedPromptBindingId: 'pb-1' },
      { id: s2, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, startNodeId: n1, endNodeId: n2, order: 1, durationSeconds: 10, sourceRevision: 1, state: 'ACTIVE' },
      { id: s3, projectId: h.fake.project.projectId, workId: h.storyId, actOrEpisodeId: h.scene2Id, timelineId: tlId, startNodeId: n2, endNodeId: n3, order: 2, durationSeconds: 10, sourceRevision: 1, state: 'ACTIVE' },
    );
    h.promptBindings.push({ id: 'pb-1', segmentId: s1, promptVersionId: 'ver-prev' });

    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        <FeedbackProvider>
          <PromptProvider
            project={{ projectId: h.fake.project.projectId, sessionId: 's-1', readOnly: false } as never}
            readOnly={false}
            active
            subRoute=""
            navigate={vi.fn()}
          >
            <ScriptPromptEntry projectId={h.fake.project.projectId} storyId={h.storyId} />
          </PromptProvider>
        </FeedbackProvider>,
      ),
    );
    await settle();

    await press(container.querySelector('[data-od-id="script-to-prompt"]'));
    await settle();
    await selectOption(document.querySelector('[aria-label="选择场次"]'), h.h2Id);
    await settle();

    // Tiles stay inside the dropdown popover until opened.
    expect(document.querySelector('[data-od-id="script-segment-scope-tiles"]')).toBeNull();
    const scopeTrigger = document.querySelector<HTMLElement>(
      '[data-od-id="script-segment-scope-trigger"]',
    );
    expect(scopeTrigger).not.toBeNull();
    await press(scopeTrigger);
    await settle();

    const tilesWrap = document.querySelector('[data-od-id="script-segment-scope-tiles"]');
    expect(tilesWrap).not.toBeNull();
    const tileLabels = [...tilesWrap!.querySelectorAll('.seg-tile')].map((el) =>
      el.textContent?.trim(),
    );
    expect(tileLabels).toEqual(['总', '1', '2', '3']);
    for (const label of tileLabels) {
      expect(label).not.toMatch(/\d+\s*(s|秒)/);
    }

    const tile2 = tilesWrap!.querySelector<HTMLButtonElement>(`[data-seg-value="${s2}"]`);
    expect(tile2).not.toBeNull();
    await press(tile2);
    await settle();
    expect(byText(document, 'button', '重新生成第 2 段')).not.toBeNull();

    const confirmSingle = document.querySelector<HTMLButtonElement>(
      '[data-od-id="script-segment-scope-confirm-single"]',
    );
    expect(confirmSingle).not.toBeNull();
    await press(confirmSingle);
    await settle();
    expect(document.querySelector('[data-od-id="script-segment-scope-menu"]')).toBeNull();

    await press(scopeTrigger);
    await settle();
    const wholeTile = document.querySelector<HTMLButtonElement>(
      '[data-od-id="script-segment-scope-tiles"] [data-seg-value=""]',
    );
    await press(wholeTile);
    await settle();

    const resumeRadio = document.querySelector<HTMLInputElement>('[data-od-id="script-existing-resume"]');
    expect(resumeRadio?.checked).toBe(true);
    expect(document.querySelector('[data-od-id="script-existing-segments-choice"]')?.textContent).toContain(
      '从断点继续（保留已有 1 段，仅生成剩余 2 段）',
    );
    const resumeBtn = byText(document, 'button', '从断点继续（剩余 2 段）') as HTMLButtonElement | null;
    expect(resumeBtn).not.toBeNull();
    await press(resumeBtn);
    await settle();

    const sent = h.fake.promptWorkspace.GENERATE.mock.calls[0]?.[0]?.draft as {
      controls?: { resumeFromBreakpoint?: boolean; overwriteExistingSegments?: boolean };
    };
    expect(sent.controls?.resumeFromBreakpoint).toBe(true);
    expect(sent.controls?.overwriteExistingSegments).toBeUndefined();
  });
});
