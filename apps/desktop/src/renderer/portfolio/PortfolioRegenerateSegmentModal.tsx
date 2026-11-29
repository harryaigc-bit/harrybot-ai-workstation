import { useState } from 'react';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { describeIpcError } from '../shell/ipc-error';
import { PortfolioModal } from './portfolio-modal';
import { regeneratePortfolioSegmentInPlace } from './portfolio-segment-regenerate';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioUiState } from './portfolio-ui-state';
import { durationLabel } from './portfolio-view-props';

export function PortfolioRegenerateSegmentModal({
  state,
  store,
  segment,
  onOpenPrompt,
  onClose,
  onSuccess,
}: {
  state: PortfolioUiState;
  store: PortfolioStore;
  segment: PortfolioSegment;
  onOpenPrompt?: () => void;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}): React.ReactElement {
  const [direction, setDirection] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const work = state.production?.state.works.find((item) => item.id === segment.workId);
  const divisionTitle =
    state.sources?.divisions.find((div) => div.id === segment.actOrEpisodeId)?.title ?? '';

  const runRegenerate = async (): Promise<void> => {
    if (!state.project || busy) return;
    setBusy(true);
    setError(null);
    try {
      await regeneratePortfolioSegmentInPlace({
        project: state.project,
        store,
        workId: segment.workId,
        divisionId: segment.actOrEpisodeId,
        divisionKind: work?.kind === 'SHORT_DRAMA' ? 'EPISODE' : 'SCENE',
        divisionTitle,
        segment,
        direction,
        onStatus: setStatus,
      });
      await store.selectSegment(segment.id);
      onSuccess?.(`第 ${segment.order + 1} 段提示词已重新生成并采用（原版本保留在历史中）。`);
      onClose();
    } catch (reason: unknown) {
      setError(describeIpcError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PortfolioModal
      title={`重新生成第 ${segment.order + 1} 段提示词`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div
        data-od-id="pf-regenerate-segment-dialog"
        style={{ display: 'grid', gap: 10 }}
      >
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
          仅重新生成第 {segment.order + 1} 段（{durationLabel(segment.durationSeconds)}），保持本场分段时长与其他段不变，原有提示词版本保留在历史中随时可回切。
        </p>
        <label style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>调整要求（可选）</span>
          <textarea
            className="textarea"
            rows={3}
            aria-label="单段重生成要求"
            data-od-id="pf-regenerate-segment-direction"
            disabled={busy}
            placeholder="例如：镜头更贴近角色微表情，强化暴雨夜街灯反光，结尾保留半秒停顿"
            value={direction}
            onChange={(event) => setDirection(event.target.value)}
          />
        </label>
        {status && busy && (
          <p className="muted" role="status" style={{ margin: 0, fontSize: 12 }}>
            {status}
          </p>
        )}
        {error && (
          <p role="alert" style={{ margin: 0, color: 'var(--danger)', fontSize: 12.5 }}>
            {error}
          </p>
        )}
      </div>
      <div className="foot">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={onClose}
        >
          取消
        </button>
        {onOpenPrompt && (
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="pf-regenerate-open-prompt-page"
            disabled={busy}
            onClick={() => {
              onClose();
              onOpenPrompt();
            }}
          >
            去提示词页细调
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          data-od-id="pf-regenerate-segment-confirm"
          disabled={busy || !state.project}
          onClick={() => void runRegenerate()}
        >
          {busy ? '生成中…' : '立即重新生成并应用'}
        </button>
      </div>
    </PortfolioModal>
  );
}
