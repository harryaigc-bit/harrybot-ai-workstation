import { useCallback, useEffect, useState } from 'react';
import type { ConcatScenesPreviewResponse, FilmProductionApi } from '@hairuibo/ipc-contracts';
import { useOptionalFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

export interface FilmDeliveryBarProps {
  readonly projectId: string;
  readonly workId: string;
  readonly workTitle: string;
  readonly readOnly: boolean;
}

export function FilmDeliveryBar({
  projectId,
  workId,
  workTitle,
  readOnly,
}: FilmDeliveryBarProps): React.ReactElement | null {
  const feedback = useOptionalFeedback();
  const [preview, setPreview] = useState<ConcatScenesPreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    const filmApi = getOptionalFilmApi();
    if (!projectId || !workId || typeof filmApi?.previewConcatScenes !== 'function') return;
    try {
      const res = await filmApi.previewConcatScenes({ projectId, workId });
      setPreview(res);
    } catch {
      /* ignore preview errors in read-only or headless contexts */
    }
  }, [projectId, workId]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  if (!preview) return null;

  const handleConcatAll = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (readOnly || busy || typeof filmApi?.exportConcatScenes !== 'function') return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await filmApi.exportConcatScenes({
        projectId,
        workId,
        title: `${workTitle}_全片拼接`,
        openFolderAfterExport: true,
      });
      const msg = `已完成全片 ${res.sceneCount} 场无缝拼接（总时长 ${(res.durationMs / 1000).toFixed(1)}s），已存入 ${res.storagePath}。`;
      setNotice(msg);
      feedback?.toast(msg);
    } catch (err) {
      const msg = describeIpcError(err);
      setNotice(msg);
      feedback?.toast(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="film-delivery-bar"
      data-testid="film-delivery-bar"
      aria-label="全片成片交付总览"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <strong>电影台 · 全片交付总览</strong>
          <span className="muted" style={{ marginLeft: 10, fontSize: 12 }}>
            已成片 {preview.readyScenes} / {preview.totalScenes} 场
            {preview.totalDurationMs > 0
              ? ` · 累计成片 ${(preview.totalDurationMs / 1000).toFixed(1)}s`
              : ''}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={busy}
            onClick={() => void loadPreview()}
          >
            刷新进度
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            data-testid="film-concat-all-btn"
            disabled={readOnly || busy || preview.readyScenes === 0}
            onClick={() => void handleConcatAll()}
          >
            <Icon name="check" size={14} />
            {busy ? '全片拼接中…' : `一键无损拼接全片 MP4 (${preview.readyScenes}场)`}
          </button>
        </div>
      </div>

      {preview.scenes.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {preview.scenes.map((sc) => (
            <span
              key={sc.sceneId}
              className={`film-voice-tag${sc.ready ? ' is-locked' : ''}`}
            >
              {sc.ready ? '✓ ' : '○ '}
              {sc.title}
              {sc.durationMs ? ` (${(sc.durationMs / 1000).toFixed(0)}s)` : ''}
            </span>
          ))}
        </div>
      )}

      {notice && (
        <div role="status" style={{ fontSize: 12 }}>
          {notice}
        </div>
      )}
    </section>
  );
}
