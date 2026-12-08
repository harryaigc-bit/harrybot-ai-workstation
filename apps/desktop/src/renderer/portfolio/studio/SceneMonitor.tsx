import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { Icon } from '../../shell/Icon';
import { formatTimecodeSeconds, type UnifiedShotTake } from './studio-types';
export interface SceneMonitorProps {
  readonly aspectRatioCss: string;
  readonly mainVideoRef: React.RefObject<HTMLVideoElement>;
  readonly cutawayVideoRef: React.RefObject<HTMLVideoElement>;
  readonly activeMonitorVideoUrl: string | null;
  readonly activeCutawayUrl: string | null;
  readonly selectedSegment: PortfolioSegment | null;
  readonly selectedIndex: number;
  readonly totalShots: number;
  readonly activeTake: UnifiedShotTake | null;
  readonly activeSegmentTakes: readonly UnifiedShotTake[];
  readonly scenePlaying: boolean;
  readonly setScenePlaying: (v: boolean) => void;
  readonly isMainPaused: boolean;
  readonly onVideoPlayStateChange?: (paused: boolean) => void;
  readonly monitorTimeSec: number;
  readonly setMonitorTimeSec: (t: number) => void;
  readonly totalSceneDurationSec: number;
  readonly selectedShotStartSec: number;
  readonly onVideoEnded: () => void;
  readonly hasAnyReadyTake: boolean;
  readonly onTogglePlayScene: () => void;
  readonly onTogglePlayShot: () => void;
  readonly onSelectOrCircleTake: (segment: PortfolioSegment, take: UnifiedShotTake, circle: boolean) => Promise<void>;
  readonly onShootTake: (segment: PortfolioSegment) => Promise<boolean>;
  readonly onImportTakeVideo: (segment: PortfolioSegment) => Promise<void>;
  readonly readOnly: boolean;
  readonly shootingBusy: boolean;
}
export function SceneMonitor(props: SceneMonitorProps): React.ReactElement {
  const {
    aspectRatioCss,
    mainVideoRef,
    cutawayVideoRef,
    activeMonitorVideoUrl,
    activeCutawayUrl,
    selectedSegment,
    selectedIndex,
    totalShots,
    activeTake,
    activeSegmentTakes,
    scenePlaying,
    isMainPaused,
    onVideoPlayStateChange,
    monitorTimeSec,
    setMonitorTimeSec,
    totalSceneDurationSec,
    selectedShotStartSec,
    onVideoEnded,
    hasAnyReadyTake,
    onTogglePlayScene,
    onTogglePlayShot,
    onSelectOrCircleTake,
    onShootTake,
    onImportTakeVideo,
    readOnly,
    shootingBusy,
  } = props;
  const shotLabel = selectedSegment ? String(selectedSegment.order + 1).padStart(2, '0') : '--';
  const currentSceneSec = selectedShotStartSec + monitorTimeSec;
  const progressPct =
    totalSceneDurationSec > 0
      ? Math.min(100, Math.max(0, (currentSceneSec / totalSceneDurationSec) * 100))
      : 0;
  return (
    <div className="clean-monitor-col">
      <div className="clean-cinema-frame" style={{ aspectRatio: aspectRatioCss }}>
        {activeMonitorVideoUrl ? (
          <video
            ref={mainVideoRef}
            key={`${selectedSegment?.id ?? 'none'}:${activeMonitorVideoUrl}`}
            src={activeMonitorVideoUrl}
            controls
            autoPlay={scenePlaying}
            preload="metadata"
            onTimeUpdate={(e) => setMonitorTimeSec(e.currentTarget.currentTime)}
            onPlay={() => onVideoPlayStateChange?.(false)}
            onPause={() => onVideoPlayStateChange?.(true)}
            onEnded={onVideoEnded}
          />
        ) : (
          <div className="clean-cinema-placeholder">
            <div className="clean-cinema-play-orb">
              <Icon name="play" size={20} />
            </div>
            <span>
              {selectedSegment ? `镜头 ${shotLabel} · 待拍画面` : '请选择镜头'}
            </span>
          </div>
        )}
        {activeCutawayUrl && (
          <video
            ref={cutawayVideoRef}
            className="clean-cinema-cutaway-layer"
            src={activeCutawayUrl}
            muted
            playsInline
            preload="metadata"
          />
        )}
        {selectedSegment && (
          <div className="clean-cinema-hud-top">
            <div className="clean-hud-badges">
              <span className="clean-hud-pill">
                {String(selectedIndex + 1).padStart(2, '0')} / {String(totalShots).padStart(2, '0')}
              </span>
              {activeTake?.isCircleTake && (
                <span className="clean-hud-pill is-gold">
                  <Icon name="starFill" size={11} />
                  <span>采用条</span>
                </span>
              )}
            </div>
            <span className="clean-hud-timecode">
              {formatTimecodeSeconds(currentSceneSec)} / {formatTimecodeSeconds(totalSceneDurationSec)}
            </span>
          </div>
        )}
        <div className="clean-cinema-progress">
          <div className="clean-cinema-progress-track">
            <div className="clean-cinema-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </div>

      <div className="clean-transport-bar" data-testid="clean-takes-bar">
        <div className="clean-playback-group">
          <button
            type="button"
            className="clean-pill-btn"
            disabled={!activeMonitorVideoUrl}
            title="播放 / 暂停当前镜头（Space）"
            onClick={onTogglePlayShot}
          >
            <Icon name={isMainPaused ? 'play' : 'pause'} size={13} />
            <span>{isMainPaused ? '播本镜' : '暂停'}</span>
          </button>
          <button
            type="button"
            className={`clean-pill-btn${scenePlaying ? ' is-charcoal' : ''}`}
            disabled={!hasAnyReadyTake}
            onClick={onTogglePlayScene}
          >
            <Icon name={scenePlaying ? 'pause' : 'skip'} size={13} />
            <span>{scenePlaying ? '停止连播' : '整场连播'}</span>
          </button>
        </div>

        <div className="clean-takes-group">
          <span className="clean-takes-label">样片</span>
          {activeSegmentTakes.length === 0 ? (
            <span className="clean-takes-label">暂无样片</span>
          ) : (
            activeSegmentTakes.map((take, idx) => {
              const isCurrent = activeTake?.id === take.id;
              return (
                <div
                  key={take.id}
                  className={`clean-take-pill${isCurrent ? ' is-active' : ''}${take.isCircleTake ? ' is-circled' : ''}`}
                >
                  <button
                    type="button"
                    className="clean-take-select-btn"
                    onClick={() =>
                      selectedSegment && void onSelectOrCircleTake(selectedSegment, take, false)
                    }
                  >
                    第 {idx + 1} 条
                  </button>
                  <button
                    type="button"
                    className={`clean-take-star${take.isCircleTake ? ' is-circled' : ''}`}
                    data-testid={`clean-take-star-${idx}`}
                    aria-label={`设第${idx + 1}条为采用`}
                    title="标星设为本镜头采用条（快捷键 S）"
                    disabled={readOnly}
                    onClick={() =>
                      selectedSegment && void onSelectOrCircleTake(selectedSegment, take, true)
                    }
                  >
                    <Icon name={take.isCircleTake ? 'starFill' : 'star'} size={12} />
                  </button>
                </div>
              );
            })
          )}
          <button
            type="button"
            className="clean-mini-pill is-dashed"
            disabled={!selectedSegment || readOnly || shootingBusy}
            onClick={() => selectedSegment && void onShootTake(selectedSegment)}
          >
            <Icon name="plus" size={11} />
            <span>再拍</span>
          </button>
          <button
            type="button"
            className="clean-mini-pill is-dashed"
            disabled={!selectedSegment || readOnly}
            onClick={() => selectedSegment && void onImportTakeVideo(selectedSegment)}
          >
            导入本地
          </button>
        </div>
      </div>
    </div>
  );
}
