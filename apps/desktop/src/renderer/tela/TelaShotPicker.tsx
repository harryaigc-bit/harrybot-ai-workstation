import { useEffect, useState } from 'react';
import type { PortfolioLoadView, TelaGenerationMode } from '@hairuibo/ipc-contracts';
import type { ShellProject } from '../shell/shell-types';
import { describeIpcError } from '../shell/ipc-error';
import { buildSceneSegmentFramesMap } from '../portfolio/portfolio-segment-frames';
import {
  buildVideoPreview,
  defaultVideoAspectRatio,
  telaPayloadForPreview,
} from '../portfolio/portfolio-video-preview';
import { emptyPortfolioUi } from '../portfolio/portfolio-ui-state';

export type TelaShotDraft = {
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string;
  readonly shotId?: string;
  readonly shotLabel?: string;
  readonly workTitle?: string;
  readonly divisionTitle?: string;
  readonly shotNumber?: number;
  readonly preview: ReturnType<typeof buildVideoPreview>;
  readonly mode: TelaGenerationMode;
};

export async function loadTelaShotDraft(input: {
  readonly project: ShellProject;
  readonly portfolio: PortfolioLoadView;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string;
  readonly shotId?: string;
}): Promise<TelaShotDraft> {
  const { project, portfolio, workId, divisionId, segmentId, shotId } = input;
  const state = portfolio.production?.state;
  const segment = state?.segments.find(
    (item) =>
      item.id === segmentId &&
      item.workId === workId &&
      item.actOrEpisodeId === divisionId &&
      item.state === 'ACTIVE',
  );
  if (!segment) {
    throw new Error('所选镜头分段已不存在或不可用，请重新选择。');
  }
  const targetShot = shotId
    ? state?.shots.find(
        (sh) => sh.shotId === shotId && sh.segmentId === segmentId && sh.state === 'ACTIVE',
      )
    : undefined;
  const segmentView = await window.hairuiboAPI.portfolio.SEGMENT_VIEW({
    projectId: project.projectId,
    sessionId: project.sessionId,
    requestId: crypto.randomUUID(),
    revision: portfolio.production?.revision ?? 0,
    workId,
    actOrEpisodeId: divisionId,
    segmentId,
  });
  const workMeta = portfolio.production?.state.works.find((w) => w.id === workId);
  const workSource = portfolio.sources.works.find((w) => w.id === workId);
  const divSource = portfolio.sources.divisions.find((d) => d.id === divisionId);
  const platform: 'MOVIE' | 'SHORT_DRAMA' =
    workMeta?.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const view = {
    ...emptyPortfolioUi(),
    project: await window.hairuiboAPI.getCurrentProjectContext(),
    ...portfolio,
    navigation: {
      schemaVersion: 'hairuibo-portfolio-workspace/1' as const,
      projectId: project.projectId,
      workId,
      actOrEpisodeId: divisionId,
      selectedSegmentId: segmentId,
      platform,
      route: 'PRODUCTION' as const,
      selectedNodeId: null,
      managementOpen: false,
      scrollTop: 0,
      timelineScrollLeft: 0,
      expandedPanels: [],
    },
    segmentView,
  };
  if (
    view.project?.projectId !== project.projectId ||
    view.project.sessionId !== project.sessionId
  ) {
    throw new Error('当前项目已切换，请重新选择镜头。');
  }
  const preview = buildVideoPreview(
    view,
    {
      segmentIds: [segmentId],
      ...(targetShot ? { shotId: targetShot.shotId } : {}),
      label: targetShot
        ? `节拍 ${segment.order + 1} · ${targetShot.label}`
        : `镜头 ${segment.order + 1}`,
      durationSeconds: targetShot?.coverageDurationSec ?? segment.durationSeconds,
    },
    buildSceneSegmentFramesMap(
      portfolio.production?.state,
      divisionId,
      portfolio.sources?.assets,
      project.projectId,
    ),
    defaultVideoAspectRatio(view),
    null,
    { engine: 'TELA' },
  );
  return {
    workId,
    divisionId,
    segmentId,
    ...(targetShot ? { shotId: targetShot.shotId, shotLabel: targetShot.label } : {}),
    ...(workSource?.title ? { workTitle: workSource.title } : {}),
    ...(divSource?.title ? { divisionTitle: divSource.title } : {}),
    shotNumber: segment.order + 1,
    preview,
    mode: telaPayloadForPreview(preview).mode,
  };
}

export function TelaShotPicker({
  project,
  portfolio,
  onImport,
  onDetach,
  imported,
}: {
  readonly project: ShellProject;
  readonly portfolio: PortfolioLoadView;
  readonly onImport: (shot: TelaShotDraft) => void;
  readonly onDetach: () => void;
  readonly imported: TelaShotDraft | null;
}): React.ReactElement {
  const [workId, setWorkId] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const state = portfolio.production?.state;
  const works = portfolio.sources.works.filter((work) => !work.sourceGap);
  const divisions = portfolio.sources.divisions.filter(
    (division) => division.workId === workId && !division.sourceGap,
  );
  const segments = (state?.segments ?? [])
    .filter(
      (segment) =>
        segment.workId === workId &&
        segment.actOrEpisodeId === divisionId &&
        segment.state === 'ACTIVE',
    )
    .sort((a, b) => a.order - b.order);
  const importShot = async (): Promise<void> => {
    if (!segmentId) return;
    setLoading(true);
    setError(null);
    try {
      const shot = await loadTelaShotDraft({
        project,
        portfolio,
        workId,
        divisionId,
        segmentId,
      });
      onImport(shot);
    } catch (reason) {
      setError(describeIpcError(reason));
    } finally {
      setLoading(false);
    }
  };
  return (
    <details className="tela-shot-import">
      <summary>从作品集导入镜头{imported ? ` · ${imported.preview.request.label}` : ''}</summary>
      <div className="tela-fields tela-fields-three">
        <label>
          作品
          <select
            value={workId}
            disabled={loading}
            onChange={(event) => {
              setWorkId(event.target.value);
              setDivisionId('');
              setSegmentId('');
            }}
          >
            <option value="">选择作品</option>
            {works.map((work) => (
              <option key={work.id} value={work.id}>
                {work.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          场 / 集
          <select
            value={divisionId}
            disabled={loading || !workId}
            onChange={(event) => {
              setDivisionId(event.target.value);
              setSegmentId('');
            }}
          >
            <option value="">选择场 / 集</option>
            {divisions.map((division) => (
              <option key={division.id} value={division.id}>
                {division.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          镜头分段
          <select
            value={segmentId}
            disabled={loading || !divisionId}
            onChange={(event) => setSegmentId(event.target.value)}
          >
            <option value="">选择分段</option>
            {segments.map((segment) => (
              <option key={segment.id} value={segment.id}>
                镜头 {segment.order + 1} · {segment.durationSeconds}s
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tela-actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading || !segmentId}
          onClick={() => void importShot()}
        >
          {loading ? '正在读取镜头…' : '带入提示词与素材'}
        </button>
        {imported && (
          <button type="button" className="btn btn-secondary" onClick={onDetach}>
            解除作品集关联
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

export function useTelaPortfolio(project: ShellProject | null): {
  readonly portfolio: PortfolioLoadView | null;
  readonly error: string | null;
} {
  const [portfolio, setPortfolio] = useState<PortfolioLoadView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const projectId = project?.projectId;
  const sessionId = project?.sessionId;
  useEffect(() => {
    if (!projectId || !sessionId) {
      return undefined;
    }
    let alive = true;
    void window.hairuiboAPI.portfolio
      .LOAD({ projectId, sessionId, requestId: crypto.randomUUID(), revision: 0 })
      .then(
        (value) => {
          if (alive) {
            setPortfolio(value);
          }
        },
        (reason: unknown) => {
          if (alive) {
            setError(describeIpcError(reason));
          }
        },
      );
    return () => {
      alive = false;
    };
  }, [projectId, sessionId]);
  return { portfolio, error };
}
