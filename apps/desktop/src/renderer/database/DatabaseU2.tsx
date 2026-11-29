/**
 * U2 of the 数据库: the ten libraries, and inside a library ONE category tree that stays in place — the package's
 * categories and the user's own together, unfolded with chevrons — so the author never leaves the column to switch
 * category. Libraries with a project part (场景 服装 道具 声音, and 表情 with its 作品集表情) have a peer 作品集 section under
 * the tree. The 表情库 keeps its fixed FACS 系统 block above its collections.
 * Without the delivered package the library's own directory of categories is shown instead (page by page, with a way back).
 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../shell/Icon';
import { useDatabase } from './DatabaseProvider';
import type { DatabaseNav } from './DatabaseProvider';
import { FACS_2D, FACS_3D, WORLD_MAP_NODE } from './facs-reference';
import { LIBRARIES, LIBRARY_BY_KEY } from './library-meta';
import { ReferenceU2Tree } from './reference/ReferenceNav';
import { useReferenceLibrary } from './reference/ReferenceLibraryProvider';
import { NewWorkDialog } from './WorkLibraryView';
import { useWorkMenu } from '../work-menu/work-menu';
import './database.css';

export function DatabaseU2(): React.ReactElement {
  const db = useDatabase();
  const ref = useReferenceLibrary();
  const { nav } = db;
  const [newWorkOpen, setNewWorkOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherFilter, setSwitcherFilter] = useState('');
  const switcherRef = useRef<HTMLDivElement>(null);
  const scopeMemory = useRef(new Map<string, Partial<DatabaseNav>>());

  useEffect(() => {
    if (!switcherOpen) return;
    const onDown = (event: MouseEvent): void => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [switcherOpen]);
  // the right-click of a work row: the same menu and dialogs as the 写作台, 角色库 and 作品集 (the real deletion)
  const workMenu = useWorkMenu({
    projectId: db.projectId ?? '',
    source: 'database',
    disabled: db.readOnly || db.projectId === null,
    titleOf: (workId) => db.works.find((item) => item.storyId === workId)?.title ?? '',
    open: (workId) =>
      db.go({
        key: nav.key,
        group: 'project',
        categoryPath: [],
        selected: null,
        workId,
      }),
    onChanged: async (change) => {
      await db.reloadWorks();
      await db.reloadWorkCounts();
      // the deleted work was open: back to the library's own categories, nothing of it left on the page
      if (change.kind === 'deleted' && change.workId === nav.workId) {
        ref.setCategory([]);
        db.go({
          key: nav.key,
          group:
            nav.key !== null && LIBRARY_BY_KEY.get(nav.key)?.projectPart === true ? 'global' : null,
          categoryPath: [],
          selected: null,
          workId: null,
        });
      }
    },
  });
  const library = nav.key === null ? null : (LIBRARY_BY_KEY.get(nav.key) ?? null);

  if (library === null) {
    return (
      <>
        <div className="u2-head">
          <div className="u2-title">数据库</div>
        </div>
        <div className="u2-scroll" aria-label="专业库">
          {LIBRARIES.map((item) => (
            <button
              key={item.key}
              type="button"
              className="nav-row"
              data-lib={item.key}
              data-od-id={`lib-${item.key.toLowerCase()}`}
              onClick={() =>
                db.go({
                  key: item.key,
                  group: item.projectPart ? 'global' : null,
                  categoryPath: [],
                  selected: null,
                })
              }
            >
              <Icon name={item.icon} size={16} />
              <span className="grow">{item.name}</span>
              <Icon name="chevR" size={14} />
            </button>
          ))}
        </div>
      </>
    );
  }

  const open = (next: Partial<DatabaseNav>): void =>
    db.go({
      key: library.key,
      group: nav.group,
      categoryPath: nav.categoryPath,
      selected: null,
      workId: null,
      ...next,
    });
  const inProject = nav.group === 'project';
  // 数据库 | 作品集: one scope at a time, each remembers where the author was
  const switchScope = (target: 'library' | 'works'): void => {
    if ((target === 'works') === inProject) return;
    scopeMemory.current.set(`${library.key}:${inProject ? 'works' : 'library'}`, {
      categoryPath: nav.categoryPath,
      selected: nav.selected,
      workId: nav.workId ?? null,
    });
    const saved = scopeMemory.current.get(`${library.key}:${target}`);
    if (target === 'works')
      open({
        group: 'project',
        categoryPath: [],
        selected: saved?.selected ?? null,
        workId: saved?.workId ?? (library.hasWorkGroups ? null : (db.works[0]?.storyId ?? null)),
      });
    else {
      open({
        group: 'global',
        categoryPath: saved?.categoryPath ?? [],
        selected: saved?.selected ?? null,
        workId: null,
      });
    }
  };
  // the package is there: the library's categories are ONE tree (package + the user's own), always visible
  const unified = ref.status?.state === 'ready' && ref.tree?.id === library.key;
  const lastCategory = db.trail[db.trail.length - 1];
  // without the package the own directory still goes down page by page
  const legacyDepth = unified ? 0 : nav.categoryPath.length;
  const backLabel =
    legacyDepth > 1 ? (db.trail[db.trail.length - 2]?.name ?? library.name) : '数据库';
  const goBack = (): void => {
    if (legacyDepth > 0) db.goUp();
    else db.go({ key: null, group: null, categoryPath: [], selected: null });
  };
  const title = unified ? library.name : (lastCategory?.name ?? library.name);
  const canQuickAdd = inProject ? db.projectId !== null && !db.readOnly : library.fields.length > 0;
  const filteredLibraries = LIBRARIES.filter((item) => {
    const q = switcherFilter.trim().toLowerCase();
    return !q || item.name.toLowerCase().includes(q) || item.key.toLowerCase().includes(q);
  });

  const toolsEl = (
    <div className="u2-head-tools">
      {library.projectPart && (
        <>
          <span
            className="u2-scope-info"
            title={
              inProject
                ? '作品集是这个项目自己的内容（Project），与通用内容相互独立。'
                : '这里是可复用的通用内容（Global），不属于任何一个作品。'
            }
            aria-label={inProject ? '作品集说明' : '通用库说明'}
          >
            ⓘ
          </span>
          <span className="hrb-sr-only">
            {inProject
              ? '作品集是这个项目自己的内容（Project），与通用内容相互独立。'
              : '这里是可复用的通用内容（Global），不属于任何一个作品。'}
          </span>
        </>
      )}
      {canQuickAdd && (
        <button
          type="button"
          className="u2-head-add"
          data-od-id={inProject ? 'work-new' : 'add-entry'}
          aria-label={inProject ? '新建作品' : '新增条目'}
          title={inProject ? '新建作品' : '新增条目'}
          onClick={() => {
            if (inProject) setNewWorkOpen(true);
            else db.setNewEntryOpen(true);
          }}
        >
          <Icon name="plus" size={14} />
        </button>
      )}
    </div>
  );

  const switcherButtonEl = (
    <button
      type="button"
      className={`u2-lib-switcher${switcherOpen ? ' is-open' : ''}`}
      data-od-id="u2-lib-switcher"
      aria-expanded={switcherOpen}
      aria-haspopup="menu"
      onClick={() => {
        setSwitcherOpen((v) => !v);
        setSwitcherFilter('');
      }}
    >
      <span className="u2-lib-dot" style={{ background: library.dotColor }} aria-hidden="true" />
      <Icon name={library.icon} size={14} />
      <span className="u2-lib-name u2-title">{title}</span>
      <Icon name="chevD" size={13} />
    </button>
  );

  return (
    <>
      <div className={`u2-head u2-head-db${unified ? ' is-flat' : ''}`} ref={switcherRef}>
        {unified ? (
          <div className="u2-head-switcher-row">
            {switcherButtonEl}
            {toolsEl}
          </div>
        ) : (
          <>
            <div className="u2-head-row">
              <button
                type="button"
                className="u2-back"
                aria-label={`返回上一级：${backLabel}`}
                onClick={goBack}
              >
                <Icon name="chevL" size={15} />
                {backLabel}
              </button>
              {toolsEl}
            </div>
            {switcherButtonEl}
          </>
        )}
        {switcherOpen && (
          <div className="u2-lib-popover" data-od-id="u2-lib-popover" role="menu" aria-label="切换专业库">
            <input
              type="search"
              className="u2-lib-filter"
              placeholder="筛选专业库…"
              autoFocus
              value={switcherFilter}
              onChange={(event) => setSwitcherFilter(event.target.value)}
            />
            <div className="u2-lib-grid">
              {filteredLibraries.map((item) => {
                const count =
                  ref.totalCount(item.key) +
                  (db.overview.find((o) => o.key === item.key)?.entryCount ?? 0) -
                  (ref.builtinCount(item.key) > 0 ? 0 : 0);
                const ownCount = db.overview.find((o) => o.key === item.key)?.entryCount ?? 0;
                const displayCount = ref.builtinCount(item.key) + ownCount;
                void count;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={item.key === library.key}
                    className={`u2-lib-opt${item.key === library.key ? ' is-current' : ''}`}
                    data-od-id={`u2-lib-opt-${item.key.toLowerCase()}`}
                    onClick={() => {
                      setSwitcherOpen(false);
                      setSwitcherFilter('');
                      if (item.key !== library.key) {
                        db.go({
                          key: item.key,
                          group: item.projectPart ? 'global' : null,
                          categoryPath: [],
                          selected: null,
                          workId: null,
                        });
                      }
                    }}
                  >
                    <span className="u2-lib-dot" style={{ background: item.dotColor }} />
                    <span className="u2-lib-opt-name">{item.name}</span>
                    <span className="u2-lib-opt-cnt">{displayCount.toLocaleString('zh-CN')}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="u2-lib-home-btn"
              data-od-id="u2-lib-home"
              onClick={() => {
                setSwitcherOpen(false);
                setSwitcherFilter('');
                db.go({ key: null, group: null, categoryPath: [], selected: null });
              }}
            >
              <Icon name="db" size={13} />
              <span>数据库总览与数据包设置</span>
            </button>
          </div>
        )}
      </div>
      {library.projectPart && (
        <div className="u2-switch" role="tablist" aria-label="内容范围" data-od-id="u2-scope">
          <button
            type="button"
            role="tab"
            data-od-id="u2-scope-library"
            aria-selected={!inProject}
            onClick={() => switchScope('library')}
          >
            <Icon name="db" size={14} />
            数据库
          </button>
          <button
            type="button"
            role="tab"
            data-od-id="u2-scope-works"
            aria-selected={inProject}
            disabled={db.projectId === null}
            title={db.projectId === null ? '打开项目后才有作品集。' : undefined}
            onClick={() => switchScope('works')}
          >
            <Icon name="book" size={14} />
            作品集
          </button>
        </div>
      )}
      <div className="u2-scroll" aria-label={title}>
        {library.key === 'EXPRESSION' && !inProject && (
          <div className="u2-facs-block">
            <div className="u2-label">FACS 系统</div>
            <div className="u2-facs-grid">
              <button
                type="button"
                className="u2-facs-card"
                data-od-id="facs-2d"
                aria-selected={nav.selected === FACS_2D}
                onClick={() => open({ group: 'global', categoryPath: [], selected: FACS_2D })}
              >
                <Icon name="image" size={15} />
                <span>2D 资料</span>
                <span className="sub">
                  {ref.trees.find((item) => item.id === 'EXPRESSION')?.pagedCount ?? ''}
                </span>
              </button>
              <button
                type="button"
                className="u2-facs-card"
                data-od-id="facs-3d"
                aria-selected={nav.selected === FACS_3D}
                onClick={() => open({ group: 'global', categoryPath: [], selected: FACS_3D })}
              >
                <Icon name="cube" size={15} />
                <span>3D 编辑</span>
              </button>
            </div>
          </div>
        )}

        {unified && !inProject && <ReferenceU2Tree libraryKey={library.key} />}

        {!unified && !inProject && (
          <>
            {db.categories.map((item) => (
              <button
                key={item.id}
                type="button"
                className="nav-row"
                data-od-id={`category-${item.id}`}
                onClick={() => open({ categoryPath: [...nav.categoryPath, item.id] })}
              >
                <Icon name="folder" size={16} />
                <span className="grow">{item.name}</span>
                <span className="sub">{item.totalEntryCount}</span>
                <Icon name="chevR" size={14} />
              </button>
            ))}
            {db.entries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="nav-row"
                data-od-id={`entry-${entry.id}`}
                aria-selected={nav.selected === entry.id}
                onClick={() => open({ selected: entry.id })}
              >
                <Icon name="file" size={16} />
                <span className="grow">{entry.name}</span>
              </button>
            ))}
            {db.categories.length === 0 &&
              db.entries.length === 0 &&
              library.key !== 'EXPRESSION' && (
                <div className="muted" style={{ padding: 10, fontSize: 13 }}>
                  此分类下暂无条目
                </div>
              )}
          </>
        )}

        {!inProject && library.fields.length > 0 && (
          <button
            type="button"
            className="nav-row add"
            data-od-id="add-entry"
            onClick={() => db.setNewEntryOpen(true)}
          >
            <Icon name="plus" size={16} />
            <span className="grow">新增条目</span>
          </button>
        )}

        {library.projectPart && inProject && (
          <>
            <div className="u2-label" data-od-id="project-part-label">
              作品集
            </div>
            {library.key === 'SCENE' && (
              <button
                type="button"
                className="nav-row"
                data-od-id="fact-world-map"
                aria-selected={nav.selected === WORLD_MAP_NODE && (nav.workId ?? null) === null}
                disabled={db.projectId === null}
                title={
                  db.projectId === null
                    ? '打开项目后才有作品地图（3D 空间，项目事实）。'
                    : undefined
                }
                onClick={() =>
                  open({
                    group: 'project',
                    categoryPath: [],
                    selected: WORLD_MAP_NODE,
                    workId: null,
                  })
                }
              >
                <Icon name="map" size={16} />
                <span className="grow">作品地图 · 3D 空间</span>
              </button>
            )}
            {db.works.map((item) => (
              <button
                key={item.storyId}
                type="button"
                className="nav-row"
                data-od-id={`work-${item.storyId}`}
                aria-selected={inProject && nav.workId === item.storyId && nav.selected === null}
                onClick={() =>
                  open({ group: 'project', categoryPath: [], selected: null, workId: item.storyId })
                }
                onContextMenu={(event) => workMenu.menuFor(event, item.storyId)}
              >
                <Icon name="book" size={16} />
                <span className="grow">{`《${item.title}》`}</span>
                <span className="sub">{db.workCounts[item.storyId] ?? 0}</span>
              </button>
            ))}
            {db.projectId === null ? (
              <div className="muted" style={{ padding: '6px 10px', fontSize: 12.5 }}>
                打开项目后才有作品集。
              </div>
            ) : (
              <button
                type="button"
                className="nav-row add"
                data-od-id="work-new"
                disabled={db.readOnly}
                title={db.readOnly ? '当前项目以只读方式打开，不能修改。' : undefined}
                onClick={() => setNewWorkOpen(true)}
              >
                <Icon name="plus" size={16} />
                <span className="grow">新建作品</span>
              </button>
            )}
            {library.hasWorkGroups && (
              <button
                type="button"
                className="nav-row"
                data-od-id="group-project"
                aria-selected={inProject && (nav.workId ?? null) === null && nav.selected === null}
                disabled={db.projectId === null}
                title={db.projectId === null ? '打开项目后才有项目事实。' : undefined}
                onClick={() =>
                  open({ group: 'project', categoryPath: [], selected: null, workId: null })
                }
              >
                <Icon name="file" size={16} />
                <span className="grow">项目事实（用到项目里的通用条目）</span>
              </button>
            )}
            {inProject &&
              (nav.workId ?? null) === null &&
              db.facts.map((fact) => (
                <button
                  key={fact.sourceEntryId}
                  type="button"
                  className="nav-row"
                  data-od-id={`fact-${fact.sourceEntryId}`}
                  aria-selected={nav.selected === fact.sourceEntryId}
                  onClick={() => open({ selected: fact.sourceEntryId })}
                >
                  <Icon name="file" size={16} />
                  <span className="grow">{fact.name}</span>
                </button>
              ))}
          </>
        )}
      </div>
      {newWorkOpen && <NewWorkDialog onClose={() => setNewWorkOpen(false)} />}
      {workMenu.dialogs}
    </>
  );
}
