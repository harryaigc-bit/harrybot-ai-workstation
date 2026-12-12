import { useState, useEffect } from 'react';
import type { TeamView, TeamCommand, TeamRequest, FilmSnapshot } from '../../shared/team';

type Entry = FilmSnapshot['entries'][number];
interface Props {
  team: TeamView;
  active: boolean;
  disabled: boolean;
  request: TeamRequest;
  run: (cmd: TeamCommand) => Promise<boolean>;
}
export function TeamProgress({
  team,
  active,
  disabled,
  request,
  run,
}: Props): React.ReactElement | null {
  const { board, actor, film } = team;
  const boardId = board.id;
  const [tab, setTab] = useState('影片进度');
  const [group, setGroup] = useState('');
  const [draft, setDraft] = useState<Entry>();
  const key = draft?.key;
  const [warning, setWarning] = useState('');
  const { projectId, sessionId, workId } = request;
  useEffect(() => {
    if (!key || !active) return;
    let live = true;
    const renew = (): void => {
      void window.hairuiboTeam
        ?.run({ projectId, sessionId, workId, command: { kind: 'lock', boardId, key } })
        .then(
          () => {
            if (live) setWarning('');
          },
          () => {
            if (live) setWarning('续锁失败，已保留草稿。请检查连接和最新内容。');
          },
        );
    };
    const timer = window.setInterval(renew, 30000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [key, active, projectId, sessionId, workId, boardId]);
  if (!film) return null;
  const name = (id: string): string => board.members.find((m) => m.id === id)?.name ?? '成员';
  const shots = film.scenes.flatMap((s) => s.segments.flatMap((p) => p.setups));
  const groups = [...new Set(film.entries.map((e) => e.group))];
  const selected = groups.includes(group) ? group : groups[0];
  const history = [
    ...film.history,
    ...board.tasks.flatMap((t) =>
      t.versions.map((v) => ({
        time: v.time,
        author: v.author,
        label: t.title + ' · ' + v.file.name,
        before: '',
        after: [v.text, v.feedback].filter(Boolean).join(' / '),
      })),
    ),
  ].sort((a, b) => b.time - a.time);
  return (
    <section className="tf-panel">
      <div className="tf-row">
        {['影片进度', '已有创作', '素材', '提交记录'].map((label) => (
          <button
            key={label}
            aria-pressed={tab === label}
            className={tab === label ? 'tf-primary' : ''}
            onClick={() => setTab(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <div style={{ maxHeight: 370, overflowY: 'auto', overflowWrap: 'anywhere' }}>
        {tab === '影片进度' && (
          <>
            <p>
              {film.scenes.length} 场 · 已选片 {shots.filter((s) => s.ready).length} /{' '}
              {shots.length} 镜 · {film.people.length} 个人物 · {film.assets.length} 份文件
            </p>
            {film.scenes.map((s, i) => (
              <details key={s.id}>
                <summary>
                  {i + 1} · {s.title} ·{' '}
                  {s.script === 'saved' ? '已有剧本' : s.script === 'unlinked' ? '未关联' : '待写'}{' '}
                  · {s.segments.length} 段
                </summary>
                {s.segments.map((p) => (
                  <div key={p.id}>
                    <p>
                      段 {p.order} · {p.durationSeconds} 秒 {p.prompt}
                    </p>
                    {p.setups.map((t) => (
                      <div key={t.shotId}>
                        镜 {t.order} · {t.label} · {t.ready ? '已选片' : '待选片'}
                      </div>
                    ))}
                  </div>
                ))}
              </details>
            ))}
          </>
        )}
        {tab === '已有创作' && (
          <>
            {draft ? (
              <div className="tf-block">
                <label>
                  {draft.group} · {draft.label}
                  <textarea
                    rows={7}
                    maxLength={draft.key.startsWith('material-') ? 2000 : 24000}
                    value={draft.text}
                    onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  />
                </label>
                <small>
                  {warning || '正在编辑，其他成员暂时无法修改此条。保存后将同步到主创项目。'}
                </small>
                <div className="tf-row">
                  <button
                    disabled={disabled}
                    onClick={() =>
                      void run({
                        kind: 'write',
                        boardId,
                        key: draft.key,
                        version: draft.version,
                        text: draft.text,
                      }).then((ok) => {
                        if (ok) setDraft(undefined);
                      })
                    }
                  >
                    保存到主项目
                  </button>
                  <button
                    onClick={() => {
                      setDraft(undefined);
                      void run({ kind: 'lock', boardId, key: draft.key, release: true });
                    }}
                  >
                    取消编辑
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="tf-row">
                  {groups.map((g) => (
                    <button
                      key={g}
                      className={g === selected ? 'tf-primary' : ''}
                      onClick={() => setGroup(g)}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                {film.entries
                  .filter((e) => e.group === selected)
                  .map((e) => {
                    const lock = film.locks.find((l) => l.key === e.key && l.actor !== actor);
                    return (
                      <div className="tf-block" key={e.key}>
                        <div className="tf-row">
                          <strong className="tf-grow">{e.label}</strong>
                          <button
                            disabled={disabled || !!lock}
                            onClick={() =>
                              void run({ kind: 'lock', boardId, key: e.key }).then((ok) => {
                                if (ok) {
                                  setWarning('');
                                  setDraft(e);
                                }
                              })
                            }
                          >
                            {lock ? name(lock.actor) + ' 编辑中' : '编辑'}
                          </button>
                        </div>
                        <p style={{ whiteSpace: 'pre-wrap' }}>{e.text || '尚未填写'}</p>
                      </div>
                    );
                  })}
              </>
            )}
          </>
        )}
        {tab === '素材' && (
          <>
            <p>{film.people.join('、')}</p>
            <p>{film.materials.join('、')}</p>
            {!film.assets.length && <small>暂无可下载的影片素材。</small>}
            {film.assets.map((a) => (
              <div key={a.id} className="tf-row">
                <span className="tf-grow">
                  {a.name} · {(a.size / 1048576).toFixed(2)} MB
                </span>
                <button
                  disabled={disabled}
                  onClick={() => void run({ kind: 'asset', boardId, assetId: a.id })}
                >
                  下载
                </button>
              </div>
            ))}
          </>
        )}
        {tab === '提交记录' && (
          <>
            <p>
              {actor === board.director ? '全部提交' : '我的提交'} · {history.length} 条
            </p>
            {history.map((h, i) => (
              <details key={i}>
                <summary>
                  {new Date(h.time).toLocaleString()} · {name(h.author)} · {h.label}
                </summary>
                {h.before && <p>原文 · {h.before}</p>}
                <p>{h.after || '（无文字）'}</p>
              </details>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
