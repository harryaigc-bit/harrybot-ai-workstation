import { useCallback, useEffect, useRef, useState } from 'react';
import type { TeamCommand, TeamRequest, TeamView } from '../../shared/team';
import { TeamProgress } from './TeamProgress';
import type { TeamLobby } from '../../shared/team';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { TeamTasks, type FilmWork } from './TeamTasks';
import './team-film.css';

interface Props {
  request: TeamRequest;
  active: boolean;
  readOnly: boolean;
  work: FilmWork;
  onLinked?: (id: string) => void;
}

export function TeamFilm(props: Props): React.ReactElement {
  const { projectId, sessionId, workId } = props.request;
  return <TeamSession key={JSON.stringify([projectId, sessionId, workId])} {...props} />;
}

function TeamSession({ request, active, readOnly, work, onLinked }: Props): React.ReactElement {
  const { projectId, sessionId, workId } = request;
  const [team, setTeam] = useState<TeamView | null>();
  const [lobby, setLobby] = useState<TeamLobby>({ rooms: [] });
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const seq = useRef(0);
  const saving = useRef(false);
  const loading = useRef(false);
  const api = window.hairuiboTeam;
  const refresh = useCallback(
    async (force = false) => {
      if (!api || (!force && (saving.current || loading.current))) return;
      const n = ++seq.current;
      loading.current = true;
      try {
        const next = workId ? await api.read({ projectId, sessionId, workId }) : null;
        const listing = next
          ? undefined
          : await api.lobby({ projectId, sessionId, ...(workId ? { workId } : {}) });
        if (n === seq.current) {
          setLobby(listing ?? { rooms: [] });
          setTeam(next);
          setError('');
        }
      } catch (e) {
        if (n === seq.current) {
          const message = describeIpcError(e);
          if (message.includes('撤回权限')) {
            setTeam(undefined);
            setLobby({ rooms: [] });
          }
          setError(message);
        }
      } finally {
        if (n === seq.current) loading.current = false;
      }
    },
    [api, projectId, sessionId, workId],
  );
  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3500);
    return () => window.clearInterval(timer);
  }, [active, refresh]);

  async function run(command: TeamCommand): Promise<boolean> {
    if (!api || readOnly || saving.current) return false;
    saving.current = true;
    seq.current++;
    loading.current = false;
    setBusy(command.kind === 'export' ? '正在拼接全片，请保持项目打开…' : '正在处理，请稍候…');
    setNotice('');
    try {
      if (!workId && command.kind === 'join') {
        const room = lobby.rooms.find((r) => r.id === command.boardId);
        if (!room) throw new Error('影片已离线。');
        const created = await window.hairuiboAPI.createWork({
          projectId,
          category: 'MOVIE',
          title: room.title.slice(0, 80),
        });
        try {
          await api.run({ ...request, workId: created.storyId, command });
        } finally {
          onLinked?.(created.storyId);
        }
        return true;
      }
      const result = await api.run({ ...request, command });
      if (result.cancelled) return false;
      await refresh(true);
      setNotice(result.message ?? '');
      return true;
    } catch (e) {
      setNotice(describeIpcError(e));
      await refresh(true);
      return false;
    } finally {
      setBusy('');
      saving.current = false;
    }
  }
  if (!api) return <div className="team-film">未连接团队制片服务，请使用新版桌面工作站。</div>;
  const board = team?.board;
  const director = team && team.actor === team.board.director;
  const manage =
    director || board?.members.some((m) => m.id === team?.actor && m.full && !m.revoked);
  const done = board?.tasks.filter((t) => t.status === 'accepted').length ?? 0;
  return (
    <div className="team-film">
      <header className="tf-row">
        <Icon name="users" size={22} />
        <h1>团队制片</h1>
        <span className="tf-grow">{board?.title ?? work.title}</span>
        {team && (
          <span>
            {board?.members.find((m) => m.id === team.actor)?.name} · {director ? '主创' : '成员'}
          </span>
        )}
        <button type="button" onClick={() => void refresh(true)} disabled={!!busy}>
          <Icon name="refresh" size={14} />
          刷新
        </button>
        {director && board ? (
          <button
            disabled={!!busy || readOnly}
            onClick={() => void run({ kind: 'share', boardId: board.id, enabled: !team.online })}
          >
            {team.online ? '暂停共享' : '开启协作'}
          </button>
        ) : (
          (team || error || lobby.waiting) && (
            <button
              disabled={readOnly || !!busy}
              title="清除本机授权，再次加入需重新申请"
              onClick={() => void run({ kind: 'disconnect' })}
            >
              断开连接
            </button>
          )
        )}
      </header>
      {team?.offlineReason && <p className="tf-error">{team.offlineReason}</p>}
      {readOnly && <p>项目已用只读模式打开。</p>}
      {error && (
        <p className="tf-error" role="alert">
          {error} 请确认双方已在同一局域网内打开项目，工作站会自动重试。
        </p>
      )}
      {(busy || notice) && (
        <p role="status" className="tf-message">
          {busy || notice}
        </p>
      )}
      {team === undefined && !error && <p>读取协作记录中…</p>}
      {team === null && lobby.waiting && (
        <section className="tf-panel">
          正在等待《{lobby.waiting}》的主创批准，获准后自动进入。
        </section>
      )}
      {team === null && !lobby.waiting && (
        <section className="tf-intro tf-panel">
          <span className="tf-tag">局域网协作</span>
          {workId ? (
            <>
              <h2>和团队一起完成《{work.title}》</h2>
              <p>
                创建后，同一局域网内的用户能看到片名和主创署名。你批准后，成员可以查看和修改本片内容、下载素材并审核交稿。
              </p>
            </>
          ) : (
            <p>加入时将自动创建同名本机作品。主创请先在写作台建立影片。</p>
          )}
          <label>
            你的署名
            <input
              placeholder="例如 小陈 · 剪辑"
              value={name}
              maxLength={50}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {workId && (
            <div className="tf-row">
              <button
                className="tf-primary"
                disabled={!!busy || readOnly || !name.trim() || work.formatTrack === 'SHORT_DRAMA'}
                onClick={() => void run({ kind: 'create', name })}
              >
                创建团队
              </button>
            </div>
          )}
          {work.formatTrack === 'SHORT_DRAMA' && <small>请从电影台作品创建团队。</small>}
          <h2>加入团队</h2>
          {lobby.rooms.length === 0 && (
            <small>
              正在自动查找同一局域网的影片… 请保持主创项目打开并允许工作站访问专用网络。
            </small>
          )}
          {lobby.rooms.map((room) => (
            <div className="tf-row" key={room.id}>
              <strong className="tf-grow">
                {room.title} · {room.name}
              </strong>
              <button
                disabled={!!busy || readOnly || !name.trim()}
                onClick={() => void run({ kind: 'join', boardId: room.id, name })}
              >
                申请加入
              </button>
            </div>
          ))}
        </section>
      )}
      {team && board && (
        <>
          <section className="tf-panel tf-summary">
            <div className="tf-row">
              <strong>
                已采用 {done} / {board.tasks.length}
              </strong>
              <progress aria-label="采用进度" max={board.tasks.length || 1} value={done} />
              <span>{board.tasks.filter((t) => t.status === 'review').length} 待审</span>
              {manage && (
                <>
                  <span className="tf-grow">
                    已收片 {team.received.length} / {team.total} 场
                  </span>
                  <button
                    className="tf-primary"
                    disabled={!!busy || !!error || readOnly || !team.total || !!team.missing.length}
                    onClick={() => void run({ kind: 'export', boardId: board.id })}
                  >
                    导出全片 MP4
                  </button>
                </>
              )}
            </div>
            {manage && (
              <small>
                {team.total === 0
                  ? '在写作台建立正式分场后即可逐场收片。'
                  : team.missing.length
                    ? '待收片 · ' +
                      team.missing.slice(0, 6).join('、') +
                      (team.missing.length > 6 ? ' 等 ' + team.missing.length + ' 场' : '')
                    : '分场齐备，将按主项目大纲顺序拼接。'}
              </small>
            )}
            {director &&
              team.pending?.map((p) => (
                <div className="tf-row" key={p.id}>
                  <strong className="tf-grow">
                    {p.name}（{p.address}）申请加入
                  </strong>
                  {[true, false].map((allow) => (
                    <button
                      key={String(allow)}
                      disabled={!!busy || readOnly}
                      onClick={() =>
                        void run({ kind: 'access', boardId: board.id, actor: p.id, allow })
                      }
                    >
                      {allow ? '批准' : '拒绝'}
                    </button>
                  ))}
                </div>
              ))}
            <details>
              <summary>
                {board.members.filter((m) => !m.revoked).length} 人 · 团队成员 ·{' '}
                {team.online ? '局域网共享中' : '未开启局域网共享'}
              </summary>
              {board.members
                .filter((m) => !m.revoked)
                .map((m) => (
                  <div className="tf-row" key={m.id}>
                    <span className="tf-grow">
                      {m.name} · {m.id === board.director ? '主创' : m.full ? '协作者' : '成员'}
                    </span>
                    {director && m.full && m.id !== board.director && (
                      <button
                        disabled={!!busy || readOnly}
                        onClick={() =>
                          void run({ kind: 'access', boardId: board.id, actor: m.id, allow: false })
                        }
                      >
                        撤销权限
                      </button>
                    )}
                  </div>
                ))}
            </details>
          </section>
          {team.film && (
            <TeamProgress
              key={'progress-' + board.id}
              team={team}
              active={active}
              request={request}
              run={run}
              disabled={!!busy || readOnly || !!error}
            />
          )}
          <TeamTasks
            key={board.id}
            team={team}
            work={{ ...work, scenes: team.film?.scenes ?? work.scenes }}
            run={run}
            disabled={!!busy || readOnly || !!error}
          />
        </>
      )}
    </div>
  );
}
