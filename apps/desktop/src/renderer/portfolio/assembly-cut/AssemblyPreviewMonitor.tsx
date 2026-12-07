import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssemblyClip } from '@hairuibo/assembly-domain';
import { readMedia } from '../../characters/AssetMedia';

export interface AssemblyPreviewMonitorProps {
  readonly projectId: string;
  readonly clips: readonly AssemblyClip[];
  readonly muteSourceVideoAudio: boolean;
  readonly sourceVideoVolumeRatio?: number;
  readonly bgmDucking: boolean;
  readonly playheadMs: number;
  readonly onPlayheadChange: (ms: number) => void;
}

function getOptionalApi(): Partial<Window['hairuiboAPI']> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: Partial<Window['hairuiboAPI']> }).hairuiboAPI;
}

function findActiveClipAt(
  clips: readonly AssemblyClip[],
  trackId: AssemblyClip['trackId'],
  ms: number,
): AssemblyClip | null {
  for (const clip of clips) {
    if (clip.trackId !== trackId) continue;
    const dur = Math.max(0, clip.sourceOutMs - clip.sourceInMs);
    if (ms >= clip.timelineStartMs && ms < clip.timelineStartMs + dur) {
      return clip;
    }
  }
  return null;
}

export function AssemblyPreviewMonitor({
  projectId,
  clips,
  muteSourceVideoAudio,
  sourceVideoVolumeRatio = 1,
  bgmDucking,
  playheadMs,
  onPlayheadChange,
}: AssemblyPreviewMonitorProps): React.ReactElement {
  const [playing, setPlaying] = useState(false);
  const [urlMap, setUrlMap] = useState<Record<string, string>>({});
  const objectUrlsRef = useRef<string[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const a1Ref = useRef<HTMLAudioElement | null>(null);
  const a2Ref = useRef<HTMLAudioElement | null>(null);
  const playheadRef = useRef(playheadMs);
  playheadRef.current = playheadMs;

  const totalDurationMs = useMemo(() => {
    let maxMs = 1000;
    for (const c of clips) {
      const end = c.timelineStartMs + Math.max(0, c.sourceOutMs - c.sourceInMs);
      if (end > maxMs) maxMs = end;
    }
    return maxMs;
  }, [clips]);

  const activeV2 = useMemo(() => findActiveClipAt(clips, 'V2', playheadMs), [clips, playheadMs]);
  const activeV1 = useMemo(() => findActiveClipAt(clips, 'V1', playheadMs), [clips, playheadMs]);
  const activeVideo = activeV2 ?? activeV1 ?? clips.find((c) => c.trackId === 'V1') ?? null;
  const activeA1 = useMemo(() => findActiveClipAt(clips, 'A1', playheadMs), [clips, playheadMs]);
  const activeA2 = useMemo(() => findActiveClipAt(clips, 'A2', playheadMs), [clips, playheadMs]);

  useEffect(() => {
    const objectUrls = objectUrlsRef.current;
    return () => {
      for (const u of objectUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  useEffect(() => {
    if (!projectId) return;
    const needed = [activeVideo, activeA1, activeA2].filter(
      (c): c is AssemblyClip => Boolean(c && c.assetId),
    );
    const api = getOptionalApi();
    for (const clip of needed) {
      const key = `${clip.assetId}:${clip.assetVersionId ?? ''}`;
      if (urlMap[key]) continue;
      if (clip.assetVersionId && typeof api?.readAssetVersionBytes === 'function') {
        void readMedia(projectId, clip.assetId, clip.assetVersionId)
          .then((blob) => {
            const url = URL.createObjectURL(blob);
            objectUrlsRef.current.push(url);
            setUrlMap((prev) => ({ ...prev, [key]: url }));
          })
          .catch(() => undefined);
      } else if (api?.portfolio && typeof api.portfolio.MEDIA === 'function') {
        void api.portfolio
          .MEDIA({
            projectId,
            sessionId: '',
            requestId: crypto.randomUUID(),
            revision: 0,
            assetId: clip.assetId,
            ...(clip.assetVersionId ? { assetVersionId: clip.assetVersionId } : {}),
          })
          .then((media) => {
            const src = media.data.startsWith('data:')
              ? media.data
              : `data:${media.mimeType};base64,${media.data}`;
            setUrlMap((prev) => ({ ...prev, [key]: src }));
          })
          .catch(() => undefined);
      }
    }
  }, [projectId, activeVideo, activeA1, activeA2, urlMap]);

  useEffect(() => {
    if (!playing) return undefined;
    let lastTs = performance.now();
    let rafId = 0;
    const step = (now: number) => {
      const delta = Math.max(0, now - lastTs);
      lastTs = now;
      const next = playheadRef.current + delta;
      if (next >= totalDurationMs) {
        onPlayheadChange(0);
        setPlaying(false);
        return;
      }
      onPlayheadChange(next);
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalDurationMs, onPlayheadChange]);

  const videoSrc = activeVideo ? (urlMap[`${activeVideo.assetId}:${activeVideo.assetVersionId ?? ''}`] ?? null) : null;
  const a1Src = activeA1 ? (urlMap[`${activeA1.assetId}:${activeA1.assetVersionId ?? ''}`] ?? null) : null;
  const a2Src = activeA2 ? (urlMap[`${activeA2.assetId}:${activeA2.assetVersionId ?? ''}`] ?? null) : null;

  useEffect(() => {
    const syncElement = (
      el: HTMLMediaElement | null,
      clip: AssemblyClip | null,
      src: string | null,
      volume: number,
      muted: boolean,
    ) => {
      if (!el || !clip || !src) {
        if (el) {
          try {
            el.pause();
          } catch {
            /* ignore jsdom media errors */
          }
        }
        return;
      }
      try {
        el.muted = muted;
        el.volume = Math.max(0, Math.min(1, volume));
        const targetSec = Math.max(
          0,
          (clip.sourceInMs + Math.max(0, playheadMs - clip.timelineStartMs)) / 1000,
        );
        if (Math.abs(el.currentTime - targetSec) > 0.35) {
          el.currentTime = targetSec;
        }
        if (playing) {
          const p = el.play?.();
          if (p && typeof p.catch === 'function') p.catch(() => undefined);
        } else {
          el.pause?.();
        }
      } catch {
        /* ignore jsdom media playback limitations */
      }
    };

    syncElement(
      videoRef.current,
      activeVideo,
      videoSrc,
      sourceVideoVolumeRatio,
      muteSourceVideoAudio || activeVideo?.muted === true,
    );
    syncElement(a1Ref.current, activeA1, a1Src, 1, activeA1?.muted === true);
    const a2Vol = bgmDucking && activeA1 ? 0.25 : 0.85;
    syncElement(a2Ref.current, activeA2, a2Src, a2Vol, activeA2?.muted === true);
  }, [
    playing,
    playheadMs,
    activeVideo,
    videoSrc,
    activeA1,
    a1Src,
    activeA2,
    a2Src,
    muteSourceVideoAudio,
    sourceVideoVolumeRatio,
    bgmDucking,
  ]);

  return (
    <div
      className="ac-preview-monitor"
      data-testid="ac-preview-monitor"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
          e.preventDefault();
          setPlaying((p) => !p);
        }
      }}
    >
      <div className="ac-preview-screen">
        {videoSrc ? (
          <video
            ref={videoRef}
            src={videoSrc}
            playsInline
            muted={muteSourceVideoAudio || activeVideo?.muted === true}
          />
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>
            {activeVideo ? `加载预览中：${activeVideo.label}` : '当前时间点暂无画面片段'}
          </div>
        )}
        <audio ref={a1Ref} src={a1Src ?? undefined} />
        <audio ref={a2Ref} src={a2Src ?? undefined} />
      </div>

      <div className="ac-preview-controls">
        <button
          type="button"
          className="btn btn-secondary sm"
          data-testid="ac-preview-play-btn"
          onClick={() => setPlaying((p) => !p)}
        >
          {playing ? '暂停 (Space)' : '同步试看 (Space)'}
        </button>
        <input
          type="range"
          aria-label="预览时间轴进度"
          min={0}
          max={totalDurationMs}
          step={100}
          value={Math.min(playheadMs, totalDurationMs)}
          onChange={(e) => onPlayheadChange(Number(e.target.value))}
          style={{ flex: 1 }}
        />
        <span className="muted" style={{ minWidth: 86, textAlign: 'right' }}>
          {(playheadMs / 1000).toFixed(1)}s / {(totalDurationMs / 1000).toFixed(1)}s
        </span>
      </div>
    </div>
  );
}
