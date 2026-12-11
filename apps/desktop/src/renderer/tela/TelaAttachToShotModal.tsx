import { useEffect, useMemo, useState } from 'react';
import type { FilmProductionApi, PortfolioLoadView, TelaJobView } from '@hairuibo/ipc-contracts';
import { addSceneVideoClip } from '../portfolio/portfolio-video-clips';
import { portfolioVideoResultsChanged } from '../portfolio/portfolio-video-recovery';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { readWorkPackPart } from '../../shared/work-pack';

function optionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

export async function attachTelaJobToShot(input: {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string;
  readonly shotId?: string;
  readonly job: TelaJobView;
  readonly setAsCircleTake: boolean;
}): Promise<void> {
  const { projectId, workId, divisionId, segmentId, shotId, job, setAsCircleTake } = input;
  const result = job.result;
  if (!result) {
    throw new Error('该任务尚未生成可用的视频成片。');
  }
  const label = job.label.trim() || 'Tela 成片';
  const mimeType = result.mimeType || 'video/mp4';
  const durationMs = job.frames > 0 ? Math.round((job.frames / 24) * 1000) : null;
  const film = optionalFilmApi();
  const sameTargetTake =
    Boolean(result.takeId) &&
    job.workId === workId &&
    job.divisionId === divisionId &&
    job.segmentIds?.[0] === segmentId &&
    (job.shotId ?? undefined) === (shotId ?? undefined);

  if (sameTargetTake && result.takeId) {
    if (setAsCircleTake && typeof film?.setCircleTake === 'function') {
      await film.setCircleTake({ projectId, takeId: result.takeId });
    }
    portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
    return;
  }

  addSceneVideoClip(projectId, divisionId, {
    id: `tela-${job.jobId}`,
    scope: 'SEGMENT',
    segmentIds: [segmentId],
    ...(shotId ? { shotId } : {}),
    label,
    assetId: result.assetId,
    assetVersionId: result.assetVersionId,
    mimeType,
    source: 'GENERATED',
    createdAt: new Date().toISOString(),
  });

  if (typeof film?.createDailiesTake === 'function') {
    const created = await film.createDailiesTake({
      projectId,
      workId,
      divisionId,
      segmentId,
      segmentIds: [segmentId],
      ...(shotId ? { shotId, scope: 'SETUP' as const } : { scope: 'SEGMENT' as const }),
      assetId: result.assetId,
      assetVersionId: result.assetVersionId,
      label,
      sourceKind: 'GENERATED',
      mimeType,
      durationMs,
      width: job.width,
      height: job.height,
      hasAudio: result.hasAudio,
      autoCircleIfFirst: true,
    });
    if (setAsCircleTake && typeof film.setCircleTake === 'function' && created.take.id) {
      await film.setCircleTake({ projectId, takeId: created.take.id });
    }
  }
  portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
}

export function TelaAttachToShotModal({
  open,
  projectId,
  portfolio,
  job,
  onAttached,
  onClose,
}: {
  readonly open: boolean;
  readonly projectId: string;
  readonly portfolio: PortfolioLoadView;
  readonly job: TelaJobView | null;
  readonly onAttached: (target: {
    workId: string;
    divisionId: string;
    segmentId: string;
    shotId?: string;
  }) => void;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const [selectedPack, setSelectedPack] = useState<string | null>(null);
  const [workId, setWorkId] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [shotId, setShotId] = useState('');
  const [setAsCircle, setSetAsCircle] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const prod = portfolio.production?.state;
  const works = useMemo(
    () => portfolio.sources.works.filter((w) => !w.sourceGap),
    [portfolio.sources.works],
  );

  const grouped = useMemo(() => {
    const packs = new Map<
      string,
      {
        readonly name: string;
        readonly parts: {
          readonly ordinal: number;
          readonly subtitle: string;
          readonly workId: string;
        }[];
      }
    >();
    const standalone: typeof works = [];
    for (const w of works) {
      const part = readWorkPackPart(w.title);
      if (part) {
        const cur = packs.get(part.name) ?? { name: part.name, parts: [] };
        cur.parts.push({ ordinal: part.ordinal, subtitle: part.subtitle, workId: w.id });
        packs.set(part.name, cur);
      } else {
        standalone.push(w);
      }
    }
    for (const pack of packs.values()) {
      pack.parts.sort((a, b) => a.ordinal - b.ordinal);
    }
    return { packs: [...packs.values()], standalone };
  }, [works]);

  useEffect(() => {
    if (!open || !job) return;
    const nextWork = job.workId ?? works[0]?.id ?? '';
    setWorkId(nextWork);
    const matchedWork = works.find((w) => w.id === nextWork);
    const p = matchedWork ? readWorkPackPart(matchedWork.title) : null;
    setSelectedPack(p ? p.name : null);
    setDivisionId(job.divisionId ?? '');
    setSegmentId(job.segmentIds?.[0] ?? '');
    setShotId(job.shotId ?? '');
    setError(null);
  }, [open, job, works]);

  const divisions = useMemo(
    () => portfolio.sources.divisions.filter((d) => d.workId === workId && !d.sourceGap),
    [portfolio.sources.divisions, workId],
  );

  useEffect(() => {
    if (!divisionId || !divisions.some((d) => d.id === divisionId)) {
      setDivisionId(divisions[0]?.id ?? '');
    }
  }, [divisions, divisionId]);

  const segments = useMemo(
    () =>
      (prod?.segments ?? [])
        .filter(
          (s) => s.workId === workId && s.actOrEpisodeId === divisionId && s.state === 'ACTIVE',
        )
        .sort((a, b) => a.order - b.order),
    [prod?.segments, workId, divisionId],
  );

  useEffect(() => {
    if (!segmentId || !segments.some((s) => s.id === segmentId)) {
      setSegmentId(segments[0]?.id ?? '');
    }
  }, [segments, segmentId]);

  const activeShotsBySegmentId = useMemo(() => {
    const map = new Map<string, NonNullable<typeof prod>['shots'][number][]>();
    for (const sh of prod?.shots ?? []) {
      if (sh.state !== 'ACTIVE') continue;
      const list = map.get(sh.segmentId) ?? [];
      list.push(sh);
      map.set(sh.segmentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [prod?.shots]);

  const activeShotsForSelectedSeg = useMemo(
    () => (segmentId ? (activeShotsBySegmentId.get(segmentId) ?? []) : []),
    [segmentId, activeShotsBySegmentId],
  );

  useEffect(() => {
    if (activeShotsForSelectedSeg.length === 0) {
      if (shotId !== '') setShotId('');
      return;
    }
    if (!shotId || !activeShotsForSelectedSeg.some((s) => s.shotId === shotId)) {
      setShotId(activeShotsForSelectedSeg[0]!.shotId);
    }
  }, [activeShotsForSelectedSeg, shotId]);

  if (!open || !job) return null;

  const activePackObj = grouped.packs.find((p) => p.name === selectedPack) ?? null;

  const handleConfirm = async (): Promise<void> => {
    if (!workId || !divisionId || !segmentId || saving) return;
    const effectiveShotId = activeShotsForSelectedSeg.length > 0 && shotId ? shotId : undefined;
    setSaving(true);
    setError(null);
    try {
      await attachTelaJobToShot({
        projectId,
        workId,
        divisionId,
        segmentId,
        ...(effectiveShotId ? { shotId: effectiveShotId } : {}),
        job,
        setAsCircleTake: setAsCircle,
      });
      onAttached({
        workId,
        divisionId,
        segmentId,
        ...(effectiveShotId ? { shotId: effectiveShotId } : {}),
      });
      onClose();
    } catch (reason) {
      setError(describeIpcError(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="tela-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="tela-modal-card"
        role="dialog"
        aria-label="将成片挂回作品集镜头"
        data-testid="tela-attach-shot-modal"
      >
        <div className="tela-drawer-head">
          <div>
            <h3>将成片挂回作品集镜头</h3>
            <p className="tela-muted">
              成片「{job.label}」 · {job.width}×{job.height} · {(job.frames / 24).toFixed(1)}s
            </p>
          </div>
          <button
            type="button"
            className="tela-icon-btn"
            aria-label="关闭挂回弹窗"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="tela-picker-grid">
          <div className="tela-picker-col">
            <div className="tela-drawer-label">作品与分部</div>
            <div className="tela-picker-list">
              {grouped.packs.map((pack) => (
                <div key={pack.name} className="tela-pack-group">
                  <button
                    type="button"
                    className={`tela-picker-item${selectedPack === pack.name ? ' is-active' : ''}`}
                    onClick={() => {
                      setSelectedPack(pack.name);
                      if (pack.parts[0]) setWorkId(pack.parts[0].workId);
                    }}
                  >
                    <strong className="tela-inline-icon">
                      <Icon name="folder" size={12} />
                      <span>{pack.name}</span>
                    </strong>
                    <small>{pack.parts.length} 部</small>
                  </button>
                  {selectedPack === pack.name && activePackObj && (
                    <div className="tela-part-grid">
                      {activePackObj.parts.map((pt) => (
                        <button
                          key={pt.workId}
                          type="button"
                          className={`tela-part-tile${workId === pt.workId ? ' is-active' : ''}`}
                          onClick={() => setWorkId(pt.workId)}
                        >
                          {String(pt.ordinal).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {grouped.standalone.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`tela-picker-item${workId === w.id && !selectedPack ? ' is-active' : ''}`}
                  onClick={() => {
                    setSelectedPack(null);
                    setWorkId(w.id);
                  }}
                >
                  <strong>{w.title}</strong>
                </button>
              ))}
            </div>

            <div className="tela-drawer-label" style={{ marginTop: 10 }}>
              场 / 集 ({divisions.length})
            </div>
            <div className="tela-picker-list">
              {divisions.map((div) => (
                <button
                  key={div.id}
                  type="button"
                  className={`tela-picker-item${divisionId === div.id ? ' is-active' : ''}`}
                  onClick={() => setDivisionId(div.id)}
                >
                  <span>{div.title}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tela-picker-shots">
            <div className="tela-drawer-label">目标镜头分段 ({segments.length})</div>
            {segments.length === 0 ? (
              <p className="tela-muted">当前场 / 集暂无已拆分的镜头。</p>
            ) : (
              <div className="tela-shot-card-list">
                {segments.map((seg) => {
                  const active = segmentId === seg.id;
                  const segShots = activeShotsBySegmentId.get(seg.id) ?? [];
                  return (
                    <div
                      key={seg.id}
                      className={`tela-shot-card${active ? ' is-active' : ''}`}
                    >
                      <button
                        type="button"
                        className="tela-shot-card-btn"
                        onClick={() => setSegmentId(seg.id)}
                      >
                        <div className="tela-shot-card-head">
                          <strong>
                            {segShots.length > 0 ? '节拍' : '镜头'} #{String(seg.order + 1).padStart(2, '0')} · {seg.durationSeconds}s
                          </strong>
                          <span>{active ? '已选中' : '点选'}</span>
                        </div>
                      </button>
                      {active && segShots.length > 0 && (
                        <div className="tela-setup-pills" role="group" aria-label="目标机位选择">
                          {segShots.map((sh) => (
                            <button
                              key={sh.shotId}
                              type="button"
                              className={`tela-mini-btn${shotId === sh.shotId ? ' is-active' : ''}`}
                              onClick={() => setShotId(sh.shotId)}
                            >
                              {sh.cameraSlot ? `${sh.cameraSlot} · ` : ''}
                              {sh.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {error && (
              <p className="tela-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>

        <div className="tela-drawer-foot">
          <label className="tela-inline-label">
            <input
              type="checkbox"
              checked={setAsCircle}
              onChange={(event) => setSetAsCircle(event.target.checked)}
            />
            <span>同时设为该镜头的采用样片</span>
          </label>
          <div className="tela-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="tela-attach-confirm-btn"
              disabled={!workId || !divisionId || !segmentId || saving}
              onClick={() => void handleConfirm()}
            >
              {saving ? '正在挂回…' : '确认挂回镜头'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
