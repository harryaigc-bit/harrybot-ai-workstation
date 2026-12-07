/**
 * U3 of the 数据库: breadcrumbs with the whole-database import / export, then the page of the current
 * level — the ten library cards, a library's 通用库 / 作品集 choice, a directory of categories and
 * entries, or an entry. Whole-database import and export have no service yet, so they stay visible
 * and disabled with the reason.
 */
import { useEffect, useState } from 'react';
import type { LibraryEntryDetailDto } from '@hairuibo/ipc-contracts';
import { CopyToWorkDialog } from './CopyToWorkDialog';
import { Icon } from '../shell/Icon';
import { DedicatedEntryView } from './DedicatedEntry';
import { useDatabase } from './DatabaseProvider';
import { FacsEditorPage } from './FacsEditorPage';
import { FacsReferencePage } from './FacsReferencePage';
import { WorldMapDbPage } from '../worldmap/WorldMapDbPage';
import { FACS_2D, FACS_3D, WORLD_MAP_NODE, isPseudoEntry } from './facs-reference';
import { GenericEntryEditor, GenericEntryView, genericLibraryOf, isEditable } from './GenericEntry';
import { LIBRARIES, LIBRARY_BY_KEY } from './library-meta';
import { WorkEntryPage, WorkLibraryPage } from './WorkLibraryView';
import { NewEntryDialog } from './NewEntryDialog';
import { ProjectFactPage } from './ProjectFactPage';
import { useLibraryCount } from './reference/ReferenceNav';
import { useReferenceLibrary } from './reference/ReferenceLibraryProvider';
import { ReferenceHomeBar, UnifiedLibraryView } from './reference/ReferenceViews';
import { ReferenceGlobalSearch } from './reference/ReferenceGlobalSearch';
import './database.css';

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  OFFICIAL: '系统',
  USER_CREATED: '用户',
};

const NO_TRANSFER = '整库导入 / 导出的服务尚未开放，暂不可用。';

function SourceTag({ detail }: { readonly detail: LibraryEntryDetailDto }): React.ReactElement {
  return <span className="tag">{SOURCE_LABELS[detail.sourceIdentity] ?? '用户'}</span>;
}

/** The entries of a library: the user's own plus the delivered package's. */
function LibraryCount({
  library,
  own,
}: {
  readonly library: string;
  readonly own: number;
}): React.ReactElement {
  return <>{useLibraryCount(library, own).toLocaleString('zh-CN')}</>;
}

function Home(): React.ReactElement {
  const db = useDatabase();
  return (
    <>
      <ReferenceHomeBar />
      {db.phase === 'failed' && (
        <div className="pstate bad" role="alert">
          <b>无法读取数据库</b>
          {db.message}
        </div>
      )}
      <div className="dcards">
        {LIBRARIES.map((library) => (
          <button
            key={library.key}
            type="button"
            className="dcard"
            data-od-id={`libcard-${library.key.toLowerCase()}`}
            onClick={() =>
              db.go({
                key: library.key,
                group: library.projectPart ? 'global' : null,
                categoryPath: [],
                selected: null,
              })
            }
          >
            <span className="ico">
              <Icon name={library.icon} size={20} />
            </span>
            <h3>{library.name}</h3>
            <p>{library.description}</p>
            <div className="meta">
              <span className="tag">
                <LibraryCount
                  library={library.key}
                  own={db.overview.find((item) => item.key === library.key)?.entryCount ?? 0}
                />{' '}
                项
              </span>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function Directory(): React.ReactElement {
  const db = useDatabase();
  const ref = useReferenceLibrary();
  const { nav } = db;
  const library = nav.key === null ? undefined : LIBRARY_BY_KEY.get(nav.key);
  if (!library) return <></>;
  const current = db.trail[db.trail.length - 1];
  const inWorkScope = nav.group === 'project';
  // a library's own (通用) part shows the package's entries and the user's own in one list, in one category tree
  const unified = !inWorkScope && ref.status?.state === 'ready' && ref.tree?.id === library.key;
  const category = unified ? ref.nav.category : [];
  const title =
    category[category.length - 1] ??
    current?.name ??
    (inWorkScope ? '作品集' : library.name);
  const local = <LocalDirectory />;
  const dirHeader = (
    <>
      <div className="db-u3-dir-head">
        <div className="db-u3-dir-title-row">
          <span
            className="u2-lib-dot"
            style={{ background: library.dotColor }}
            aria-hidden="true"
          />
          <h1 className="db-u3-dir-title">{title}</h1>
          {category.length > 0 && (
            <span className="muted db-u3-dir-path">{category.join(' › ')}</span>
          )}
        </div>
      </div>
      {db.phase === 'failed' && (
        <div className="pstate bad" role="alert">
          <b>无法读取</b>
          {db.message}
        </div>
      )}
    </>
  );
  if (inWorkScope || !unified) {
    return (
      <>
        {dirHeader}
        <div className="db-u3-dir-body">{local}</div>
      </>
    );
  }
  return (
    <UnifiedLibraryView
      libraryKey={library.key}
      header={dirHeader}
      local={local}
      canCreate={library.fields.length > 0}
      onOpenLocal={(entryId) => db.go({ ...nav, selected: entryId })}
    />
  );
}

/** The library's own directory: the user's categories and entries (and work folders). */
function LocalDirectory(): React.ReactElement {
  const db = useDatabase();
  const { nav } = db;
  const inWorkScope = nav.group === 'project';
  return (
    <>
      {inWorkScope ? (
        <>
          {db.works.length > 0 ? (
            <div className="dcards" aria-label="作品">
              {db.works.map((work) => (
                <button
                  key={work.storyId}
                  type="button"
                  className="dcard"
                  onClick={() => db.go({ ...nav, selected: null, workId: work.storyId })}
                >
                  <span className="ico"><Icon name="book" size={18} /></span>
                  <h3>{work.title}</h3>
                  <span className="meta">{db.workCounts[work.storyId] ?? 0} 项</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="pending"><b>暂无作品</b></div>
          )}
          {db.facts.length > 0 && (
            <section className="dsec" data-od-id="work-shared-materials">
              <h3>项目共享资料</h3>
              <div className="dcards">
                {db.facts.map((fact) => (
                  <button
                    key={fact.sourceEntryId}
                    type="button"
                    className="dcard"
                    data-od-id={`fact-${fact.sourceEntryId}`}
                    onClick={() => db.go({ ...nav, selected: fact.sourceEntryId, workId: null })}
                  >
                    <span className="ico"><Icon name="file" size={18} /></span>
                    <h3>{fact.name}</h3>
                    {fact.description && <p>{fact.description}</p>}
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      ) : db.categories.length + db.entries.length > 0 ? (
        <div className="dcards">
          {db.categories.map((category) => (
            <button
              key={category.id}
              type="button"
              className="dcard"
              onClick={() =>
                db.go({
                  ...nav,
                  categoryPath: [...nav.categoryPath, category.id],
                  selected: null,
                })
              }
            >
              <span className="ico">
                <Icon name="folder" size={18} />
              </span>
              <h3>{category.name}</h3>
              <div className="meta">
                <span className="tag">{category.totalEntryCount} 项</span>
                {category.origin === 'SYSTEM' && <span className="tag">系统</span>}
              </div>
            </button>
          ))}
          {db.entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="dcard"
              onClick={() => db.go({ ...nav, selected: entry.id })}
            >
              <span className="ico">
                <Icon name="file" size={18} />
              </span>
              <h3>{entry.name}</h3>
              <p>{entry.description ?? ''}</p>
              <div className="meta">
                <span className="tag">{SOURCE_LABELS[entry.sourceIdentity] ?? '用户'}</span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="pending">
          <Icon name="folder" size={28} />
          <b>暂无条目</b>
          <span>这里还没有内容。</span>
        </div>
      )}
      {db.entriesTotal > db.entries.length &&
        db.categories.length === 0 &&
        nav.categoryPath.length > 0 && (
          <p className="muted" style={{ marginTop: 12 }}>
            仅显示前 {db.entries.length} 项，共 {db.entriesTotal} 项。
          </p>
        )}
    </>
  );
}

function EntryPage(): React.ReactElement {
  const db = useDatabase();
  const [confirming, setConfirming] = useState(false);
  const { detail } = db;
  if (detail === null) {
    return db.phase === 'failed' ? (
      <div className="pstate bad" role="alert">
        <b>无法读取条目</b>
        {db.message}
      </div>
    ) : (
      <p className="lead">正在读取条目……</p>
    );
  }
  const library = genericLibraryOf(detail);
  const meta = LIBRARY_BY_KEY.get(detail.libraryKey);
  const canUse = meta?.hasWorkGroups === true && meta.projectPart;
  const noProject = db.projectId === null;
  const useReason = noProject
    ? '请先打开项目。'
    : db.readOnly
      ? '当前项目以只读方式打开，不能修改。'
      : db.works.length === 0
        ? '请先创建作品。'
        : undefined;

  return (
    <div data-od-id="library-entry">
      <div className="row-flex" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div className="grow">
          <h1 className="h-page" style={{ margin: 0 }}>
            {detail.name}
          </h1>
          <div className="row-flex" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <SourceTag detail={detail} />
            {detail.categoryPath.length > 0 && (
              <span className="tag">{detail.categoryPath.join(' › ')}</span>
            )}
          </div>
        </div>
        {canUse && (
          <button
            type="button"
            className="btn btn-secondary"
            data-act="use"
            disabled={useReason !== undefined}
            title={useReason}
            onClick={() => setConfirming(true)}
          >
            <Icon name="copy" size={15} />
            复制到作品…
          </button>
        )}
      </div>
      <div style={{ marginTop: 24 }}>
        {library === null ? (
          <DedicatedEntryView detail={detail} />
        ) : isEditable(detail) ? (
          <GenericEntryEditor key={detail.id} detail={detail} library={library} />
        ) : (
          <GenericEntryView detail={detail} library={library} />
        )}
      </div>
      {confirming && (
        <CopyToWorkDialog
          libraryKey={detail.libraryKey}
          entryId={detail.id}
          name={detail.name}
          description={detail.description}
          categoryPath={detail.categoryPath}
          fields={detail.fields}
          tags={detail.tags.map((item) => item.tag)}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}

export function DatabaseU3(): React.ReactElement {
  const db = useDatabase();
  const ref = useReferenceLibrary();
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const { nav } = db;

  useEffect(() => {
    if (!db.active) return;
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setGlobalSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [db.active]);
  const library = nav.key === null ? undefined : LIBRARY_BY_KEY.get(nav.key);
  const category =
    library !== undefined &&
    nav.group !== 'project' &&
    ref.status?.state === 'ready' &&
    ref.tree?.id === library.key
      ? ref.nav.category
      : [];
  const fact =
    nav.group === 'project'
      ? db.facts.find((item) => item.sourceEntryId === nav.selected)
      : undefined;
  const selectedName =
    nav.selected === WORLD_MAP_NODE
      ? '作品地图'
      : nav.selected === FACS_2D
        ? '2D 资料'
        : nav.selected === FACS_3D
          ? '3D 编辑'
          : nav.group === 'project' && (nav.workId ?? null) !== null && nav.selected !== null
            ? '条目'
            : (fact?.name ?? (nav.group !== 'project' ? db.detail?.name : undefined));

  const crumbs: { label: string; onClick: () => void; current: boolean }[] = [];
  crumbs.push({
    label: '数据库',
    onClick: () => db.go({ key: null, group: null, categoryPath: [], selected: null }),
    current: library === undefined,
  });
  if (library) {
    crumbs.push({
      label: library.name,
      onClick: () => {
        ref.setCategory([]);
        db.go({
          key: library.key,
          group: library.projectPart ? 'global' : null,
          categoryPath: [],
          selected: null,
        });
      },
      current:
        nav.group !== 'project' &&
        nav.categoryPath.length === 0 &&
        category.length === 0 &&
        nav.selected === null,
    });
    if (nav.group === 'project') {
      crumbs.push({
        label: '作品集',
        onClick: () =>
          db.go({
            key: library.key,
            group: 'project',
            categoryPath: [],
            selected: null,
            workId: null,
          }),
        current: db.work === null && nav.selected === null,
      });
      const work = db.work;
      if (work !== null) {
        crumbs.push({
          label: `《${work.title}》`,
          onClick: () =>
            db.go({ ...nav, categoryPath: [], selected: null, workId: work.storyId }),
          current: nav.selected === null,
        });
      }
    }
    // the FACS pages (2D 资料 / 3D 编辑 / collections) are not pages of a category
    (isPseudoEntry(nav.selected) ? [] : category).forEach((name, index) => {
      crumbs.push({
        label: name,
        onClick: () => {
          ref.setCategory(category.slice(0, index + 1));
          db.go({ ...nav, categoryPath: [], selected: null });
        },
        current: index === category.length - 1 && nav.selected === null,
      });
    });
    db.trail.forEach((category, index) => {
      crumbs.push({
        label: category.name,
        onClick: () =>
          db.go({
            key: library.key,
            group: nav.group,
            categoryPath: nav.categoryPath.slice(0, index + 1),
            selected: null,
          }),
        current: index === db.trail.length - 1 && nav.selected === null,
      });
    });
    if (selectedName !== undefined)
      crumbs.push({ label: selectedName, onClick: () => undefined, current: true });
  }

  const embedMap =
    nav.selected === WORLD_MAP_NODE && library?.key === 'SCENE' && nav.group === 'project';
  const isUnifiedDirectory =
    library !== undefined &&
    nav.group !== 'project' &&
    nav.selected === null &&
    ref.status?.state === 'ready' &&
    ref.tree?.id === library.key;
  let page: React.ReactElement;
  if (library === undefined) page = <Home />;
  else if (nav.selected === WORLD_MAP_NODE && library.key === 'SCENE' && nav.group === 'project')
    page = (
      <WorldMapDbPage
        key={JSON.stringify([db.projectId, nav.workId])}
        projectId={db.projectId}
        initialWorkId={nav.workId ?? null}
        active={db.active}
      />
    );
  else if (nav.selected === FACS_2D) page = <FacsReferencePage />;
  else if (nav.group === 'project' && (nav.workId ?? null) !== null && nav.selected !== null)
    page = <WorkEntryPage key={JSON.stringify([db.projectId, nav.selected])} />;
  else if (nav.group === 'project' && (nav.workId ?? null) !== null) page = <WorkLibraryPage />;
  else if (nav.group === 'project' && nav.selected !== null) {
    page = fact ? (
      <ProjectFactPage key={fact.sourceEntryId} fact={fact} />
    ) : db.factsRead || db.projectId === null ? (
      <p role="status">未找到这条项目共享资料</p>
    ) : db.phase === 'failed' ? (
      <p role="alert">{db.message ?? '无法读取项目共享资料'}</p>
    ) : (
      <p role="status">正在读取项目共享资料…</p>
    );
  } else if (nav.selected !== null) page = <EntryPage />;
  else page = <Directory />;

  // 3D 编辑 is the integrated FACS editor: it fills the whole U3 (its own top bar replaces the breadcrumb row).
  if (library !== undefined && nav.selected === FACS_3D)
    return (
      <>
        <div className="u3-body facs-fill" id="dbody" data-od-id="facs-3d-page">
          <FacsEditorPage />
        </div>
        <NewEntryDialog />
      </>
    );

  return (
    <>
      <div className="u3-top">
        <div className="crumbs" data-od-id="breadcrumb">
          {crumbs.map((crumb, index) => (
            <span key={`${crumb.label}-${index}`} className="row-flex" style={{ gap: 4 }}>
              {index > 0 && <Icon name="chevR" size={12} />}
              {crumb.current ? (
                <b>{crumb.label}</b>
              ) : (
                <button type="button" onClick={crumb.onClick}>
                  {crumb.label}
                </button>
              )}
            </span>
          ))}
        </div>
        <div className="row-flex" style={{ gap: 6 }}>
          {ref.status?.state === 'ready' && (
            <button
              type="button"
              className="btn btn-secondary sm db-cmdk-trigger"
              data-od-id="db-global-search-trigger"
              onClick={() => setGlobalSearchOpen(true)}
            >
              <Icon name="search" size={14} />
              搜索全库
              <kbd>Ctrl K</kbd>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            data-act="imp"
            disabled
            title={NO_TRANSFER}
          >
            <Icon name="upload" size={15} />
            导入数据库
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-act="exp"
            disabled
            title={NO_TRANSFER}
          >
            <Icon name="download" size={15} />
            导出数据库
          </button>
        </div>
      </div>
      <div
        className={`u3-body${
          embedMap
            ? ' wm-embed'
            : isUnifiedDirectory
              ? ' db-u3-split-body'
              : db.nav.key === null
                ? ' db-u3-home-body'
                : ''
        }`}
        id="dbody"
      >
        {embedMap || isUnifiedDirectory ? (
          page
        ) : (
          <div className="col" style={{ maxWidth: 1080 }}>
            {page}
          </div>
        )}
      </div>
      <NewEntryDialog />
      <ReferenceGlobalSearch open={globalSearchOpen} onClose={() => setGlobalSearchOpen(false)} />
    </>
  );
}
