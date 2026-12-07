// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import type { PortfolioUiState } from './portfolio-ui-state';
import { emptyPortfolioUi } from './portfolio-ui-state';
import type { PortfolioStore } from './portfolio-store';
import { CleanSceneStudio } from './CleanSceneStudio';

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 25));
}

function makeBaseState(withSegments: boolean, withVoiceSeed = false): PortfolioUiState {
  const business = productionFixture();
  business.works[0]!.kind = 'MOVIE';
  business.divisions[0]!.kind = 'SCENE';
  const workId = business.works[0]!.id;
  const divisionId = business.divisions[0]!.id;
  if (!withSegments) {
    business.segments.length = 0;
    business.characterBindings.length = 0;
  } else {
    business.characterBindings.push({
      id: 'cb-1',
      workId,
      segmentId: business.segments[0]!.id,
      characterId: 'char-1',
      stateId: 'st-1',
      selectedAssetIds: [],
      costumeAssetIds: [],
      propAssetIds: [],
      state: 'ACTIVE',
    } as never);
  }
  return {
    ...emptyPortfolioUi(),
    project: {
      projectId: business.projectId,
      sessionId: 'sess-1',
      projectRoot: '',
      projectDbPath: '',
      openedAt: '',
      projectFormatVersion: 1,
      readOnly: false,
    },
    production: {
      id: 'prod-1',
      projectId: business.projectId,
      revision: 1,
      createdAt: '',
      updatedAt: '',
      state: business,
    },
    sources: {
      works: [{ id: workId, title: '雾港夜审', sourceGap: false }],
      divisions: [{ id: divisionId, workId, title: '码头夜雨对峙', sourceGap: false }],
      characters: [{ id: 'char-1', label: '沈渡', states: [] }],
      assets: [],
      promptHistory: null,
      ...(withVoiceSeed
        ? {
            characterVoiceSeeds: {
              'char-1': {
                assetId: 'aud-seed-1',
                label: '沈渡',
                provider: 'minimax_voice_design',
              },
            },
          }
        : {}),
    },
    navigation: {
      ...createPortfolioWorkspace(business.projectId, workId, divisionId),
      route: 'PRODUCTION',
      selectedSegmentId: withSegments ? business.segments[0]!.id : null,
    },
    segmentView: withSegments
      ? {
          prompt: { segmentId: business.segments[0]!.id, bindings: [] },
          characters: [],
          shots: [],
          packages: [],
          results: [],
        }
      : null,
    saveStatus: 'saved',
  };
}

function makeFakeStore(stateRef: { current: PortfolioUiState }): PortfolioStore {
  return {
    getState: () => stateRef.current,
    selectSegment: vi.fn().mockResolvedValue(undefined),
    navigate: vi.fn().mockResolvedValue(undefined),
    mutate: vi.fn().mockResolvedValue(true),
    refreshStructure: vi.fn().mockResolvedValue(undefined),
    update: vi.fn(),
  } as unknown as PortfolioStore;
}

describe('CleanSceneStudio (pure-visual movie studio)', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders minimalist 400px empty state card when scene has no shots yet', async () => {
    vi.stubGlobal('hairuiboAPI', {
      film: {
        getDpLock: vi.fn().mockResolvedValue({ dpLock: null }),
        listDailies: vi.fn().mockResolvedValue({ takes: [] }),
        listAssemblyCuts: vi.fn().mockResolvedValue({ cuts: [] }),
      },
    });
    const st = { current: makeBaseState(false) };
    await act(async () => {
      root?.render(
        <CleanSceneStudio
          state={st.current}
          store={makeFakeStore(st)}
          onOpenPrompt={() => undefined}
        />,
      );
    });
    await settle();

    const empty = document.querySelector('[data-testid="clean-scene-empty-card"]')!;
    expect(empty).not.toBeNull();
    expect(empty.textContent).toContain('顺拍单机位（省心推荐）');
    expect(empty.textContent).toContain('多角度机位（全景+反打+特写）');
    expect(empty.textContent).toContain('按剧本自动拆分镜头并生成提示词');
    expect(empty.textContent).toContain('手动划分时间段');
  });

  it('renders 3-zone studio, circles takes via setCircleTake, saves DP Lock mood, shows H3 voice seed checkbox, and reveals cutaway control in multi mode', async () => {
    const st = { current: makeBaseState(true, true) };
    const pid = st.current.project!.projectId;
    const wid = st.current.navigation!.workId!;
    const did = st.current.navigation!.actOrEpisodeId!;
    const sid = st.current.navigation!.selectedSegmentId!;
    const setCircleTake = vi.fn().mockResolvedValue({ take: { id: 'tk-1', isCircleTake: true } });
    const upsertDpLock = vi.fn().mockResolvedValue({
      dpLock: {
        id: 'dp-1',
        projectId: pid,
        sceneId: did,
        enabled: true,
        aspectRatio: '21:9',
        colorTempKelvin: 4800,
        defaultFocalMm: 35,
        keyLightDirection: '侧逆冷光',
        axisRuleNote: '左沈渡 / 右林见月',
      },
    });

    vi.stubGlobal('hairuiboAPI', {
      film: {
        getDpLock: vi.fn().mockResolvedValue({ dpLock: null }),
        upsertDpLock,
        listDailies: vi.fn().mockResolvedValue({
          takes: [
            {
              id: 'tk-1',
              projectId: pid,
              workId: wid,
              divisionId: did,
              segmentId: sid,
              segmentIds: [sid],
              shotId: null,
              scope: 'SEGMENT',
              resultId: null,
              assetId: 'vid-1',
              assetVersionId: null,
              takeNumber: 1,
              label: '第1条',
              sourceKind: 'GENERATED',
              modelId: null,
              mimeType: 'video/mp4',
              durationMs: 5000,
              fps: 24,
              width: 1920,
              height: 810,
              hasAudio: false,
              isCircleTake: false,
              rating: 0,
              slateNote: '',
              issueMarkers: [],
              createdAt: '',
              updatedAt: '',
              archivedAt: null,
            },
          ],
        }),
        setCircleTake,
        listAssemblyCuts: vi.fn().mockResolvedValue({ cuts: [] }),
      },
    });

    await act(async () => {
      root?.render(
        <CleanSceneStudio
          state={st.current}
          store={makeFakeStore(st)}
          onOpenPrompt={() => undefined}
        />,
      );
    });
    await settle();

    expect(document.querySelector('[data-testid="clean-scene-studio"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="clean-h3-voice-seed-toggle"]')?.textContent).toContain(
      '沈渡',
    );

    // Star-circle take #1
    const starBtn = document.querySelector<HTMLButtonElement>('[data-testid="clean-take-star-0"]')!;
    await act(async () => {
      starBtn.click();
    });
    await settle();
    expect(setCircleTake).toHaveBeenCalledWith({ projectId: pid, takeId: 'tk-1' });

    // Open mood popover and save
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="clean-mood-btn"]')!.click();
    });
    expect(document.querySelector('[data-testid="clean-mood-popover"]')).not.toBeNull();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="clean-mood-save-btn"]')!.click();
    });
    await settle();
    expect(upsertDpLock).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: pid, sceneId: did, enabled: true }),
    );

    // Switch to multi-angle mode and verify cutaway button appears
    const multiBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.clean-mini-pill')).find(
      (b) => b.textContent === '多角度',
    )!;
    await act(async () => {
      multiBtn.click();
    });
    expect(document.querySelector('[data-testid="clean-cutaway-row"]')?.textContent).toContain(
      '补拍特写切镜',
    );
  });
});
