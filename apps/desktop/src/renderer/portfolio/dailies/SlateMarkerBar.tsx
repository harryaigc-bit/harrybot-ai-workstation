import { useEffect, useState } from 'react';
import type {
  DailiesIssueMarkerCategory,
  DailiesIssueMarkerDto,
  DailiesIssueMarkerSeverity,
  DailiesTakeDto,
  UpdateDailiesReviewRequest,
} from '@hairuibo/ipc-contracts';

export interface SlateMarkerBarProps {
  readonly take: DailiesTakeDto | null;
  readonly readOnly: boolean;
  readonly busy: boolean;
  readonly currentTimeMs: number;
  readonly onSetCircleTake: (takeId: string) => void;
  readonly onUpdateReview: (
    takeId: string,
    patch: Omit<UpdateDailiesReviewRequest, 'projectId' | 'takeId'>,
  ) => void;
}

const SEVERITIES: readonly { value: DailiesIssueMarkerSeverity; label: string }[] = [
  { value: 'NOTE', label: '备注' },
  { value: 'ARTIFACT', label: '穿帮/瑕疵' },
  { value: 'BLOCKER', label: '阻断问题' },
];

const CATEGORIES: readonly { value: DailiesIssueMarkerCategory; label: string }[] = [
  { value: 'HAND', label: '手部' },
  { value: 'FACE', label: '人脸' },
  { value: 'PHYSICS', label: '物理' },
  { value: 'CONTINUITY', label: '连戏' },
  { value: 'AUDIO', label: '音频' },
  { value: 'OTHER', label: '其他' },
];

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function formatMs(ms: number): string {
  const sec = (Math.max(0, ms) / 1000).toFixed(2);
  return `${sec}s`;
}

export function SlateMarkerBar({
  take,
  readOnly,
  busy,
  currentTimeMs,
  onSetCircleTake,
  onUpdateReview,
}: SlateMarkerBarProps): React.ReactElement {
  const [slateNote, setSlateNote] = useState(take?.slateNote ?? '');
  const [severity, setSeverity] = useState<DailiesIssueMarkerSeverity>('ARTIFACT');
  const [category, setCategory] = useState<DailiesIssueMarkerCategory>('OTHER');
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    setSlateNote(take?.slateNote ?? '');
  }, [take?.id, take?.slateNote]);

  useEffect(() => {
    if (!take || readOnly || busy) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingElement(event.target)) return;
      if (event.key === 'c' || event.key === 'C') {
        event.preventDefault();
        onSetCircleTake(take.id);
      } else if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        const marker: DailiesIssueMarkerDto = {
          id: crypto.randomUUID(),
          timeMs: Math.max(0, Math.round(currentTimeMs)),
          severity: 'ARTIFACT',
          category: 'OTHER',
          note: '快捷键标记穿帮',
        };
        onUpdateReview(take.id, {
          issueMarkers: [...take.issueMarkers, marker],
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [take, readOnly, busy, currentTimeMs, onSetCircleTake, onUpdateReview]);

  if (!take) {
    return (
      <div className="dailies-slate-empty">
        请从上方矩阵或条带中选中一条视频 Take 进行场记标星或穿帮标记。
      </div>
    );
  }

  const addMarker = (): void => {
    if (readOnly || busy) return;
    const marker: DailiesIssueMarkerDto = {
      id: crypto.randomUUID(),
      timeMs: Math.max(0, Math.round(currentTimeMs)),
      severity,
      category,
      note: noteInput.trim() || `${category} 问题`,
    };
    onUpdateReview(take.id, {
      issueMarkers: [...take.issueMarkers, marker],
    });
    setNoteInput('');
  };

  const removeMarker = (markerId: string): void => {
    if (readOnly || busy) return;
    onUpdateReview(take.id, {
      issueMarkers: take.issueMarkers.filter((item) => item.id !== markerId),
    });
  };

  return (
    <div className="dailies-slate-bar">
      <div className="dailies-slate-head">
        <strong>
          Take #{take.takeNumber} · {take.label}
        </strong>
        <div className="dailies-stars" role="group" aria-label="场记评分">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              className={`btn btn-secondary sm${take.rating >= star ? ' is-rated' : ''}`}
              disabled={readOnly || busy}
              onClick={() =>
                onUpdateReview(take.id, { rating: take.rating === star ? 0 : star })
              }
            >
              {take.rating >= star ? '★' : '☆'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`btn sm ${take.isCircleTake ? 'btn-primary' : 'btn-secondary'}`}
          disabled={readOnly || busy}
          onClick={() => onSetCircleTake(take.id)}
        >
          {take.isCircleTake ? '★ 已定保底条 (C)' : '定为保底条 (C)'}
        </button>
      </div>

      <div className="dailies-slate-note-row">
        <input
          className="input"
          aria-label="场记备注"
          placeholder="填写场记备注，如：眼神到位但尾帧手部略穿帮"
          value={slateNote}
          disabled={readOnly || busy}
          onChange={(e) => setSlateNote(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={readOnly || busy}
          onClick={() => onUpdateReview(take.id, { slateNote })}
        >
          保存场记
        </button>
      </div>

      <div className="dailies-marker-form">
        <span className="dailies-time-badge">{formatMs(currentTimeMs)}</span>
        <select
          className="input"
          aria-label="问题级别"
          value={severity}
          disabled={readOnly || busy}
          onChange={(e) => setSeverity(e.target.value as DailiesIssueMarkerSeverity)}
        >
          {SEVERITIES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className="input"
          aria-label="问题类别"
          value={category}
          disabled={readOnly || busy}
          onChange={(e) => setCategory(e.target.value as DailiesIssueMarkerCategory)}
        >
          {CATEGORIES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <input
          className="input"
          aria-label="穿帮标记说明"
          placeholder="说明位置，按 M 可快速打点"
          value={noteInput}
          disabled={readOnly || busy}
          onChange={(e) => setNoteInput(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={readOnly || busy}
          onClick={addMarker}
        >
          + 打穿帮标 (M)
        </button>
      </div>

      {take.issueMarkers.length > 0 && (
        <ul className="dailies-marker-list">
          {take.issueMarkers.map((marker) => (
            <li key={marker.id} className={`dailies-marker-item sev-${marker.severity.toLowerCase()}`}>
              <span>
                [{formatMs(marker.timeMs)}] {marker.severity} / {marker.category} · {marker.note}
              </span>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly || busy}
                onClick={() => removeMarker(marker.id)}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
