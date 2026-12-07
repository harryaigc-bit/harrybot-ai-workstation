/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { DailiesTakeDto, SceneDpLockDto } from '@hairuibo/ipc-contracts';
import type { WorkPreparation } from '../../workflow/ProductionPreparation';

const workflowMock = vi.hoisted(() => ({
  project: { projectId: 'proj-1', sessionId: 'sess-1', readOnly: false },
  navigate: vi.fn(),
  setView: vi.fn(),
  preparation: {
    work: null as WorkPreparation | null,
    works: [],
    selectedWorkId: 'work-1',
    available: true,
    loading: false,
    error: null,
    selectWork: vi.fn(),
    refresh: vi.fn(),
  },
}));

vi.mock('../../workflow/WorkflowProvider', () => ({
  useWorkflow: () => workflowMock,
}));

import { ProductionPreparation } from '../../workflow/ProductionPreparation';
import { consumePortfolioTargetHandoff } from '../../prompt-workspace/prompt-handoff';
import { SceneDpLockCard } from '../../shared/SceneDpLockCard';
import { settle } from '../../testing/dom-helpers';
import { addSceneVideoClip } from '../portfolio-video-clips';
import { enqueueSceneVideoTasks, videoTaskDedupeKey } from '../portfolio-video-tasks';
import { useDailies, type UseDailiesOptions } from './use-dailies';

let root: Root | undefined;

function buildDpLock(overrides: Partial<SceneDpLockDto> = {}): SceneDpLockDto {
  return {
    id: 'dp-1',
    projectId: 'proj-1',
    sceneId: 'scene-2',
    enabled: true,
    keyLightDirection: 'LEFT_45_HIGH',
    contrastRatio: '4:1',
    colorTempKelvin: 5200,
    lutPresetId: null,
    colorPaletteNotes: null,
    defaultFocalMm: 35,
    dofStyle: 'SHALLOW',
    aspectRatio: '21:9',
    blockingPresetId: null,
    axisRuleNote: null,
    spatialAnchorAssetIds: [],
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

function baseProfile(): WorkPreparation['profile'] {
  return {
    introductionSaved: true,
    outline: { acts: 1, scenes: 1, purposes: 1, beats: 1, scenesWithBeats: 1 },
    worldEntries: 1,
    people: [],
    materials: [],
  };
}

describe('M18 Renderer: Dailies [FIX-2], SceneDpLockCard [FIX-5], SETUP Queue & ProductionPreparation', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.localStorage.clear();
    workflowMock.navigate.mockReset();
  });

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.innerHTML = '';
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('[FIX-2] useDailies uses memory fallback in readOnly mode and migrates idempotently when writable', async () => {
    addSceneVideoClip('proj-1', 'div-1', {
      id: 'legacy-clip-1',
      scope: 'SEGMENT',
      segmentIds: ['seg-1'],
      label: '第1段旧样片',
      assetId: 'asset-1',
      assetVersionId: 'ver-1',
      mimeType: 'video/mp4',
      source: 'GENERATED',
      createdAt: '2026-12-06T00:00:00.000Z',
    });

    const dbTake: DailiesTakeDto = {
      id: 'take-db-1',
      projectId: 'proj-1',
      workId: 'work-1',
      divisionId: 'div-1',
      segmentId: 'seg-1',
      segmentIds: ['seg-1'],
      shotId: null,
      scope: 'SEGMENT',
      resultId: null,
      assetId: 'asset-1',
      assetVersionId: 'ver-1',
      takeNumber: 1,
      label: '第1段旧样片',
      sourceKind: 'GENERATED',
      modelId: null,
      mimeType: 'video/mp4',
      durationMs: null,
      fps: null,
      width: null,
      height: null,
      hasAudio: null,
      isCircleTake: false,
      rating: 0,
      slateNote: '',
      issueMarkers: [],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      archivedAt: null,
    };

    const listDailies = vi.fn().mockResolvedValue({ takes: [] });
    const migrateLegacyDailies = vi.fn().mockResolvedValue({
      importedCount: 1,
      skippedInvalidAssets: 0,
      takes: [dbTake],
    });
    vi.stubGlobal('hairuiboAPI', {
      film: { listDailies, migrateLegacyDailies },
    });

    let latest: ReturnType<typeof useDailies> | null = null;
    function Harness(props: UseDailiesOptions) {
      latest = useDailies(props);
      return null;
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root?.render(
        <Harness projectId="proj-1" workId="work-1" divisionId="div-1" readOnly />,
      );
    });
    await settle();

    expect(migrateLegacyDailies).not.toHaveBeenCalled();
    expect(latest!.readOnlyFallback).toBe(true);
    expect(latest!.takes).toHaveLength(1);
    expect(latest!.takes[0]?.id).toBe('legacy-clip-1');

    await act(async () => {
      root?.render(
        <Harness projectId="proj-1" workId="work-1" divisionId="div-1" readOnly={false} />,
      );
    });
    await settle();

    expect(migrateLegacyDailies).toHaveBeenCalledTimes(1);
    expect(latest!.readOnlyFallback).toBe(false);
    expect(latest!.takes[0]?.id).toBe('take-db-1');
  });

  it('[FIX-5] SceneDpLockCard hides on SHORT_DRAMA and defaults copyDpLock includeSpatialAnchors=false', async () => {
    const getDpLock = vi.fn().mockResolvedValue({ dpLock: buildDpLock() });
    const copyDpLock = vi.fn().mockResolvedValue({ dpLock: buildDpLock() });
    vi.stubGlobal('hairuiboAPI', {
      film: { getDpLock, copyDpLock, upsertDpLock: vi.fn(), syncDpLockFromScene: vi.fn() },
    });

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    // SHORT_DRAMA renders nothing
    await act(async () => {
      root?.render(
        <SceneDpLockCard
          projectId="proj-1"
          sceneId="scene-2"
          workCategory="SHORT_DRAMA"
          previousSceneId="scene-1"
        />,
      );
    });
    await settle();
    expect(host.innerHTML).toBe('');
    expect(getDpLock).not.toHaveBeenCalled();

    // MOVIE renders DP Lock card and copies without spatial anchors by default
    await act(async () => {
      root?.render(
        <SceneDpLockCard
          projectId="proj-1"
          sceneId="scene-2"
          workCategory="MOVIE"
          previousSceneId="scene-1"
        />,
      );
    });
    await settle();

    const copyBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('复制上一场 DP Lock'),
    )!;
    expect(copyBtn).toBeTruthy();

    await act(async () => {
      copyBtn.click();
    });
    await settle();
    expect(copyDpLock).toHaveBeenLastCalledWith({
      projectId: 'proj-1',
      fromSceneId: 'scene-1',
      toSceneId: 'scene-2',
      includeSpatialAnchors: false,
    });

    const spatialToggle = [...host.querySelectorAll('input[type="checkbox"]')].find((el) =>
      el.parentElement?.textContent?.includes('同时复制空间参考图与走位预设'),
    ) as HTMLInputElement;
    expect(spatialToggle.checked).toBe(false);

    await act(async () => {
      spatialToggle.click();
    });
    await act(async () => {
      copyBtn.click();
    });
    await settle();
    expect(copyDpLock).toHaveBeenLastCalledWith({
      projectId: 'proj-1',
      fromSceneId: 'scene-1',
      toSceneId: 'scene-2',
      includeSpatialAnchors: true,
    });
  });

  it('deduplicates SETUP video tasks by segmentId + shotId without colliding across setups', () => {
    expect(videoTaskDedupeKey('SETUP', ['seg-1'], 'shot-a')).toBe('SETUP:seg-1:shot-a');
    expect(videoTaskDedupeKey('SETUP', ['seg-1'], 'shot-b')).toBe('SETUP:seg-1:shot-b');

    const res = enqueueSceneVideoTasks('proj-1', 'div-1', [
      {
        scope: 'SETUP',
        segmentIds: ['seg-1'],
        shotId: 'shot-a',
        workId: 'work-1',
        label: 'A机 Master',
        durationSeconds: 8,
        promptReadyCount: 1,
        totalSegmentCount: 1,
        hasStartFrame: true,
        hasEndFrame: false,
      },
      {
        scope: 'SETUP',
        segmentIds: ['seg-1'],
        shotId: 'shot-b',
        workId: 'work-1',
        label: 'B机 OTS',
        durationSeconds: 6,
        promptReadyCount: 1,
        totalSegmentCount: 1,
        hasStartFrame: true,
        hasEndFrame: false,
      },
      {
        scope: 'SETUP',
        segmentIds: ['seg-1'],
        shotId: 'shot-a',
        workId: 'work-1',
        label: 'A机 Master Duplicate',
        durationSeconds: 8,
        promptReadyCount: 1,
        totalSegmentCount: 1,
        hasStartFrame: true,
        hasEndFrame: false,
      },
    ]);

    expect(res.addedCount).toBe(2);
    expect(res.skippedCount).toBe(1);
    expect(res.tasks.map((t) => t.shotId)).toEqual(['shot-a', 'shot-b']);
  });

  it('renders DP Lock & coverage setup jump on MOVIE ProductionPreparation and omits them on SHORT_DRAMA', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    // 1. SHORT_DRAMA scene (no dpLock / coverageSummary / setups)
    workflowMock.preparation.work = {
      id: 'work-drama',
      title: '测试短剧',
      authoredSceneCount: 1,
      profile: baseProfile(),
      scenes: [
        {
          id: 'sc-d1',
          title: '第1集',
          divisionId: 'ep-1',
          divisionKind: 'EPISODE',
          script: 'saved',
          cast: [],
          location: null,
          segments: [
            {
              id: 'seg-d1',
              divisionId: 'ep-1',
              order: 0,
              durationSeconds: 10,
              prompt: 'ready',
              characters: [],
              castReview: false,
              references: { images: 1, videos: 0, audio: 0 },
              materialGaps: [],
              materialReview: false,
              preparedWorkflow: false,
            },
          ],
        },
      ],
    };

    await act(async () => {
      root?.render(<ProductionPreparation />);
    });
    await settle();
    expect(host.querySelector('[data-testid="prep-dp-lock-pill"]')).toBeNull();
    expect(host.querySelector('[data-testid="prep-coverage-pill"]')).toBeNull();

    // 2. MOVIE scene with DP Lock & coverage setups
    workflowMock.preparation.work = {
      id: 'work-movie',
      title: '测试电影',
      authoredSceneCount: 1,
      profile: baseProfile(),
      scenes: [
        {
          id: 'sc-m1',
          title: '第1场 茶室',
          divisionId: 'sc-m1',
          divisionKind: 'SCENE',
          script: 'saved',
          cast: [],
          location: null,
          dpLock: buildDpLock({ sceneId: 'sc-m1', aspectRatio: '2.39:1', colorTempKelvin: 4800 }),
          coverageSummary: {
            totalSetups: 2,
            circledSetups: 1,
            readyPrompts: 2,
            coverageBeats: 1,
          },
          segments: [
            {
              id: 'seg-m1',
              divisionId: 'sc-m1',
              order: 0,
              durationSeconds: 8,
              productionMode: 'COVERAGE',
              prompt: 'ready',
              characters: [],
              castReview: false,
              references: { images: 1, videos: 0, audio: 0 },
              materialGaps: [],
              materialReview: false,
              preparedWorkflow: false,
              setups: [
                {
                  shotId: 'shot-master',
                  order: 0,
                  label: 'A机 Master',
                  coverageRole: 'MASTER',
                  lensMm: 35,
                  manualConfirmed: true,
                  prompt: 'ready',
                  circleTakeId: 'take-1',
                  takeCount: 2,
                },
              ],
            },
          ],
        },
      ],
    };

    await act(async () => {
      root?.render(<ProductionPreparation />);
    });
    await settle();

    expect(host.querySelector('[data-testid="prep-dp-lock-pill"]')?.textContent).toContain('2.39:1');
    expect(host.querySelector('[data-testid="prep-coverage-pill"]')?.textContent).toContain('1/2 保底');

    const details = host.querySelector<HTMLDetailsElement>('.wf-prep-scene');
    if (!details) throw new Error('Missing .wf-prep-scene details');
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    await settle();

    const jumpBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('选片室定位'),
    )!;
    expect(jumpBtn).toBeTruthy();

    await act(async () => {
      jumpBtn.click();
    });
    expect(workflowMock.navigate).toHaveBeenCalledTimes(1);
    const handoff = consumePortfolioTargetHandoff('proj-1');
    expect(handoff).toMatchObject({
      projectId: 'proj-1',
      workId: 'work-movie',
      divisionId: 'sc-m1',
      segmentId: 'seg-m1',
      shotId: 'shot-master',
      openDailies: true,
    });
  });
});
