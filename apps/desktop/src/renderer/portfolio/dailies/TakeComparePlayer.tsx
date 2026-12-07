import { useEffect, useRef, useState } from 'react';
import type { DailiesTakeDto } from '@hairuibo/ipc-contracts';
import { readMedia } from '../../characters/AssetMedia';

export interface TakeComparePlayerProps {
  readonly projectId: string;
  readonly primaryTake: DailiesTakeDto | null;
  readonly secondaryTake: DailiesTakeDto | null;
  readonly onTimeChange?: (ms: number) => void;
}

function getOptionalApi(): Partial<Window['hairuiboAPI']> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: Partial<Window['hairuiboAPI']> }).hairuiboAPI;
}

function useTakeVideoUrl(projectId: string, take: DailiesTakeDto | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId || !take?.assetId) {
      setUrl(null);
      return;
    }
    let alive = true;
    let objectUrl: string | null = null;
    const api = getOptionalApi();
    if (take.assetVersionId && typeof api?.readAssetVersionBytes === 'function') {
      void readMedia(projectId, take.assetId, take.assetVersionId)
        .then((blob) => {
          if (!alive) return;
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => {
          if (alive) setUrl(null);
        });
    } else if (api?.portfolio && typeof api.portfolio.MEDIA === 'function') {
      void api.portfolio
        .MEDIA({
          projectId,
          sessionId: '',
          requestId: crypto.randomUUID(),
          revision: 0,
          assetId: take.assetId,
          ...(take.assetVersionId ? { assetVersionId: take.assetVersionId } : {}),
        })
        .then((media) => {
          if (!alive) return;
          setUrl(
            media.data.startsWith('data:')
              ? media.data
              : `data:${media.mimeType};base64,${media.data}`,
          );
        })
        .catch(() => {
          if (alive) setUrl(null);
        });
    }
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, take?.id, take?.assetId, take?.assetVersionId]);

  return url;
}

export function TakeComparePlayer({
  projectId,
  primaryTake,
  secondaryTake,
  onTimeChange,
}: TakeComparePlayerProps): React.ReactElement {
  const [mode, setMode] = useState<'SINGLE' | 'AB'>('SINGLE');
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);

  const urlA = useTakeVideoUrl(projectId, primaryTake);
  const urlB = useTakeVideoUrl(projectId, mode === 'AB' ? secondaryTake : null);

  const frameStepSec = 1 / (primaryTake?.fps || 24);

  const togglePlay = (): void => {
    const a = videoARef.current;
    const b = videoBRef.current;
    if (!a) return;
    if (a.paused) {
      void a.play().catch(() => undefined);
      if (mode === 'AB' && b) void b.play().catch(() => undefined);
      setPlaying(true);
    } else {
      a.pause();
      b?.pause();
      setPlaying(false);
    }
  };

  const stepFrames = (delta: number): void => {
    const a = videoARef.current;
    const b = videoBRef.current;
    if (!a) return;
    a.pause();
    b?.pause();
    setPlaying(false);
    const nextSec = Math.max(0, a.currentTime + delta * frameStepSec);
    a.currentTime = nextSec;
    if (mode === 'AB' && b) b.currentTime = nextSec;
    setCurrentSec(nextSec);
    onTimeChange?.(Math.round(nextSec * 1000));
  };

  return (
    <div className="dailies-player">
      <div className="dailies-player-toolbar">
        <div className="dailies-mode-toggle" role="group" aria-label="对比模式">
          <button
            type="button"
            className={`btn sm ${mode === 'SINGLE' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setMode('SINGLE')}
          >
            单画面
          </button>
          <button
            type="button"
            className={`btn sm ${mode === 'AB' ? 'btn-primary' : 'btn-secondary'}`}
            disabled={!secondaryTake}
            onClick={() => setMode('AB')}
          >
            A/B 同步对比
          </button>
        </div>
        <button type="button" className="btn btn-secondary sm" disabled={!urlA} onClick={togglePlay}>
          {playing ? '暂停' : '同步播放'}
        </button>
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={!urlA}
          onClick={() => stepFrames(-1)}
        >
          -1帧
        </button>
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={!urlA}
          onClick={() => stepFrames(1)}
        >
          +1帧
        </button>
        <span className="dailies-time-badge">{currentSec.toFixed(2)}s</span>
      </div>

      <div className={`dailies-video-stage mode-${mode.toLowerCase()}`}>
        <div className="dailies-video-slot">
          <span className="dailies-slot-label">
            A · {primaryTake ? `Take #${primaryTake.takeNumber} (${primaryTake.label})` : '未选择'}
          </span>
          {urlA ? (
            <video
              ref={videoARef}
              src={urlA}
              controls
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => {
                const sec = e.currentTarget.currentTime;
                setCurrentSec(sec);
                onTimeChange?.(Math.round(sec * 1000));
              }}
            />
          ) : (
            <div className="dailies-video-placeholder">暂无可播放的 A 轨样片</div>
          )}
        </div>

        {mode === 'AB' && (
          <div className="dailies-video-slot">
            <span className="dailies-slot-label">
              B ·{' '}
              {secondaryTake
                ? `Take #${secondaryTake.takeNumber} (${secondaryTake.label})`
                : '未选择对比 Take'}
            </span>
            {urlB ? (
              <video ref={videoBRef} src={urlB} controls muted />
            ) : (
              <div className="dailies-video-placeholder">请在下方 Take 条带中指定对比轨 B</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
