import { useEffect, useState } from 'react';
import {
  teamStages,
  type TeamAction,
  type TeamCommand,
  type TeamView,
  type TeamTask,
  type TeamFile,
} from '../../shared/team';
import { Icon } from '../shell/Icon';

export interface FilmWork {
  title: string;
  formatTrack?: string;
  scenes: readonly {
    id: string;
    title: string;
    script?: string;
    segments: readonly {
      id: string;
      order: number;
      setups?: readonly { shotId: string; order: number; label: string }[];
    }[];
  }[];
}
interface Props {
  team: TeamView;
  work: FilmWork;
  disabled: boolean;
  run: (command: TeamCommand) => Promise<boolean>;
}
const labels = {
  assigned: '待开工',
  working: '制作中',
  review: '待审核',
  returned: '需修改',
  accepted: '已采用',
};
const timestamp = (time: number): string =>
  new Date(time).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const fileSize = (bytes: number): string =>
  bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';

export function TeamTasks(props: Props): React.ReactElement {
  const {
    team: { board, actor },
    disabled,
  } = props;
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState('');
  const director =
    actor === board.director || board.members.some((m) => m.id === actor && m.full && !m.revoked);
  const names = new Map(board.members.map((m) => [m.id, m.name]));
  const tasks = board.tasks
    .filter(
      (t) =>
        (filter === '全部' ||
          (filter === '我的任务' && t.owner === actor) ||
          filter === labels[t.status]) &&
        [t.title, t.scope, t.stage, names.get(t.owner)]
          .join(' ')
          .toLowerCase()
          .includes(keyword.trim().toLowerCase()),
    )
    .reverse();
  const task = tasks.find((t) => t.id === selected) ?? tasks[0];
  const currentId = task?.id;
  useEffect(() => {
    if (currentId) setSelected(currentId);
  }, [currentId]);
  return (
    <>
      <div className="tf-row tf-toolbar">
        <h2>制作任务</h2>
        <select aria-label="筛选任务" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {['全部', '我的任务', ...Object.values(labels)].map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
        <input
          className="tf-grow"
          type="search"
          aria-label="搜索任务"
          placeholder="搜索场次、镜头、工种或负责人"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        {director && (
          <button className="tf-primary" disabled={disabled} onClick={() => setCreating(!creating)}>
            <Icon name="plus" size={15} />
            {creating ? '收起' : '新建任务'}
          </button>
        )}
      </div>
      {creating && director && (
        <Assignment
          {...props}
          onDone={() => {
            setCreating(false);
            setSelected('');
            setFilter('全部');
            setKeyword('');
          }}
        />
      )}
      {!task ? (
        <section className="tf-panel tf-empty">
          {board.tasks.length
            ? '没有匹配的任务。'
            : director
              ? '先为团队派发第一项工作。可以从全片剧本开始，也可以选定一场一个镜头。'
              : '已加入团队，等待主创派工。这里会自动刷新。'}
        </section>
      ) : (
        <div className="tf-columns">
          <div className="tf-list" aria-label="制作任务列表">
            {tasks.map((t) => (
              <button
                key={t.id}
                className="tf-choice"
                aria-pressed={task.id === t.id}
                onClick={() => setSelected(t.id)}
              >
                <span className="tf-row">
                  <small className="tf-grow">
                    {t.stage} · {names.get(t.owner)}
                  </small>
                  <span className={'tf-tag tf-' + t.status}>{labels[t.status]}</span>
                </span>
                <strong>{t.title}</strong>
                <small>{t.scope}</small>
              </button>
            ))}
          </div>
          <TaskDetail {...props} task={task} names={names} key={task.id + ':' + task.revision} />
        </div>
      )}
    </>
  );
}

function Assignment({
  team: { board },
  work,
  run,
  disabled,
  onDone,
}: Props & { onDone: () => void }): React.ReactElement {
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState(board.director);
  const [stage, setStage] = useState<TeamTask['stage']>('剧本');
  const [sceneId, setSceneId] = useState('');
  const [shotId, setShotId] = useState('');
  const [brief, setBrief] = useState('');
  const [reference, setReference] = useState(false);
  const delivery = stage === '场次成片';
  const choices = delivery ? work.scenes.filter((s) => s.script !== 'unlinked') : work.scenes;
  const scene = choices.find((s) => s.id === sceneId);
  const shots =
    scene?.segments.flatMap((s) =>
      s.setups?.length
        ? s.setups.map((shot) => ({
            id: shot.shotId,
            label: '段 ' + s.order + ' · 镜 ' + shot.order + ' ' + shot.label,
          }))
        : [{ id: s.id, label: '段 ' + s.order }],
    ) ?? [];
  const shot = shots.find((s) => s.id === shotId);
  const scope = scene
    ? (
        '第 ' +
        (work.scenes.indexOf(scene) + 1) +
        ' 场 · ' +
        scene.title +
        (shot ? ' / ' + shot.label : '')
      ).slice(0, 255)
    : '全片';
  async function assign(): Promise<void> {
    const action: TeamAction = {
      type: 'assign',
      title,
      stage,
      owner,
      sceneId: scene?.id,
      shotId: shot?.id,
      brief,
      reference,
      scope,
    };
    if (await run({ kind: 'edit', boardId: board.id, action })) onDone();
  }
  return (
    <fieldset disabled={disabled} className="tf-panel tf-assignment">
      <label>
        任务名称
        <input
          maxLength={180}
          placeholder="例如 第三场环境声混音"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        工种
        <select
          value={stage}
          onChange={(e) => {
            setStage(e.target.value as TeamTask['stage']);
            setShotId('');
          }}
        >
          {teamStages.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        负责人
        <select value={owner} onChange={(e) => setOwner(e.target.value)}>
          {board.members
            .filter((m) => !m.revoked)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        场次
        <select
          value={sceneId}
          onChange={(e) => {
            setSceneId(e.target.value);
            setShotId('');
          }}
        >
          <option value="">{delivery ? '选择正式分场' : '全片'}</option>
          {choices.map((s, i) => (
            <option key={s.id} value={s.id}>
              {i + 1} · {s.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        镜头
        <select
          disabled={delivery || !shots.length}
          value={shotId}
          onChange={(e) => setShotId(e.target.value)}
        >
          <option value="">{scene ? '整场' : '未限定'}</option>
          {shots.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="tf-checkbox">
        <input
          type="checkbox"
          checked={reference}
          onChange={(e) => setReference(e.target.checked)}
        />
        附参考文件
      </label>
      <label className="tf-wide">
        制作说明
        <textarea
          maxLength={4000}
          placeholder="写下创作要求、交付规格和截止时间，多份参考资料可打包为 ZIP。"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
        />
      </label>
      <div className="tf-wide tf-row">
        <small className="tf-grow">
          {delivery
            ? '交付含声音的 MP4，各场请统一编码、分辨率、帧率和音轨。'
            : '需要进入全片拼接的最终视频请选择「场次成片」。'}
        </small>
        <button
          className="tf-primary"
          disabled={
            !title.trim() || (delivery && !scene) || (!!sceneId && !scene) || (!!shotId && !shot)
          }
          onClick={() => void assign()}
        >
          派发任务
        </button>
      </div>
    </fieldset>
  );
}

function TaskDetail({
  team: { board, actor, received },
  run,
  disabled,
  task,
  names,
}: Props & { task: TeamTask; names: Map<string, string> }): React.ReactElement {
  const [comment, setComment] = useState('');
  const [text, setText] = useState('');
  const [owner, setOwner] = useState(task.owner);
  const [confirm, setConfirm] = useState(false);
  const base = { taskId: task.id, expected: task.revision };
  const boardId = board.id;
  const edit = (action: TeamAction): Promise<boolean> => run({ kind: 'edit', boardId, action });
  const director =
    actor === board.director || board.members.some((m) => m.id === actor && m.full && !m.revoked);
  const open = task.status !== 'accepted' && task.status !== 'review';
  const last = task.versions.at(-1);
  const current = task.currentFile ?? last?.file;
  const other = current && current.revision !== last?.file.revision;
  const download = (file: TeamFile): React.ReactElement => (
    <button
      className="tf-download"
      onClick={() => void run({ kind: 'save', boardId, revision: file.revision })}
    >
      <Icon name="download" size={14} />
      另存 {file.name} · {fileSize(file.size)}
    </button>
  );
  return (
    <fieldset className="tf-panel tf-detail" disabled={disabled}>
      <small>
        {task.scope} · {task.stage} · {names.get(task.owner)}
      </small>
      <h2>{task.title}</h2>
      {task.brief && <p>{task.brief}</p>}
      {task.referenceFile && <div>参考资料 {download(task.referenceFile)}</div>}
      {open && director && board.members.length > 1 && (
        <div className="tf-row">
          <select aria-label="改派负责人" value={owner} onChange={(e) => setOwner(e.target.value)}>
            {board.members
              .filter((m) => !m.revoked)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
          <button
            disabled={owner === task.owner}
            onClick={() => void edit({ type: 'reassign', ...base, owner })}
          >
            改派
          </button>
        </div>
      )}
      {open && actor === task.owner && (
        <>
          <label>
            交稿说明
            <textarea
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                task.stage === '场次成片'
                  ? '请提交本场最终 MP4，包含混音。'
                  : '说明本次改动。多个文件可打包为 ZIP。'
              }
            />
          </label>
          <div className="tf-row">
            {task.status !== 'working' && (
              <button onClick={() => void edit({ type: 'start', ...base })}>开始制作</button>
            )}
            <button
              className="tf-primary"
              onClick={() => void edit({ type: 'submit', ...base, text })}
            >
              选择文件并交稿
            </button>
          </div>
        </>
      )}
      {other && <div>当前稿件 {download(current)}</div>}
      {last && (
        <section className="tf-block">
          <h3>交付版本 · {task.versions.length}</h3>
          {[...task.versions].reverse().map((v, i) => (
            <div className="tf-version" key={v.file.revision}>
              <small>
                V{task.versions.length - i} · {names.get(v.author)} · {timestamp(v.time)} ·{' '}
                {labels[v.decision ?? 'review']}
              </small>
              {v.text && <p>{v.text}</p>}
              {download(v.file)}
              {v.feedback && <p className="tf-feedback">审核意见 · {v.feedback}</p>}
            </div>
          ))}
        </section>
      )}
      {director && task.status === 'review' && (
        <>
          <label>
            审核意见
            <textarea
              maxLength={4000}
              placeholder="退回时请写明修改要求"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="tf-row">
            <button
              disabled={!text.trim()}
              onClick={() => void edit({ type: 'review', ...base, text, accept: false })}
            >
              退回修改
            </button>
            <button
              className="tf-primary"
              onClick={() => void edit({ type: 'review', ...base, text, accept: true })}
            >
              {other ? '采用当前稿' : '采用 V' + task.versions.length}
            </button>
          </div>
        </>
      )}
      {director &&
        task.stage === '场次成片' &&
        task.status === 'accepted' &&
        current &&
        (received.includes(current.revision) ? (
          <strong>已收片 · 当前采用版本</strong>
        ) : confirm ? (
          <div className="tf-row">
            <small>将设为该场当前成片，旧版本仍保留。</small>
            <button onClick={() => setConfirm(false)}>取消</button>
            <button
              className="tf-primary"
              onClick={() => void run({ kind: 'receive', boardId, ...base })}
            >
              确认收片
            </button>
          </div>
        ) : (
          <button className="tf-primary" onClick={() => setConfirm(true)}>
            收进主项目
          </button>
        ))}
      <section className="tf-block">
        <h3>任务讨论 · {task.comments.length}</h3>
        {task.comments.map((c, i) => (
          <p key={i}>
            <small>
              {names.get(c.author)} · {timestamp(c.time)}
            </small>
            <br />
            {c.text}
          </p>
        ))}
        <div className="tf-row">
          <textarea
            className="tf-grow"
            aria-label="留言"
            placeholder="给团队留言"
            maxLength={4000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button
            disabled={!comment.trim()}
            onClick={() =>
              void edit({ type: 'comment', taskId: task.id, text: comment }).then((ok) => {
                if (ok) setComment('');
              })
            }
          >
            发送
          </button>
        </div>
      </section>
    </fieldset>
  );
}
