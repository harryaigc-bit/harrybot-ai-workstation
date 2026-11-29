/**
 * Beats of one scene (剧情节拍): optional — a scene can be written without them. A Beat card has a
 * title (stored beside the Beat, `setBeatTitle`) and its content (`updateBeat`); cards reorder by drag
 * and the Beat type is always CUSTOM because the approved card has no type.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoryBeat } from '@hairuibo/shared-types';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { beatsFromResponse } from '../legacy-story-shapes';
import { useAutosaveText } from '../use-autosave-text';

interface BeatRow {
  readonly beat: StoryBeat;
  readonly title: string;
}

function useBeats(sceneId: string): {
  readonly rows: readonly BeatRow[];
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly reload: () => Promise<void>;
} {
  const { projectId } = useWritingDesk();
  const [rows, setRows] = useState<readonly BeatRow[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const reload = useCallback(async (): Promise<void> => {
    const api = window.hairuiboAPI;
    try {
      const [beats, titles] = await Promise.all([
        api.listBeats({ projectId, sceneId }),
        api.listBeatTitles({ projectId, sceneId }),
      ]);
      const titleOf = new Map(titles.records.map((record) => [record.beatId, record.title ?? '']));
      setRows(
        [...beatsFromResponse(beats)]
          .sort((left, right) => left.sortOrder - right.sortOrder)
          .map((beat) => ({ beat, title: titleOf.get(beat.id) ?? '' })),
      );
      setPhase('ready');
      setMessage(null);
    } catch (error) {
      setPhase('failed');
      setMessage(describeIpcError(error));
    }
  }, [projectId, sceneId]);
  useEffect(() => {
    setPhase('loading');
    void reload();
  }, [reload]);
  return { rows, phase, message, reload };
}

function BeatCard({
  row,
  index,
  readOnly,
  onDelete,
  onDragStart,
  onDropOn,
}: {
  readonly row: BeatRow;
  readonly index: number;
  readonly readOnly: boolean;
  readonly onDelete: () => void;
  readonly onDragStart: () => void;
  readonly onDropOn: () => void;
}): React.ReactElement {
  const { projectId, trackSave } = useWritingDesk();
  const api = window.hairuiboAPI;
  const title = useAutosaveText(row.title, (value) =>
    trackSave(
      api.setBeatTitle({
        projectId,
        beatId: row.beat.id,
        title: value.trim() === '' ? null : value.trim(),
      }),
    ),
  );
  const content = useAutosaveText(row.beat.content ?? '', (value) =>
    trackSave(
      api.updateBeat({
        projectId,
        beatId: row.beat.id,
        content: value.trim() === '' ? null : value,
      }),
    ),
  );
  const [over, setOver] = useState(false);
  return (
    <div
      className={`beat${over ? ' drop-over' : ''}`}
      draggable={!readOnly}
      data-b={row.beat.id}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', row.beat.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDropOn();
      }}
    >
      <span className="gr" title="拖拽排序">
        <Icon name="grip" size={16} />
      </span>
      <span className="num">{index + 1}</span>
      <div className="grow">
        <input
          className="input bare"
          aria-label="Beat 标题"
          value={title.value}
          readOnly={readOnly}
          onChange={(event) => title.onChange(event.target.value)}
          onBlur={title.onBlur}
          onCompositionStart={title.onCompositionStart}
          onCompositionEnd={title.onCompositionEnd}
        />
        <textarea
          className="textarea bare"
          rows={2}
          aria-label="Beat 内容"
          value={content.value}
          readOnly={readOnly}
          onChange={(event) => content.onChange(event.target.value)}
          onBlur={content.onBlur}
          onCompositionStart={content.onCompositionStart}
          onCompositionEnd={content.onCompositionEnd}
        />
      </div>
      <button
        type="button"
        className="icon-btn danger"
        aria-label="移除 Beat"
        disabled={readOnly}
        onClick={onDelete}
      >
        <Icon name="trash" size={16} />
      </button>
    </div>
  );
}

/** Toggle (“剧情节拍（Beat）· N”) plus, when open, the Beat cards of the scene. */
export function BeatSection({
  sceneId,
  open,
  onToggle,
}: {
  readonly sceneId: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}): React.ReactElement {
  const { projectId, readOnly, trackSave } = useWritingDesk();
  const { toast } = useFeedback();
  const { rows, phase, message, reload } = useBeats(sceneId);
  const dragging = useRef<string | null>(null);
  const api = window.hairuiboAPI;

  const run = (task: Promise<unknown>): void => {
    trackSave(task)
      .then(reload)
      .catch((error: unknown) =>
        toast(error instanceof Error ? error.message : describeIpcError(error)),
      );
  };

  const drop = (targetId: string): void => {
    const dragId = dragging.current;
    dragging.current = null;
    if (!dragId || dragId === targetId) return;
    const ids = rows.map((row) => row.beat.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    const changes = ids
      .map((id, order) => ({ id, order }))
      .filter(({ id, order }) => rows.find((row) => row.beat.id === id)?.beat.sortOrder !== order);
    run(
      Promise.all(
        changes.map(({ id, order }) => api.updateBeat({ projectId, beatId: id, sortOrder: order })),
      ),
    );
  };

  return (
    <div className="ob-beats">
      <button
        type="button"
        className="btn btn-ghost sm"
        data-ob="beats"
        aria-expanded={open}
        onClick={onToggle}
      >
        剧情节拍（Beat）· {rows.length}
      </button>
      {open && (
        <>
          <div className="sect-head" style={{ marginTop: 8 }}>
            <span className="muted" style={{ fontSize: 13 }}>
              可选：不拆 Beat 也能完整写完一场
            </span>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-act="addbeat"
              disabled={readOnly}
              onClick={() =>
                run(
                  api.createBeat({
                    projectId,
                    sceneId,
                    beatType: 'CUSTOM',
                    sortOrder: rows.length,
                  }),
                )
              }
            >
              <Icon name="plus" size={15} />
              添加 Beat
            </button>
          </div>
          <div id="beats">
            {phase === 'failed' && (
              <div className="pstate bad" role="alert">
                {message}
              </div>
            )}
            {phase === 'ready' && rows.length === 0 && (
              <div className="pending">
                <Icon name="list" size={28} />
                <b>还没有 Beat</b>
                <span>点击“添加 Beat”拆解这一场。</span>
              </div>
            )}
            {rows.map((row, index) => (
              <BeatCard
                key={row.beat.id}
                row={row}
                index={index}
                readOnly={readOnly}
                onDelete={() => run(api.deleteBeat({ projectId, beatId: row.beat.id }))}
                onDragStart={() => {
                  dragging.current = row.beat.id;
                }}
                onDropOn={() => drop(row.beat.id)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
