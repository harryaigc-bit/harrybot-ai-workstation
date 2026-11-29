import { useState } from 'react';
import {
  MIN_TIMELINE_NODE_GAP_SECONDS,
  MAX_TIMELINE_SEGMENT_SECONDS,
  type PortfolioSegment,
} from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { PortfolioModal } from './portfolio-modal';

export function PortfolioSegmentDurationEditor({
  state,
  store,
  segment,
  onClose,
}: PortfolioViewProps & { segment: PortfolioSegment; onClose: () => void }): React.ReactElement {
  const [duration, setDuration] = useState(segment.durationSeconds.toFixed(1));
  const value = Number(duration);
  const rounded = Math.round(value * 10) / 10;
  const valid =
    Number.isFinite(value) &&
    value >= MIN_TIMELINE_NODE_GAP_SECONDS &&
    value <= MAX_TIMELINE_SEGMENT_SECONDS &&
    Number.isSafeInteger(Math.round(value * 10));
  const disabled = portfolioDisabled(state);
  return (
    <PortfolioModal title={`第${segment.order + 1}段 · 修改时长`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || disabled || rounded === segment.durationSeconds) return;
          void store
            .mutate({
              action: 'resize-segment',
              workId: segment.workId,
              actOrEpisodeId: segment.actOrEpisodeId,
              segmentId: segment.id,
              durationSeconds: rounded,
            })
            .then((saved) => {
              if (saved) onClose();
            });
        }}
      >
        <div className="field">
          <label>
            时长（秒）
            <input
              className="input"
              aria-label="段时长"
              type="number"
              min={MIN_TIMELINE_NODE_GAP_SECONDS}
              max={MAX_TIMELINE_SEGMENT_SECONDS}
              step="0.1"
              autoFocus
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
            />
          </label>
        </div>
        <div className="foot">
          <button
            type="button"
            className="btn btn-secondary"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={disabled || !valid || rounded === segment.durationSeconds}
          >
            保存时长
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
