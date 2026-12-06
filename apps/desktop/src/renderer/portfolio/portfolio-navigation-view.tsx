/**
 * U2 of the 作品集: one column that goes down page by page — 功能 (电影台 / 短剧台) → 作品 → 作品总览 and
 * the 幕 / 集 of the work — with an explicit way back on every level. All data comes from the
 * production store (the project's works and divisions and their source titles); nothing is invented.
 */
import { useState } from 'react';
import { TextPromptDialog } from '../shell/DialogKit';
import { Icon } from '../shell/Icon';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { usePortfolioUnitOps } from './portfolio-unit-ops';
import { usePortfolioWorkOps } from './portfolio-work-ops';
import { WorkCover } from '../work-intro/WorkCover';
import { useWorkPackNavigation, WorkPackRows } from '../work-intro/work-pack-navigation';

import { compactActTitle, compactSceneTitle } from './portfolio-unit-title';

const PLATFORM_NAMES = { MOVIE: '电影台', SHORT_DRAMA: '短剧台' } as const;
const READ_ONLY_HINT = '当前项目以只读方式打开，不能修改。';

export function PortfolioNavigation({ state, store, packSelection }: PortfolioViewProps & {
  packSelection?: { name: string | null; setName(name: string | null): void };
}): React.ReactElement {
  const nav = state.navigation,
    business = state.production?.state;
  const [adding, setAdding] = useState(false);
  const disabled = portfolioDisabled(state);
  const kind = nav?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const works = business?.works.filter((item) => item.kind === kind) ?? [];
  const work = business?.works.find((item) => item.id === nav?.workId);
  const workTitle = state.sources?.works.find((item) => item.id === work?.id)?.title ?? '来源缺失';
  const isList = nav?.route === 'WORK_LIST';
  const unit = work?.kind === 'SHORT_DRAMA' ? '集' : '幕';
  const others = state.otherWorks.filter((item) => item.kind === kind);
  const countOf = (platform: 'MOVIE' | 'SHORT_DRAMA'): number =>
    business?.works.filter((item) => item.kind === platform).length ?? 0;
  const reset = {
    workId: null,
    actOrEpisodeId: null,
    selectedSegmentId: null,
    selectedNodeId: null,
  } as const;

  const titleOfWork = (id: string): string =>
    state.sources?.works.find((source) => source.id === id)?.title ?? '来源缺失';
  // 删除作品 (right-click a work row): the Story, the 作品集 entry and the 角色库合集 go together, after a warning
  const workOps = usePortfolioWorkOps({ state, store, disabled, titleOf: titleOfWork });
  const projectId = state.project?.projectId ?? '';
  const packs = useWorkPackNavigation(`${projectId}:${kind}`, works, (item) => titleOfWork(item.id),
    packSelection);
  const packMember = packs.pack?.members.find(({ item }) => item.id === work?.id);
  const unitsOf = business?.divisions.filter((item) => item.workId === work?.id) ?? [];
  const [toggledActs, setToggledActs] = useState<Record<string, boolean>>({});
  const selected = unitsOf.find((item) => item.id === nav?.actOrEpisodeId);
  const scenesByAct = new Map<string, { scene: (typeof unitsOf)[number]; ordinal: number }[]>();
  let sceneCount = 0;
  for (const scene of unitsOf) {
    if (!scene.parentActId || scene.detachedAt) continue;
    const siblings = scenesByAct.get(scene.parentActId) ?? [];
    siblings.push({ scene, ordinal: ++sceneCount });
    scenesByAct.set(scene.parentActId, siblings);
  }
  const defaultOpenActId =
    selected?.parentActId ??
    (selected && scenesByAct.has(selected.id) ? selected.id : scenesByAct.keys().next().value);
  const isActOpen = (actId: string): boolean => {
    const key = `${work?.id ?? ''}:${actId}`;
    return Object.hasOwn(toggledActs, key)
      ? Boolean(toggledActs[key])
      : actId === defaultOpenActId || selected?.parentActId === actId;
  };
  // 重命名 / 上移 / 下移 / 移除 of a unit (right-click): the work's own Story acts, announced to the other modules
  const unitOps = usePortfolioUnitOps({
    state,
    store,
    workId: work?.id ?? null,
    category: work?.kind ?? 'MOVIE',
    unit,
    units: unitsOf
      .filter((item) => item.detachedAt === undefined && item.kind !== 'SCENE')
      .map((item) => ({
        id: item.id,
        title: state.sources?.divisions.find((source) => source.id === item.id)?.title ?? '',
      })),
    disabled,
  });
  // an archived (detached) unit: its act was removed, its production history stays here, read-only
  const titleOfUnit = (id: string): string =>
    state.sources?.divisions.find((source) => source.id === id)?.title ?? '未命名';
  const started = new Set(
    business?.segments.filter((part) => part.state === 'ACTIVE').map((part) => part.actOrEpisodeId),
  );
  const unitRow = (
    item: (typeof unitsOf)[number],
    archived: boolean,
    label = titleOfUnit(item.id),
  ): React.ReactElement => (
    <button
      key={item.id}
      type="button"
      className="nav-row"
      data-od-id={`division-${item.id}`}
      data-archived={archived ? '' : undefined}
      aria-selected={nav?.actOrEpisodeId === item.id}
      title={titleOfUnit(item.id)}
      onClick={() => void store.navigate({ actOrEpisodeId: item.id, route: 'PRODUCTION' })}
      onContextMenu={
        archived || item.kind === 'SCENE' ? undefined : (event) => unitOps.menuFor(event, item.id)
      }
    >
      <span className="grow" style={{ fontWeight: 400 }}>
        {label}
      </span>
      {item.kind === 'SCENE' && !archived && started.has(item.id) && (
        <span className="pf-working-dot" role="img" aria-label="已开工" title="已开工" />
      )}
      {archived && <span className="tag">已归档</span>}
    </button>
  );

  const create = async (title: string): Promise<void> => {
    if (!isList && work?.kind !== 'SHORT_DRAMA') return;
    const before = new Set(
      isList ? business?.works.map((item) => item.id) : business?.divisions.map((item) => item.id),
    );
    const success = isList
      ? await store.createWork(kind, title)
      : work && (await store.mutate({ action: 'create-division', workId: work.id, title }));
    if (!success) throw new Error(store.getState().error ?? '没有创建成功，请重试。');
    const next = store.getState().production?.state;
    // the newest one: the unit just made is stored last (earlier ones may have appeared from other modules)
    const created = isList
      ? next?.works.filter((item) => !before.has(item.id)).at(-1)
      : next?.divisions.filter((item) => !before.has(item.id)).at(-1);
    if (created)
      await store.navigate(
        isList
          ? { ...reset, workId: created.id, route: 'WORK_CONTENT', platform: kind }
          : {
              actOrEpisodeId: created.id,
              selectedSegmentId: null,
              selectedNodeId: null,
              route: 'PRODUCTION',
            },
      );
  };

  const back = (label: string, onClick: () => void): React.ReactElement => (
    <button type="button" className="u2-back" aria-label={`返回上一级：${label}`} onClick={onClick}>
      <Icon name="chevL" size={15} />
      {label}
    </button>
  );
  const addRow = (label: string, odId: string): React.ReactElement => (
    <button
      type="button"
      className="nav-row add"
      data-od-id={odId}
      disabled={disabled}
      title={state.project?.readOnly ? READ_ONLY_HINT : undefined}
      onClick={() => setAdding(true)}
    >
      <Icon name="plus" size={16} />
      <span className="grow">{label}</span>
    </button>
  );

  let body: React.ReactElement;
  if (!nav || nav.route === 'PLATFORM') {
    body = (
      <>
        <div className="u2-head">
          <div className="u2-title">作品集</div>
        </div>
        <div className="u2-scroll" aria-label="功能">
          <div className="u2-label">功能</div>
          {(['MOVIE', 'SHORT_DRAMA'] as const).map((platform) => (
            <button
              key={platform}
              type="button"
              className="nav-row"
              data-od-id={`plat-${platform === 'MOVIE' ? 'film' : 'drama'}`}
              disabled={!state.project || state.busy}
              onClick={() => void store.navigate({ ...reset, platform, route: 'WORK_LIST' })}
            >
              <Icon name={platform === 'MOVIE' ? 'film' : 'video'} size={16} />
              <span className="grow">{PLATFORM_NAMES[platform]}</span>
              <span className="sub">{countOf(platform)}</span>
              <Icon name="chevR" size={14} />
            </button>
          ))}
          <div className="nav-row soon" aria-disabled="true">
            <Icon name="star" size={16} />
            <span className="grow">创意广告</span>
            <span className="tag">即将上线</span>
          </div>
        </div>
      </>
    );
  } else if (isList) {
    body = (
      <>
        <div className="u2-head">
          {packs.pack
            ? back(PLATFORM_NAMES[kind], packs.close)
            : back('作品集', () => void store.navigate({ ...reset, route: 'PLATFORM' }))}
          <div className="u2-title">{packs.pack?.name ?? PLATFORM_NAMES[kind]}</div>
        </div>
        <div className="u2-scroll" aria-label="作品">
          {!packs.pack && addRow('添加作品', 'add-work')}
          <WorkPackRows rows={packs.rows} open={packs.open} renderWork={(item, label) => (
            <button
              key={item.id}
              type="button"
              className="nav-row work"
              data-od-id={`work-${item.id}`}
              onClick={() =>
                void store.navigate({ ...reset, workId: item.id, route: 'WORK_CONTENT' })
              }
              onContextMenu={(event) => workOps.menuFor(event, item.id)}
            >
              <WorkCover projectId={projectId} storyId={item.id} title={titleOfWork(item.id)} />
              <span className="grow">{label}</span>
            </button>
          )} />
          {!works.length && (
            <div className="muted" style={{ padding: 10, fontSize: 13 }}>
              尚无作品
            </div>
          )}
          {!packs.pack && (others.length > 0 || state.otherUnreadable > 0) && (
            <details key={kind} data-od-id="other-works">
              <summary className="u2-label">其他项目作品</summary>
              {others.map((item) => (
                <button
                  key={`${item.projectId}:${item.workId}`}
                  type="button"
                  className="nav-row"
                  data-od-id={`work-${item.workId}`}
                  data-other-work=""
                  disabled={state.busy}
                  onClick={() => void store.openOtherWork(item)}
                  onContextMenu={workOps.menuForOther}
                >
                  <WorkCover
                    projectId={item.projectId}
                    storyId={null}
                    tintId={item.workId}
                    title={item.title}
                  />
                  <span className="grow">{item.title}</span>
                </button>
              ))}
              {state.otherUnreadable > 0 && (
                <div className="muted" role="status" style={{ padding: 10, fontSize: 12 }}>
                  有 {state.otherUnreadable}{' '}
                  处较早保存的数据暂时无法读取，其中的作品未列出，原数据没有被改动。
                </div>
              )}
            </details>
          )}
        </div>
      </>
    );
  } else {
    body = (
      <>
        <div className="u2-head">
          {back(packs.pack?.name ?? PLATFORM_NAMES[kind], () =>
            void store.navigate({ ...reset, route: 'WORK_LIST' }),
          )}
          <div className="u2-title" style={{ fontSize: 15 }}>
            {packMember?.label ?? workTitle}
          </div>
        </div>
        <div className="u2-scroll pf-u2-scroll" aria-label={`${workTitle}的${unit}`}>
          <button
            type="button"
            className="nav-row"
            data-od-id="work-overview"
            aria-selected={nav.route === 'WORK_CONTENT'}
            onClick={() =>
              void store.navigate({
                actOrEpisodeId: null,
                selectedSegmentId: null,
                selectedNodeId: null,
                route: 'WORK_CONTENT',
              })
            }
          >
            <Icon name="book" size={16} />
            <span className="grow">作品总览</span>
          </button>
          <div className="u2-label">{kind === 'MOVIE' ? '分场' : unit}</div>
          {unitsOf
            .filter((item) => !item.detachedAt && item.kind !== 'SCENE')
            .map((item, index) => {
              const fullTitle = titleOfUnit(item.id);
              const label = item.kind === 'ACT' ? compactActTitle(fullTitle, index + 1) : fullTitle;
              const scenes = scenesByAct.get(item.id);
              if (!scenes?.length) return unitRow(item, false, label);
              const open = isActOpen(item.id);
              const startedInAct = scenes.filter(({ scene }) => started.has(scene.id)).length;
              return (
                <section className="portfolio-act-scenes" key={item.id} aria-label={fullTitle}>
                  <h3>
                    <button
                      className="nav-row pf-act-toggle"
                      type="button"
                      aria-expanded={open}
                      aria-controls={'act-scenes-' + item.id}
                      title={fullTitle}
                      onClick={() =>
                        setToggledActs((prev) => ({
                          ...prev,
                          [`${work?.id ?? ''}:${item.id}`]: !open,
                        }))
                      }
                      onContextMenu={(event) => unitOps.menuFor(event, item.id)}
                    >
                      <Icon name={open ? 'chevD' : 'chevR'} size={14} />
                      <span className="grow">{label}</span>
                      <span
                        className="pf-act-meta"
                        data-started={startedInAct > 0 ? '' : undefined}
                        title={
                          startedInAct > 0
                            ? `已开工 ${startedInAct} / ${scenes.length} 场`
                            : `共 ${scenes.length} 场`
                        }
                      >
                        {startedInAct > 0 ? `${startedInAct}/${scenes.length}` : scenes.length}
                      </span>
                    </button>
                  </h3>
                  <div
                    id={'act-scenes-' + item.id}
                    className="pf-act-scenes-list"
                    hidden={!open}
                  >
                    {scenes.map(({ scene, ordinal }) =>
                      unitRow(scene, false, compactSceneTitle(titleOfUnit(scene.id), ordinal)),
                    )}
                    {business?.timelines.some((line) => line.actOrEpisodeId === item.id) && (
                      <button
                        type="button"
                        className="nav-row pf-legacy-act"
                        data-od-id={`division-${item.id}`}
                        aria-selected={nav.actOrEpisodeId === item.id}
                        onClick={() =>
                          void store.navigate({ actOrEpisodeId: item.id, route: 'PRODUCTION' })
                        }
                        onContextMenu={(event) => event.preventDefault()}
                      >
                        <span className="grow">整幕制作</span>
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          {work?.kind === 'SHORT_DRAMA' && addRow(`添加${unit}`, 'add-division')}
          {unitsOf.some((item) => item.detachedAt !== undefined) && (
            <>
              <div className="u2-label" data-od-id="archived-units">
                已归档（已从写作台移除）
              </div>
              {unitsOf
                .filter((item) => item.detachedAt !== undefined)
                .map((item) => unitRow(item, true))}
            </>
          )}
        </div>
        {sceneCount > 0 && (
          <div className="u2-foot pf-u2-progress">
            <div className="pf-u2-progress-row">
              <span>制作进度</span>
              <strong>
                {
                  unitsOf.filter(
                    (item) => item.kind === 'SCENE' && !item.detachedAt && started.has(item.id),
                  ).length
                }{' '}
                / {sceneCount} 场
              </strong>
            </div>
            <div className="pf-u2-progress-bar" aria-hidden="true">
              <span
                style={{
                  width: `${Math.round(
                    (unitsOf.filter(
                      (item) => item.kind === 'SCENE' && !item.detachedAt && started.has(item.id),
                    ).length /
                      sceneCount) *
                      100,
                  )}%`,
                }}
              />
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {body}
      {unitOps.dialogs}
      {workOps.dialogs}
      {adding && (
        <TextPromptDialog
          title={isList ? '添加作品' : `添加${unit}`}
          label={isList ? '作品名称' : `${unit}名称`}
          okLabel="创建"
          maxLength={1000}
          validate={(value) => (value === '' ? `请填写${isList ? '作品' : unit}名称。` : null)}
          onSubmit={create}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
