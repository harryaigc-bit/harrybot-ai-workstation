import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssemblyClipDto } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment, SegmentShotBinding } from '@hairuibo/portfolio-domain';
import { Icon } from '../../shell/Icon';
import type { FilmShootingMode } from '../film-pipeline/PortfolioFilmStepper';
import { PortfolioDirectorReference } from '../portfolio-director-reference';
import type { PortfolioUiState } from '../portfolio-ui-state';
import { durationLabel } from '../portfolio-view-props';
import type { UnifiedShotTake } from './studio-types';

export interface ShotFilmstripProps {
  readonly state: PortfolioUiState;
  readonly orderedSegments: readonly PortfolioSegment[];
  readonly selectedSegment: PortfolioSegment | null;
  readonly selectedSegmentId: string | null;
  readonly totalSceneDurationSec: number;
  readonly scriptEstimatedSeconds: number | null;
  readonly workKind?: 'MOVIE' | 'SHORT_DRAMA';
  readonly shootingMode: FilmShootingMode;
  readonly onChangeShootingMode: (mode: FilmShootingMode) => void;
  readonly readOnly: boolean;
  readonly batchShooting: boolean;
  readonly shootingSegmentId: string | null;
  readonly shootingShotId?: string | null;
  readonly isCoverageScene?: boolean;
  readonly shotsBySegmentId?: ReadonlyMap<string, readonly SegmentShotBinding[]>;
  readonly activeShotId?: string | null;
  readonly preferredTakeForShot?: (shotId: string) => UnifiedShotTake | null;
  readonly onSelectShot?: (segId: string, shotId: string) => void;
  readonly onAddSetupToBeat?: (segId: string) => Promise<void>;
  readonly onBatchShootMasters?: () => Promise<void>;
  readonly onBatchShootSubSetups?: () => Promise<void>;
  readonly preferredTakeForSegment: (segId: string) => UnifiedShotTake | null;
  readonly renderThumb: (seg: PortfolioSegment, take: UnifiedShotTake | null) => React.ReactNode;
  readonly cutClips: readonly AssemblyClipDto[];
  readonly onSelectSegment: (segId: string) => void;
  readonly onRequestResplit: () => void;
  readonly onBatchShoot: () => Promise<void>;
  readonly onCancelBatch: () => void;
  readonly onOpenAddCutaway: () => void;
  readonly onRemoveCutaway: (clipId: string) => Promise<void>;
}

const PX_PER_SEC = 14;
const CARD_GAP = 6;
const RANGE_CHUNK = 10;

export function ShotFilmstrip(props: ShotFilmstripProps): React.ReactElement {
  const {
    state,
    orderedSegments,
    selectedSegment,
    selectedSegmentId,
    totalSceneDurationSec,
    scriptEstimatedSeconds,
    workKind = 'MOVIE',
    shootingMode,
    onChangeShootingMode,
    readOnly,
    batchShooting,
    shootingSegmentId,
    shootingShotId = null,
    isCoverageScene = false,
    shotsBySegmentId,
    activeShotId = null,
    preferredTakeForShot,
    onSelectShot,
    onAddSetupToBeat,
    onBatchShootMasters,
    onBatchShootSubSetups,
    preferredTakeForSegment,
    renderThumb,
    cutClips,
    onSelectSegment,
    onRequestResplit,
    onBatchShoot,
    onCancelBatch,
    onOpenAddCutaway,
    onRemoveCutaway,
  } = props;

  const [onlyUnshot, setOnlyUnshot] = useState(false);
  const [directorOpen, setDirectorOpen] = useState(false);
  const [cutawayPopoverSegId, setCutawayPopoverSegId] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!directorOpen && !cutawayPopoverSegId) return undefined;
    const onDown = (event: MouseEvent): void => {
      if (sectionRef.current && !sectionRef.current.contains(event.target as Node)) {
        setDirectorOpen(false);
        setCutawayPopoverSegId(null);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setDirectorOpen(false);
        setCutawayPopoverSegId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [directorOpen, cutawayPopoverSegId]);

  const v2BySegment = useMemo(() => {
    const map = new Map<string, AssemblyClipDto[]>();
    for (const c of cutClips) {
      if (c.trackId !== 'V2' || !c.segmentId) continue;
      const list = map.get(c.segmentId) ?? [];
      list.push(c);
      map.set(c.segmentId, list);
    }
    return map;
  }, [cutClips]);

  const allCoverageShots = useMemo(
    () =>
      isCoverageScene && shotsBySegmentId
        ? orderedSegments.flatMap((seg) => shotsBySegmentId.get(seg.id) ?? [])
        : [],
    [isCoverageScene, shotsBySegmentId, orderedSegments],
  );
  const masterRemain = useMemo(
    () =>
      allCoverageShots.filter(
        (sh) =>
          (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') &&
          !preferredTakeForShot?.(sh.shotId),
      ).length,
    [allCoverageShots, preferredTakeForShot],
  );
  const subRemain = useMemo(
    () =>
      allCoverageShots.filter(
        (sh) =>
          sh.coverageRole !== 'MASTER' &&
          sh.coverageRole !== 'WIDE' &&
          !preferredTakeForShot?.(sh.shotId),
      ).length,
    [allCoverageShots, preferredTakeForShot],
  );

  const remainingUnshot = isCoverageScene
    ? masterRemain + subRemain
    : orderedSegments.filter((seg) => !preferredTakeForSegment(seg.id)).length;
  const displayedSegments = useMemo(
    () =>
      onlyUnshot
        ? orderedSegments.filter((seg) => {
            if (isCoverageScene && shotsBySegmentId) {
              const shots = shotsBySegmentId.get(seg.id) ?? [];
              return shots.some((sh) => !preferredTakeForShot?.(sh.shotId));
            }
            return !preferredTakeForSegment(seg.id);
          })
        : orderedSegments,
    [
      onlyUnshot,
      orderedSegments,
      preferredTakeForSegment,
      isCoverageScene,
      shotsBySegmentId,
      preferredTakeForShot,
    ],
  );

  const durationMatchesScript =
    scriptEstimatedSeconds !== null &&
    Math.abs(totalSceneDurationSec - scriptEstimatedSeconds) < 0.5;
  const tickStepSec = totalSceneDurationSec > 180 ? 30 : totalSceneDurationSec > 60 ? 15 : 10;
  let cursorLeft = 2;
  const cardWidths = displayedSegments.map((seg) => {
    if (isCoverageScene && shotsBySegmentId) {
      const setupCount = (shotsBySegmentId.get(seg.id) ?? []).length;
      if (setupCount > 0) return Math.max(124, setupCount * 101 + 38);
    }
    return Math.max(68, Math.round(seg.durationSeconds * PX_PER_SEC));
  });
  const ticks: { readonly left: number; readonly label: string }[] = [];
  let accumSec = 0;
  let nextTickAt = 0;
  displayedSegments.forEach((seg, idx) => {
    while (nextTickAt <= accumSec + seg.durationSeconds + 0.01) {
      const ratio =
        seg.durationSeconds > 0 ? Math.max(0, (nextTickAt - accumSec) / seg.durationSeconds) : 0;
      const x = Math.round(cursorLeft + ratio * (cardWidths[idx] ?? 68));
      const m = Math.floor(nextTickAt / 60);
      const s = nextTickAt % 60;
      ticks.push({ left: x, label: `${m}:${String(s).padStart(2, '0')}` });
      nextTickAt += tickStepSec;
    }
    accumSec += seg.durationSeconds;
    cursorLeft += (cardWidths[idx] ?? 68) + CARD_GAP;
  });

  const rangeChunks = useMemo(() => {
    if (orderedSegments.length <= 12) return [];
    const chunks: { readonly label: string; readonly firstSegId: string }[] = [];
    for (let i = 0; i < orderedSegments.length; i += RANGE_CHUNK) {
      const start = i + 1;
      const end = Math.min(orderedSegments.length, i + RANGE_CHUNK);
      const firstSeg = orderedSegments[i];
      if (firstSeg) {
        chunks.push({
          label: start === end ? `${start}` : `${start}-${end}`,
          firstSegId: firstSeg.id,
        });
      }
    }
    return chunks;
  }, [orderedSegments]);

  const jumpToShot = (segId: string): void => {
    if (onlyUnshot) setOnlyUnshot(false);
    onSelectSegment(segId);
    window.requestAnimationFrame(() => {
      cardRefs.current[segId]?.scrollIntoView({
        behavior: 'smooth',
        inline: 'start',
        block: 'nearest',
      });
    });
  };

  return (
    <section ref={sectionRef} className="clean-filmstrip-section" data-testid="clean-filmstrip">
      <div className="clean-filmstrip-head">
        <div className="clean-filmstrip-title-group">
          <span className="clean-filmstrip-title">
            {isCoverageScene ? '多角度节拍轨' : '镜头带'}
          </span>
          <span className="clean-filmstrip-summary">
            <span>
              {isCoverageScene
                ? `${orderedSegments.length} 节拍 · ${allCoverageShots.length} 机位 · ${durationLabel(totalSceneDurationSec)}`
                : `${orderedSegments.length} 镜 · ${durationLabel(totalSceneDurationSec)}`}
            </span>
            {scriptEstimatedSeconds !== null && (
              <span className={`clean-align-pill ${durationMatchesScript ? 'is-ok' : 'is-warn'}`}>
                {durationMatchesScript ? (
                  <>
                    <Icon name="check" size={11} />
                    <span>一致</span>
                  </>
                ) : (
                  <span>剧本 {durationLabel(scriptEstimatedSeconds)}</span>
                )}
              </span>
            )}
          </span>

          {rangeChunks.length > 0 && (
            <div className="clean-range-jumps" role="group" aria-label="分段快跳">
              {rangeChunks.map((chunk) => (
                <button
                  key={chunk.label}
                  type="button"
                  className="clean-mini-pill"
                  onClick={() => jumpToShot(chunk.firstSegId)}
                >
                  {chunk.label}
                </button>
              ))}
            </div>
          )}

          {orderedSegments.length > 12 && (
            <button
              type="button"
              className={`clean-mini-pill${onlyUnshot ? ' is-active' : ''}`}
              onClick={() => setOnlyUnshot((v) => !v)}
            >
              仅看未成片 ({remainingUnshot})
            </button>
          )}
        </div>

        <div className="clean-filmstrip-actions">
          {workKind !== 'SHORT_DRAMA' && (
            <div className="seg" role="group" aria-label="拍摄模式">
              <button
                type="button"
                aria-pressed={shootingMode === 'single'}
                onClick={() => onChangeShootingMode('single')}
              >
                单机位
              </button>
              <button
                type="button"
                aria-pressed={shootingMode === 'multi'}
                onClick={() => onChangeShootingMode('multi')}
              >
                多角度
              </button>
            </div>
          )}

          <div className="clean-popover-wrap">
            <button
              type="button"
              className="clean-mini-pill"
              data-testid="clean-director-ref-btn"
              aria-expanded={directorOpen}
              onClick={() => {
                setDirectorOpen((v) => !v);
                setCutawayPopoverSegId(null);
              }}
            >
              📈 导演参考 ▾
            </button>
            {directorOpen && (
              <div
                className="clean-popover is-up clean-director-popover"
                role="dialog"
                aria-label="导演情绪与八维参考"
              >
                <PortfolioDirectorReference
                  wide
                  state={state}
                  segmentId={selectedSegmentId}
                  segmentLabel={selectedSegment ? `镜头 #${selectedSegment.order + 1}` : undefined}
                />
              </div>
            )}
          </div>

          <button
            type="button"
            className="clean-mini-pill"
            disabled={readOnly || batchShooting}
            onClick={onRequestResplit}
          >
            重拆镜头
          </button>
          {batchShooting ? (
            <button type="button" className="clean-mini-pill is-active" onClick={onCancelBatch}>
              停止批量
            </button>
          ) : isCoverageScene ? (
            <>
              <button
                type="button"
                className="clean-pill-btn is-charcoal"
                style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                data-testid="clean-batch-masters-btn"
                disabled={readOnly || masterRemain === 0}
                onClick={() => void onBatchShootMasters?.()}
              >
                {masterRemain > 0 ? `先拍全场 A机全景 (${masterRemain})` : 'A机全景已齐'}
              </button>
              <button
                type="button"
                className="clean-mini-pill"
                data-testid="clean-batch-subs-btn"
                disabled={readOnly || subRemain === 0}
                onClick={() => void onBatchShootSubSetups?.()}
              >
                {subRemain > 0 ? `补拍副机位 (${subRemain})` : '副机位已齐'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="clean-pill-btn is-charcoal"
              style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
              data-testid="clean-batch-shoot-btn"
              disabled={readOnly || remainingUnshot === 0}
              onClick={() => void onBatchShoot()}
            >
              {remainingUnshot > 0 ? `批量拍 ${remainingUnshot} 镜` : '本场已拍完'}
            </button>
          )}
        </div>
      </div>

      <div className="clean-filmstrip-scroll">
        <div className="clean-filmstrip-inner">
          <div className="clean-filmstrip-ruler" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={`${tick.label}:${tick.left}`}
                className="clean-ruler-tick"
                style={{ left: tick.left }}
              >
                {tick.label}
              </span>
            ))}
          </div>
          <div className="clean-filmstrip-track" role="listbox" aria-label="镜头列表">
            {displayedSegments.map((seg, idx) => {
              const isSelected = seg.id === selectedSegmentId;
              const beatSetups = shotsBySegmentId?.get(seg.id) ?? [];
              if (isCoverageScene && beatSetups.length > 0) {
                return (
                  <div
                    key={seg.id}
                    ref={(el) => {
                      cardRefs.current[seg.id] = el;
                    }}
                    className={`clean-beat-pod${isSelected ? ' is-active' : ''}`}
                    data-testid={`clean-beat-pod-${seg.order + 1}`}
                  >
                    <div className="clean-beat-pod-head">
                      <strong>
                        节拍{String(seg.order + 1).padStart(2, '0')} · {seg.durationSeconds.toFixed(1)}s
                      </strong>
                      <span>{beatSetups.length}机位</span>
                    </div>
                    <div className="clean-beat-pod-cards">
                      {beatSetups.map((shot, sIdx) => {
                        const isShotSelected = isSelected && shot.shotId === activeShotId;
                        const isShotShooting = shot.shotId === shootingShotId;
                        const shotTake = preferredTakeForShot?.(shot.shotId) ?? null;
                        const dotCls = shotTake?.isCircleTake
                          ? 'is-circled'
                          : shotTake
                            ? 'is-ready'
                            : 'is-pending';
                        const slotPrefix = shot.cameraSlot
                          ? shot.cameraSlot.replace(/^CAM_/iu, '').replace(/机$/u, '')
                          : String.fromCharCode(65 + sIdx);
                        const durVal = shot.coverageDurationSec ?? seg.durationSeconds;
                        return (
                          <button
                            key={shot.shotId}
                            type="button"
                            role="option"
                            aria-selected={isShotSelected}
                            aria-label={`节拍 ${seg.order + 1} ${shot.label} ${durVal.toFixed(1)}秒`}
                            className={`clean-setup-card${isShotSelected ? ' is-selected' : ''}${isShotShooting ? ' is-shooting' : ''}`}
                            onClick={() => onSelectShot?.(seg.id, shot.shotId)}
                          >
                            <div className={`clean-setup-thumb${shotTake ? '' : ' is-pending'}`}>
                              {renderThumb(seg, shotTake)}
                            </div>
                            <div className="clean-setup-meta">
                              <span className="clean-setup-label" title={shot.label}>
                                {slotPrefix} {shot.label}
                              </span>
                              <span className="clean-shot-dur">
                                <span>{durVal.toFixed(1)}s</span>
                                <span className={`clean-status-dot ${dotCls}`} aria-hidden="true" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                      {onAddSetupToBeat && (
                        <button
                          type="button"
                          className="clean-setup-add-btn"
                          disabled={readOnly || batchShooting}
                          title="为本节拍追加副机位"
                          aria-label={`为节拍 ${seg.order + 1} 追加副机位`}
                          onClick={() => void onAddSetupToBeat(seg.id)}
                        >
                          <Icon name="plus" size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }
              const isShooting = seg.id === shootingSegmentId;
              const prefTake = preferredTakeForSegment(seg.id);
              const cutaways = v2BySegment.get(seg.id) ?? [];
              const showCutawayBadge = !isCoverageScene && cutaways.length > 0;
              const dotClass = prefTake?.isCircleTake
                ? 'is-circled'
                : prefTake
                  ? 'is-ready'
                  : 'is-pending';
              const statusText = prefTake?.isCircleTake ? '已采用' : prefTake ? '有样片' : '待拍';
              return (
                <div
                  key={seg.id}
                  ref={(el) => {
                    cardRefs.current[seg.id] = el;
                  }}
                  className="clean-shot-card-wrap"
                  style={{ width: cardWidths[idx] ?? 68 }}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={`镜头 ${seg.order + 1}，${seg.durationSeconds.toFixed(1)} 秒，${statusText}`}
                    className={`clean-shot-card${isSelected ? ' is-selected' : ''}${isShooting ? ' is-shooting' : ''}`}
                    onClick={() => onSelectSegment(seg.id)}
                  >
                    <div className={`clean-shot-thumb${prefTake ? '' : ' is-pending'}`}>
                      {renderThumb(seg, prefTake)}
                    </div>
                    <div className="clean-shot-meta">
                      <span>{String(seg.order + 1).padStart(2, '0')}</span>
                      <span className="clean-shot-dur">
                        <span>{seg.durationSeconds.toFixed(1)}s</span>
                        <span className={`clean-status-dot ${dotClass}`} aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                  {showCutawayBadge && (
                    <button
                      type="button"
                      className="clean-shot-cutaway-badge"
                      title={cutaways.length > 0 ? `${cutaways.length} 个特写切镜` : '补拍特写切镜'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSegment(seg.id);
                        setCutawayPopoverSegId((cur) => (cur === seg.id ? null : seg.id));
                        setDirectorOpen(false);
                      }}
                    >
                      ⧉{cutaways.length > 0 ? cutaways.length : ''}
                    </button>
                  )}
                  {cutawayPopoverSegId === seg.id && (
                    <div
                      className="clean-popover is-up clean-cutaway-popover"
                      role="dialog"
                      aria-label="特写补拍切镜管理"
                    >
                      <strong>镜头 #{seg.order + 1} 特写切镜</strong>
                      {cutaways.length === 0 ? (
                        <div className="clean-target-hint">暂无特写遮盖切镜</div>
                      ) : (
                        cutaways.map((clip) => (
                          <div key={clip.id} className="clean-cutaway-chip">
                            <span>{clip.label || '特写切镜'}</span>
                            <button
                              type="button"
                              className="clean-cutaway-remove"
                              aria-label={`移除${clip.label}`}
                              onClick={() => void onRemoveCutaway(clip.id)}
                            >
                              <Icon name="close" size={12} />
                            </button>
                          </div>
                        ))
                      )}
                      <button
                        type="button"
                        className="clean-mini-pill is-dashed"
                        data-testid="clean-add-cutaway-btn"
                        disabled={readOnly}
                        onClick={() => {
                          setCutawayPopoverSegId(null);
                          onOpenAddCutaway();
                        }}
                      >
                        <Icon name="plus" size={11} />
                        <span>补拍特写切镜</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
