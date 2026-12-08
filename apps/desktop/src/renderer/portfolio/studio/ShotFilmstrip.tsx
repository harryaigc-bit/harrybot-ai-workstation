import type { AssemblyClipDto } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { Icon } from '../../shell/Icon';
import type { FilmShootingMode } from '../film-pipeline/PortfolioFilmStepper';
import { durationLabel } from '../portfolio-view-props';
import type { UnifiedShotTake } from './studio-types';
export interface ShotFilmstripProps {
  readonly orderedSegments: readonly PortfolioSegment[];
  readonly selectedSegment: PortfolioSegment | null;
  readonly selectedSegmentId: string | null;
  readonly totalSceneDurationSec: number;
  readonly scriptEstimatedSeconds: number | null;
  readonly shootingMode: FilmShootingMode;
  readonly onChangeShootingMode: (mode: FilmShootingMode) => void;
  readonly readOnly: boolean;
  readonly batchShooting: boolean;
  readonly shootingSegmentId: string | null;
  readonly preferredTakeForSegment: (segId: string) => UnifiedShotTake | null;
  readonly renderThumb: (seg: PortfolioSegment, take: UnifiedShotTake | null) => React.ReactNode;
  readonly v2CutawaysForSelected: readonly {
    readonly clip: AssemblyClipDto;
    readonly startSec: number;
    readonly endSec: number;
  }[];
  readonly onSelectSegment: (segId: string) => void;
  readonly onRequestResplit: () => void;
  readonly onBatchShoot: () => Promise<void>;
  readonly onCancelBatch: () => void;
  readonly onOpenAddCutaway: () => void;
  readonly onRemoveCutaway: (clipId: string) => Promise<void>;
}
const PX_PER_SEC = 14;
const CARD_GAP = 6;
export function ShotFilmstrip(props: ShotFilmstripProps): React.ReactElement {
  const {
    orderedSegments,
    selectedSegment,
    selectedSegmentId,
    totalSceneDurationSec,
    scriptEstimatedSeconds,
    shootingMode,
    onChangeShootingMode,
    readOnly,
    batchShooting,
    shootingSegmentId,
    preferredTakeForSegment,
    renderThumb,
    v2CutawaysForSelected,
    onSelectSegment,
    onRequestResplit,
    onBatchShoot,
    onCancelBatch,
    onOpenAddCutaway,
    onRemoveCutaway,
  } = props;
  const remainingUnshot = orderedSegments.filter((seg) => !preferredTakeForSegment(seg.id)).length;
  const durationMatchesScript =
    scriptEstimatedSeconds !== null && Math.abs(totalSceneDurationSec - scriptEstimatedSeconds) < 0.5;
  const tickStepSec = totalSceneDurationSec > 180 ? 30 : totalSceneDurationSec > 60 ? 15 : 10;
  let cursorLeft = 2;
  const cardWidths = orderedSegments.map((seg) =>
    Math.max(68, Math.round(seg.durationSeconds * PX_PER_SEC)),
  );
  const ticks: { readonly left: number; readonly label: string }[] = [];
  let accumSec = 0;
  let nextTickAt = 0;
  orderedSegments.forEach((seg, idx) => {
    while (nextTickAt <= accumSec + seg.durationSeconds + 0.01) {
      const ratio = seg.durationSeconds > 0 ? Math.max(0, (nextTickAt - accumSec) / seg.durationSeconds) : 0;
      const x = Math.round(cursorLeft + ratio * (cardWidths[idx] ?? 68));
      const m = Math.floor(nextTickAt / 60);
      const s = nextTickAt % 60;
      ticks.push({ left: x, label: `${m}:${String(s).padStart(2, '0')}` });
      nextTickAt += tickStepSec;
    }
    accumSec += seg.durationSeconds;
    cursorLeft += (cardWidths[idx] ?? 68) + CARD_GAP;
  });
  return (
    <section className="clean-filmstrip-section" data-testid="clean-filmstrip">
      <div className="clean-filmstrip-head">
        <div className="clean-filmstrip-title-group">
          <span className="clean-filmstrip-title">本场镜头带</span>
          <span className="clean-filmstrip-summary">
            <span>
              {orderedSegments.length} 镜 · {durationLabel(totalSceneDurationSec)}
            </span>
            {scriptEstimatedSeconds !== null && (
              <span className={`clean-align-pill ${durationMatchesScript ? 'is-ok' : 'is-warn'}`}>
                {durationMatchesScript ? (
                  <>
                    <Icon name="check" size={11} />
                    <span>与剧本一致</span>
                  </>
                ) : (
                  <span>剧本标注 {durationLabel(scriptEstimatedSeconds)}</span>
                )}
              </span>
            )}
          </span>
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
        </div>
        <div className="clean-filmstrip-actions">
          <button
            type="button"
            className="clean-pill-btn"
            disabled={readOnly || batchShooting}
            onClick={onRequestResplit}
          >
            重拆镜头
          </button>
          {batchShooting ? (
            <button type="button" className="clean-pill-btn" onClick={onCancelBatch}>
              停止批量
            </button>
          ) : (
            <button
              type="button"
              className="clean-pill-btn is-charcoal"
              data-testid="clean-batch-shoot-btn"
              disabled={readOnly || remainingUnshot === 0}
              onClick={() => void onBatchShoot()}
            >
              {remainingUnshot > 0 ? `批量拍完剩余 ${remainingUnshot} 镜` : '本场已拍完'}
            </button>
          )}
        </div>
      </div>

      <div className="clean-filmstrip-scroll">
        <div className="clean-filmstrip-inner">
          <div className="clean-filmstrip-ruler" aria-hidden="true">
            {ticks.map((tick) => (
              <span key={`${tick.label}:${tick.left}`} className="clean-ruler-tick" style={{ left: tick.left }}>
                {tick.label}
              </span>
            ))}
          </div>
          <div className="clean-filmstrip-track" role="listbox" aria-label="镜头列表">
            {orderedSegments.map((seg, idx) => {
              const isSelected = seg.id === selectedSegmentId;
              const isShooting = seg.id === shootingSegmentId;
              const prefTake = preferredTakeForSegment(seg.id);
              const dotClass = prefTake?.isCircleTake
                ? 'is-circled'
                : prefTake
                  ? 'is-ready'
                  : 'is-pending';
              const statusText = prefTake?.isCircleTake ? '已采用' : prefTake ? '有样片' : '待拍';
              return (
                <button
                  key={seg.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-label={`镜头 ${seg.order + 1}，${seg.durationSeconds.toFixed(1)} 秒，${statusText}`}
                  className={`clean-shot-card${isSelected ? ' is-selected' : ''}${isShooting ? ' is-shooting' : ''}`}
                  style={{ width: cardWidths[idx] ?? 68 }}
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
              );
            })}
          </div>
        </div>
      </div>

      <div className="clean-filmstrip-legend">
        <span className="clean-legend-item">
          <span className="clean-status-dot is-circled" aria-hidden="true" />
          已采用
        </span>
        <span className="clean-legend-item">
          <span className="clean-status-dot is-ready" aria-hidden="true" />
          有样片
        </span>
        <span className="clean-legend-item">
          <span className="clean-status-dot is-pending" aria-hidden="true" />
          待拍
        </span>
        <span className="clean-legend-tip">卡片宽度与镜头时长成正比 · ←/→ 切换镜头</span>
      </div>

      {shootingMode === 'multi' && selectedSegment && (
        <div className="clean-cutaway-row" data-testid="clean-cutaway-row">
          <span className="clean-takes-label">特写遮盖层：</span>
          {v2CutawaysForSelected.map(({ clip, startSec, endSec }) => (
            <span key={clip.id} className="clean-cutaway-chip">
              <span>
                {clip.label} ({startSec.toFixed(1)}s–{endSec.toFixed(1)}s)
              </span>
              <button
                type="button"
                className="clean-cutaway-remove"
                aria-label={`移除${clip.label}`}
                onClick={() => void onRemoveCutaway(clip.id)}
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          <button
            type="button"
            className="clean-mini-pill is-dashed"
            data-testid="clean-add-cutaway-btn"
            disabled={readOnly}
            onClick={onOpenAddCutaway}
          >
            <Icon name="plus" size={11} />
            <span>补拍特写切镜</span>
          </button>
        </div>
      )}
    </section>
  );
}
