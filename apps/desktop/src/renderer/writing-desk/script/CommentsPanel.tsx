/**
 * 评论 / 备注 beside the script: the Work's comments and notes (Writing Desk notes of kind COMMENT
 * and NOTE). A new one is anchored to the scene being read; a comment can be marked resolved.
 */
import { useState } from 'react';
import type { WorkDto, WritingNoteDto } from '@hairuibo/ipc-contracts';
import { useFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { stripNumber } from '../outline/outline-model';
import { useLoaded } from '../tabs/use-loaded';
import type { OutlineScene } from './sheet-layout';

const KIND_LABEL: Readonly<Record<string, string>> = { COMMENT: '评论', NOTE: '备注' };

const timeText = (iso: string): string => {
  const date = new Date(iso);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

export function CommentsPanel({
  work,
  activeScene,
  scenes,
  readOnly,
}: {
  readonly work: WorkDto;
  readonly activeScene: string | null;
  readonly scenes: readonly OutlineScene[];
  readonly readOnly: boolean;
}): React.ReactElement {
  const { projectId, trackSave } = useWritingDesk();
  const { toast } = useFeedback();
  const { data, error, setData } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listWritingNotes({
      projectId,
      storyId: work.storyId,
    });
    return response.records.filter((note) => note.kind === 'COMMENT' || note.kind === 'NOTE');
  }, `${projectId}:${work.storyId}`);
  const [kind, setKind] = useState<'COMMENT' | 'NOTE'>('COMMENT');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (reason: unknown): void =>
    toast(reason instanceof Error ? reason.message : describeIpcError(reason));
  const scene = scenes.find((item) => item.id === activeScene);

  const add = (): void => {
    const text = body.trim();
    if (text === '') return;
    setBusy(true);
    trackSave(
      window.hairuiboAPI.createWritingNote({
        projectId,
        storyId: work.storyId,
        kind,
        body: text,
        ...(scene ? { sceneId: scene.id } : {}),
      }),
    )
      .then((note) => {
        setData((current) => [note, ...(current ?? [])]);
        setBody('');
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };

  const replace = (note: WritingNoteDto): void =>
    setData((current) => (current ?? []).map((item) => (item.id === note.id ? note : item)));

  const toggleResolved = (note: WritingNoteDto): void => {
    trackSave(
      window.hairuiboAPI.updateWritingNote({
        projectId,
        noteId: note.id,
        resolved: note.resolvedAt === null,
      }),
    )
      .then(replace)
      .catch(fail);
  };

  const remove = (note: WritingNoteDto): void => {
    trackSave(window.hairuiboAPI.deleteWritingNote({ projectId, noteId: note.id }))
      .then(() => setData((current) => (current ?? []).filter((item) => item.id !== note.id)))
      .catch(fail);
  };

  const titleOf = (note: WritingNoteDto): string => {
    const anchored = note.anchorId ? scenes.find((item) => item.id === note.anchorId) : undefined;
    const where = anchored ? `场 · ${stripNumber(anchored.title)}` : '整部作品';
    return `${where} · ${KIND_LABEL[note.kind] ?? '备注'}`;
  };

  return (
    <aside className="cmt" id="cmt" data-od-id="script-comments">
      <h3 className="h-sect">评论 / 备注</h3>
      <div className="field" style={{ marginTop: 10 }}>
        <textarea
          className="textarea"
          rows={2}
          aria-label="评论或备注内容"
          placeholder={scene ? `给“${stripNumber(scene.title)}”写一条…` : '给整部作品写一条…'}
          value={body}
          disabled={readOnly}
          onChange={(event) => setBody(event.target.value)}
        />
        <div className="row-flex" style={{ gap: 8, marginTop: 8 }}>
          <select
            className="select"
            aria-label="类型"
            value={kind}
            disabled={readOnly}
            onChange={(event) => setKind(event.target.value === 'NOTE' ? 'NOTE' : 'COMMENT')}
          >
            <option value="COMMENT">评论</option>
            <option value="NOTE">备注</option>
          </select>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="script-comment-add"
            disabled={readOnly || busy || body.trim() === ''}
            onClick={add}
          >
            添加
          </button>
        </div>
      </div>
      {error && (
        <div className="pstate bad" role="alert" style={{ marginTop: 12 }}>
          <b>无法读取评论</b>
          {error}
        </div>
      )}
      {data?.length === 0 && (
        <p className="muted" style={{ marginTop: 8, fontSize: 13 }}>
          还没有评论。
        </p>
      )}
      {data?.map((note) => (
        <div className="card" key={note.id} data-note={note.id}>
          <b style={note.resolvedAt ? { textDecoration: 'line-through' } : undefined}>
            {titleOf(note)}
          </b>
          <p className="muted" style={{ marginTop: 4 }}>
            {note.body}
          </p>
          <div className="row-flex" style={{ gap: 6, marginTop: 8 }}>
            <span className="tag">{timeText(note.createdAt)}</span>
            <span className="grow" />
            {note.kind === 'COMMENT' && (
              <button
                type="button"
                className="btn btn-ghost sm"
                disabled={readOnly}
                onClick={() => toggleResolved(note)}
              >
                {note.resolvedAt ? '重新打开' : '已解决'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost sm"
              aria-label="删除"
              disabled={readOnly}
              onClick={() => remove(note)}
            >
              删除
            </button>
          </div>
        </div>
      ))}
    </aside>
  );
}
