import type { CSSProperties } from 'react';
import type { PortfolioSegment, SegmentShotBinding } from '@hairuibo/portfolio-domain';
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
  readonly onSelectOrCircleTake: (
    segment: PortfolioSegment,
    take: UnifiedShotTake,
    circle: boolean,
  ) => Promise<void>;
  readonly onShootTake: (segment: PortfolioSegment) => Promise<boolean>;
  readonly onImportTakeVideo: (segment: PortfolioSegment) => Promise<void>;
  readonly readOnly: boolean;
  readonly shootingBusy: boolean;
  readonly isCoverageScene?: boolean;
  readonly previewMode?: 'shot' | 'roughcut';
  readonly onChangePreviewMode?: (mode: 'shot' | 'roughcut') => void;
  readonly beatSetups?: readonly SegmentShotBinding[];
  readonly activeShot?: SegmentShotBinding | null;
  readonly onSelectShot?: (shotId: string) => void;
  readonly preferredTakeForShot?: (shotId: string) => UnifiedShotTake | null;
  readonly roughCutSubUrl?: string | null;
  readonly roughCutSubVideoRef?: React.RefObject<HTMLVideoElement>;
  readonly activeSetupLabel?: string | null;
}

function numericAspectFromCss(css: string): number {
  const parts = css.split('/').map((p) => Number(p.trim()));
  const w = parts[0];
  const h = parts[1];
  if (w && h && Number.isFinite(w) && Number.isFinite(h) && h > 0) {
    return w / h;
  }
  return 16 / 9;
}

function shortRoleTag(setup: SegmentShotBinding, idx: number): string {
  const slot = setup.cameraSlot
    ? setup.cameraSlot.replace(/^(CAM_)/iu, '').replace(/机$/u, '')
    : String.fromCharCode(65 + idx);
  const roleMap: Readonly<Record<string, string>> = {
    MASTER: '全',
    WIDE: '广',
    OTS: '过',
    MCU: '近',
    CU: '特',
    REACTION: '反',
    INSERT: '插',
    CUSTOM: '自',
  };
  const roleChar = (setup.coverageRole && roleMap[setup.coverageRole]) || '镜';
  return `${slot}${roleChar}`;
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
    isCoverageScene = false,
    previewMode = 'shot',
    onChangePreviewMode,
    beatSetups = [],
    activeShot = null,
    onSelectShot,
    preferredTakeForShot,
    roughCutSubUrl = null,
    roughCutSubVideoRef,
    activeSetupLabel = null,
  } = props;

  const shotLabel = selectedSegment ? String(selectedSegment.order + 1).padStart(2, '0') : '--';
  const currentSceneSec = selectedShotStartSec + monitorTimeSec;
  const progressPct =
    totalSceneDurationSec > 0
      ? Math.min(100, Math.max(0, (currentSceneSec / totalSceneDurationSec) * 100))
      : 0;
  const arNumeric = numericAspectFromCss(aspectRatioCss);

  return (
    <div className="clean-monitor-col">
      <div className="clean-cinema-frame">
        <div
          className="clean-cinema-viewport"
          style={
            {
              aspectRatio: aspectRatioCss,
              '--clean-ar-num': String(arNumeric),
            } as CSSProperties
          }
        >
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
                {selectedSegment
                  ? activeShot
                    ? `节拍 #${shotLabel} · ${activeShot.label} · 待拍画面`
                    : `镜头 #${shotLabel} · 待拍画面`
                  : '请选择镜头'}
              </span>
            </div>
          )}
          {previewMode === 'roughcut' && roughCutSubUrl ? (
            <video
              ref={roughCutSubVideoRef}
              className="clean-cinema-cutaway-layer"
              src={roughCutSubUrl}
              muted
              playsInline
              preload="metadata"
            />
          ) : (
            activeCutawayUrl && (
              <video
                ref={cutawayVideoRef}
                className="clean-cinema-cutaway-layer"
                src={activeCutawayUrl}
                muted
                playsInline
                preload="metadata"
              />
            )
          )}
        </div>

        {selectedSegment && (
          <div className="clean-cinema-hud-top">
            <div className="clean-hud-badges">
              <span className="clean-hud-pill">
                {String(selectedIndex + 1).padStart(2, '0')} / {String(totalShots).padStart(2, '0')}
              </span>
              {activeSetupLabel && (
                <span className="clean-hud-pill">{activeSetupLabel}</span>
              )}
              {activeTake?.isCircleTake && (
                <span className="clean-hud-pill is-gold">
                  <Icon name="starFill" size={11} />
                  <span>选用条</span>
                </span>
              )}
            </div>
            <span className="clean-hud-timecode">
              {formatTimecodeSeconds(currentSceneSec)} /{' '}
              {formatTimecodeSeconds(totalSceneDurationSec)}
            </span>
          </div>
        )}

        <div className="clean-cinema-progress">
          <div className="clean-cinema-progress-track">
            <div className="clean-cinema-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </div>

      {/* Fixed 44px single-row transport + scrollable takes strip */}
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
            <span>{isMainPaused ? '播放' : '暂停'}</span>
          </button>
          {isCoverageScene && onChangePreviewMode ? (
            <div className="clean-preview-switch" role="group" aria-label="监看模式">
              <button
                type="button"
                className={`clean-preview-switch-btn${previewMode === 'shot' ? ' is-active' : ''}`}
                onClick={() => onChangePreviewMode('shot')}
              >
                单机位审看
              </button>
              <button
                type="button"
                className={`clean-preview-switch-btn${previewMode === 'roughcut' ? ' is-active' : ''}`}
                disabled={!hasAnyReadyTake}
                onClick={() => onChangePreviewMode('roughcut')}
              >
                全场顺片预演
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={`clean-pill-btn${scenePlaying ? ' is-charcoal' : ''}`}
              disabled={!hasAnyReadyTake}
              onClick={onTogglePlayScene}
            >
              <Icon name={scenePlaying ? 'pause' : 'skip'} size={13} />
              <span>{scenePlaying ? '停止连播' : '整场连播'}</span>
            </button>
          )}
          <span className="clean-transport-tc">
            {formatTimecodeSeconds(currentSceneSec)} /{' '}
            {formatTimecodeSeconds(totalSceneDurationSec)}
          </span>
        </div>

        <div className="clean-takes-group" onWheel={(event) => {
          if (event.deltaY !== 0) event.currentTarget.scrollLeft += event.deltaY;
        }}>
          {isCoverageScene && beatSetups.length > 0 && onSelectShot && (
            <div className="clean-angle-pills" role="group" aria-label="本节拍机位切换">
              {beatSetups.map((setup, sIdx) => {
                const take = preferredTakeForShot?.(setup.shotId) ?? null;
                const isSelectedSetup = activeShot?.shotId === setup.shotId;
                const tag = shortRoleTag(setup, sIdx);
                const prefix = take?.isCircleTake ? '★' : take ? '●' : '';
                return (
                  <button
                    key={setup.shotId}
                    type="button"
                    className={`clean-angle-pill${isSelectedSetup ? ' is-active' : ''}`}
                    title={setup.label}
                    onClick={() => onSelectShot(setup.shotId)}
                  >
                    {prefix}
                    {tag}
                  </button>
                );
              })}
            </div>
          )}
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
                    {take.isCircleTake ? `★ 条${idx + 1}` : `条${idx + 1}`}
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
            + 导入本地视频
          </button>
        </div>
      </div>
    </div>
  );
}
