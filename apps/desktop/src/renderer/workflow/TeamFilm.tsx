import { useCallback, useEffect, useRef, useState } from 'react';
import type { TeamCommand, TeamRequest, TeamView } from '../../shared/team';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { TeamTasks, type FilmWork } from './TeamTasks';
import './team-film.css';

interface Props {
  request: TeamRequest;
  active: boolean;
  readOnly: boolean;
  work: FilmWork;
}

export function TeamFilm(props: Props): React.ReactElement {
  const { projectId, sessionId, workId } = props.request;
  return <TeamSession key={JSON.stringify([projectId, sessionId, workId])} {...props} />;
}

function TeamSession({ request, active, readOnly, work }: Props): React.ReactElement {
  const { projectId, sessionId, workId } = request;
  const [team, setTeam] = useState<TeamView | null>();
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
        const next = await api.read({ projectId, sessionId, workId });
        if (n === seq.current) {
          setTeam(next);
          setError('');
        }
      } catch (e) {
        if (n === seq.current) setError(describeIpcError(e));
      } finally {
        if (n === seq.current) loading.current = false;
      }
    },
    [api, projectId, sessionId, workId],
  );
  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 8000);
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
        {(team || error) && (
          <button
            disabled={readOnly || !!busy}
            title="仅断开本机连接，保留共享记录"
            onClick={() => void run({ kind: 'disconnect' })}
          >
            断开连接
          </button>
        )}
      </header>
      {readOnly && <p>项目已用只读模式打开。</p>}
      {error && (
        <p className="tf-error" role="alert">
          {error} 请检查局域网连接和目录权限，再刷新或断开重连。
        </p>
      )}
      {(busy || notice) && (
        <p role="status" className="tf-message">
          {busy || notice}
        </p>
      )}
      {team === undefined && !error && <p>读取协作记录中…</p>}
      {team === null && (
        <section className="tf-intro tf-panel">
          <span className="tf-tag">局域网协作</span>
          <h2>和团队一起完成《{work.title}》</h2>
          <p>
            主创在自己的电脑上共享一个可读写的文件夹，创建团队后把影片目录发给成员。每个人用自己的本机项目加入。
          </p>
          <label>
            你的署名
            <input
              placeholder="例如 小陈 · 剪辑"
              value={name}
              maxLength={50}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="tf-row">
            <button
              className="tf-primary"
              disabled={!!busy || readOnly || !name.trim() || work.formatTrack === 'SHORT_DRAMA'}
              onClick={() => void run({ kind: 'create', name })}
            >
              创建团队
            </button>
            <button
              disabled={!!busy || readOnly || !name.trim()}
              onClick={() => void run({ kind: 'join', name })}
            >
              加入团队
            </button>
          </div>
          <small>
            {work.formatTrack === 'SHORT_DRAMA'
              ? '主创请切换至电影台作品创建团队。'
              : '创建时选择共享位置，加入时选择其中的 Film- 影片文件夹。'}{' '}
            只与可信队员共享，勿共用项目数据库。
          </small>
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
              {director && (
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
            {director && (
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
            <details open={!board.tasks.length}>
              <summary>{board.members.length} 人 · 团队成员与共享目录</summary>
              <p>
                {board.members
                  .map((m) => m.name + (m.id === board.director ? '（主创）' : ''))
                  .join('、')}
              </p>
              <div className="tf-path">{team.folder}</div>
              <small>
                把此目录的局域网共享路径发给队员，例如
                \\主机名\影片共享\Film-片名。各自的盘符可能不同。
              </small>
            </details>
          </section>
          <TeamTasks
            key={board.id}
            team={team}
            work={work}
            run={run}
            disabled={!!busy || readOnly || !!error}
          />
        </>
      )}
    </div>
  );
}
