// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssemblyCutDto, DailiesTakeDto } from '@hairuibo/ipc-contracts';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { AssemblyCutRoom } from './AssemblyCutRoom';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  });
}

function makeFixtureState(): PortfolioViewProps['state'] {
  return {
    project: {
      projectId: 'proj-1',
      sessionId: 'sess-1',
      readOnly: false,
    },
    navigation: {
      route: 'WORK_DETAIL',
      workId: 'work-1',
      actOrEpisodeId: 'scene-1',
      selectedSegmentId: 'seg-1',
      managementOpen: false,
    },
    production: {
      revision: 1,
      state: {
        schemaVersion: 'hairuibo-portfolio-production/1',
        projectId: 'proj-1',
        works: [{ id: 'work-1', projectId: 'proj-1', kind: 'MOVIE' }],
        divisions: [{ id: 'scene-1', projectId: 'proj-1', workId: 'work-1', kind: 'SCENE' }],
        timelines: [],
        nodes: [],
        segments: [
          {
            id: 'seg-1',
            projectId: 'proj-1',
            workId: 'work-1',
            actOrEpisodeId: 'scene-1',
            timelineId: 'tl-1',
            startNodeId: 'n1',
            endNodeId: 'n2',
            order: 0,
            durationSeconds: 6,
            sourceRevision: 1,
            state: 'ACTIVE',
          },
        ],
        promptBindings: [],
        characterBindings: [],
        shots: [
          {
            shotId: 'sh-master',
            segmentId: 'seg-1',
            order: 0,
            label: 'A机 Master',
            coverageRole: 'MASTER',
            state: 'ACTIVE',
            projectId: 'proj-1',
            workId: 'work-1',
            actOrEpisodeId: 'scene-1',
            manualConfirmed: true,
          },
          {
            shotId: 'sh-cu',
            segmentId: 'seg-1',
            order: 1,
            label: 'B机 手部特写',
            coverageRole: 'CU',
            state: 'ACTIVE',
            projectId: 'proj-1',
            workId: 'work-1',
            actOrEpisodeId: 'scene-1',
            manualConfirmed: true,
          },
        ],
        shotPromptBindings: [],
        generationSegments: [],
        packageBindings: [],
        results: [],
      },
    },
  } as unknown as PortfolioViewProps['state'];
}

describe('AssemblyCutRoom', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    host.remove();
    vi.restoreAllMocks();
  });

  it('displays 21:9 native canvas, suggests & applies V2 artifact cutaway, supports J/L-cut trim, and renders MP4', async () => {
    const cutDto: AssemblyCutDto = {
      id: 'cut-1',
      projectId: 'proj-1',
      workId: 'work-1',
      divisionId: 'scene-1',
      name: '第1场粗剪',
      fps: 24,
      aspectRatio: '21:9',
      width: 1920,
      height: 822,
      diPreset: { letterboxTo16x9: false, targetLufs: -16 },
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
      archivedAt: null,
    };

    const takes: DailiesTakeDto[] = [
      {
        id: 'tk-master',
        projectId: 'proj-1',
        workId: 'work-1',
        divisionId: 'scene-1',
        segmentId: 'seg-1',
        segmentIds: ['seg-1'],
        shotId: 'sh-master',
        scope: 'SETUP',
        resultId: null,
        assetId: 'a-master',
        assetVersionId: null,
        takeNumber: 1,
        label: 'A机 Master',
        sourceKind: 'GENERATED',
        modelId: null,
        mimeType: 'video/mp4',
        durationMs: 8000,
        fps: 24,
        width: 1920,
        height: 822,
        hasAudio: true,
        isCircleTake: true,
        rating: 5,
        slateNote: '',
        issueMarkers: [
          {
            id: 'mk-hand',
            timeMs: 2000,
            endMs: 2600,
            severity: 'ARTIFACT',
            category: 'HAND',
            note: '手部穿帮',
          },
        ],
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
        archivedAt: null,
      },
      {
        id: 'tk-cu',
        projectId: 'proj-1',
        workId: 'work-1',
        divisionId: 'scene-1',
        segmentId: 'seg-1',
        segmentIds: ['seg-1'],
        shotId: 'sh-cu',
        scope: 'SETUP',
        resultId: null,
        assetId: 'a-cu',
        assetVersionId: null,
        takeNumber: 1,
        label: 'B机 手部特写',
        sourceKind: 'GENERATED',
        modelId: null,
        mimeType: 'video/mp4',
        durationMs: 4000,
        fps: 24,
        width: 1920,
        height: 822,
        hasAudio: false,
        isCircleTake: true,
        rating: 5,
        slateNote: '',
        issueMarkers: [],
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
        archivedAt: null,
      },
    ];

    const initialClips = [
      {
        id: 'clip-v1',
        projectId: 'proj-1',
        cutId: 'cut-1',
        trackId: 'V1' as const,
        clipOrder: 0,
        sourceTakeId: 'tk-master',
        assetId: 'a-master',
        assetVersionId: null,
        divisionId: 'scene-1',
        segmentId: 'seg-1',
        shotId: 'sh-master',
        label: 'A机 Master',
        timelineStartMs: 0,
        sourceInMs: 0,
        sourceOutMs: 6000,
        audioInMs: null,
        audioOutMs: null,
        audioUnlinked: false,
        muted: false,
        volumeDb: 0,
        fadeInMs: 0,
        fadeOutMs: 0,
        transitionIn: 'cut' as const,
        transitionMs: 0,
        hasAudio: true,
        metadata: {},
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
      },
    ];

    const replaceAssemblyClips = vi.fn().mockImplementation(async (req: { clips: Array<Record<string, unknown>> }) => ({
      cut: cutDto,
      clips: req.clips.map((c, idx) => ({
        ...initialClips[0],
        ...c,
        id: (c['id'] as string) ?? `clip-${idx}`,
      })),
    }));
    const renderAssemblyCut = vi.fn().mockResolvedValue({
      cancelled: false,
      fileName: '第1场粗剪.mp4',
      durationMs: 6000,
      width: 1920,
      height: 822,
      activeAudioStreamCount: 1,
    });

    const updateAssemblyCut = vi.fn().mockImplementation(async (req: { diPreset?: Record<string, unknown> }) => ({
      cut: { ...cutDto, diPreset: req.diPreset ?? cutDto.diPreset },
    }));
    const installFfmpeg = vi.fn().mockResolvedValue({
      found: true,
      path: 'C:/UserData/tools/ffmpeg/bin/ffmpeg.exe',
      source: 'bundled',
      installedNow: true,
      message: '已安装 FFmpeg',
    });

    vi.stubGlobal('hairuiboAPI', {
      film: {
        listAssemblyCuts: vi.fn().mockResolvedValue({ cuts: [cutDto] }),
        getAssemblyCut: vi.fn().mockResolvedValue({ cut: cutDto, clips: initialClips }),
        listDailies: vi.fn().mockResolvedValue({ takes }),
        listLuts: vi.fn().mockResolvedValue({
          luts: [{ id: 'cinema-teal-orange', name: '电影青橙调色', description: '', isBuiltin: true }],
        }),
        getFfmpegStatus: vi.fn().mockResolvedValue({ found: false, source: 'missing' }),
        replaceAssemblyClips,
        updateAssemblyCut,
        installFfmpeg,
        renderAssemblyCut,
        onRenderProgress: vi.fn().mockReturnValue(() => {}),
      },
    });

    await act(async () => {
      root?.render(<AssemblyCutRoom state={makeFixtureState()} />);
    });
    await settle();

    // Preview monitor, V1 mute toggle, BGM ducking toggle & FFmpeg install button
    expect(host.querySelector('[data-testid="ac-preview-monitor"]')).not.toBeNull();
    const muteV1 = host.querySelector<HTMLButtonElement>('[data-testid="ac-mute-v1-toggle"]')!;
    const duckBtn = host.querySelector<HTMLButtonElement>('[data-testid="ac-bgm-ducking-toggle"]')!;
    await act(async () => {
      muteV1.click();
    });
    await settle();
    expect(updateAssemblyCut).toHaveBeenCalledWith(
      expect.objectContaining({
        diPreset: expect.objectContaining({ muteSourceVideoAudio: true }),
      }),
    );
    await act(async () => {
      duckBtn.click();
    });
    await settle();
    expect(updateAssemblyCut).toHaveBeenCalledWith(
      expect.objectContaining({
        diPreset: expect.objectContaining({ bgmDucking: true }),
      }),
    );

    // [FIX-5] Native 21:9 badge and letterbox unchecked by default
    expect(host.querySelector('[data-testid="ac-canvas-badge"]')?.textContent).toContain('21:9 · 1920×822');
    const letterbox = host.querySelector<HTMLInputElement>('[data-testid="di-letterbox-checkbox"]')!;
    expect(letterbox.checked).toBe(false);

    // Apply V2 artifact cutaway suggestion
    const sugBox = host.querySelector('[data-testid="ac-cutaway-suggestions"]');
    expect(sugBox?.textContent).toContain('B机 手部特写');
    const applyCutaway = host.querySelector<HTMLButtonElement>('[data-testid="ac-apply-cutaway-btn"]')!;
    await act(async () => {
      applyCutaway.click();
    });
    await settle();
    expect(replaceAssemblyClips).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="ac-track-V2"]')?.textContent).toContain('B机 手部特写');

    // Select V1 clip, enable J/L-Cut unlink toggle, and trim OUT +400ms
    const v1Btn = host.querySelector<HTMLButtonElement>('[data-testid="ac-track-V1"] button')!;
    await act(async () => {
      v1Btn.click();
      host.querySelector<HTMLButtonElement>('[data-testid="ac-unlink-toggle"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ac-trim-out-btn"]')?.click();
    });
    await settle();
    expect(replaceAssemblyClips).toHaveBeenCalledTimes(2);
    const secondCall = replaceAssemblyClips.mock.calls[1]?.[0] as {
      clips: Array<{ audioUnlinked: boolean; audioOutMs: number | null }>;
    };
    expect(secondCall.clips[0]?.audioUnlinked).toBe(true);
    expect(secondCall.clips[0]?.audioOutMs).toBe(6400);

    // Render MP4
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ac-render-mp4-btn"]')?.click();
    });
    await settle();
    expect(renderAssemblyCut).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'proj-1', cutId: 'cut-1' }),
    );
  });
});
