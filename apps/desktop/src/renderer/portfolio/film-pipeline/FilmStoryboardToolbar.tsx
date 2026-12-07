import { useState } from 'react';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { portfolioDisabled } from '../portfolio-view-props';
import { regeneratePortfolioSegmentInPlace } from '../portfolio-segment-regenerate';
import { useOptionalFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';

export interface FilmStoryboardToolbarProps {
  readonly state: PortfolioViewProps['state'];
  readonly store: PortfolioViewProps['store'];
  readonly workId: string;
  readonly divisionId: string;
  readonly divisionTitle: string;
  readonly sceneMode: boolean;
  readonly segments: readonly PortfolioSegment[];
  readonly audioTotalDurationMs?: number;
  readonly onBackAudio: () => void;
  readonly onGoShoot: () => void;
  readonly onOpenPrompt: () => void;
}

export function FilmStoryboardToolbar({
  state,
  store,
  workId,
  divisionId,
  divisionTitle,
  sceneMode,
  segments,
  audioTotalDurationMs = 0,
  onBackAudio,
  onGoShoot,
  onOpenPrompt,
}: FilmStoryboardToolbarProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const readOnly = portfolioDisabled(state);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  const voiceSeeds = Object.values(state.sources?.characterVoiceSeeds ?? {});
  const audioSecondsLabel =
    audioTotalDurationMs > 0 ? `配音总长 ${(audioTotalDurationMs / 1000).toFixed(1)}s` : null;

  const handleBatchCompileAll = async (): Promise<void> => {
    if (!state.project || readOnly || batchBusy || segments.length === 0) return;
    setBatchBusy(true);
    let doneCount = 0;
    try {
      for (const seg of segments) {
        setBatchProgress(`正在编译第 ${doneCount + 1} / ${segments.length} 段提示词…`);
        await regeneratePortfolioSegmentInPlace({
          project: state.project,
          store,
          workId,
          divisionId,
          divisionKind: sceneMode ? 'SCENE' : 'EPISODE',
          divisionTitle,
          segment: seg,
        });
        doneCount += 1;
      }
      setBatchProgress(`已完成全部 ${doneCount} 段提示词编译。`);
      feedback?.toast(`已批量编译本场 ${doneCount} 段提示词。`);
    } catch (err) {
      const msg = describeIpcError(err);
      setBatchProgress(msg);
      feedback?.toast(msg);
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="film-storyboard-bar" data-testid="film-storyboard-toolbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={onBackAudio}
        >
          ← 返回定调配音
        </button>
        {audioSecondsLabel && (
          <span className="film-voice-tag is-locked">{audioSecondsLabel}</span>
        )}
        {voiceSeeds.length > 0 && (
          <span
            className="film-voice-tag is-locked"
            data-testid="film-h3-voice-seed-chip"
            title={voiceSeeds.map((v) => v.label).join('、')}
          >
            MiniMax H3 声纹种子就绪 ({voiceSeeds.length} 位角色)
          </span>
        )}
        {batchProgress && <span className="muted">{batchProgress}</span>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={onOpenPrompt}
        >
          AI 拆镜 / 提示词工作台
        </button>
        {segments.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-testid="film-batch-compile-btn"
            disabled={readOnly || batchBusy || !state.project}
            onClick={() => void handleBatchCompileAll()}
          >
            {batchBusy ? '批量编译中…' : `一键重编全部 (${segments.length}段)`}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary sm"
          data-testid="film-goto-shoot-btn"
          onClick={onGoShoot}
        >
          下一步：去拍视频 →
        </button>
      </div>
    </div>
  );
}
