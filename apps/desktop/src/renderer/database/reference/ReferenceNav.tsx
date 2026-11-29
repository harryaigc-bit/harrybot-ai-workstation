/**
 * The reference library inside the 数据库 module: the category tree U2 shows inside an open library (the package's
 * categories and the user's own are ONE tree, unfolded in place) and the counts of the library cards.
 * DatabaseModuleProvider wraps the 数据库 provider with the reference provider, so both columns share the state.
 */
import { Icon } from '../../shell/Icon';
import type { ModuleProviderProps } from '../../shell/shell-types';
import { DatabaseProvider, useDatabase } from '../DatabaseProvider';
import type { ReferenceCategoryNode } from '@hairuibo/ipc-contracts';
import { ReferenceLibraryProvider, pathKey, useReferenceLibrary } from './ReferenceLibraryProvider';
import { iconOf } from './ReferenceViews';
import './reference-library.css';

export function DatabaseModuleProvider(props: ModuleProviderProps): React.ReactElement {
  return (
    <DatabaseProvider {...props}>
      <ReferenceLibraryProvider active={props.active}>{props.children}</ReferenceLibraryProvider>
    </DatabaseProvider>
  );
}

/** How many entries a library has: the user's own plus the package's. */
export function useLibraryCount(library: string, own: number): number {
  return own + useReferenceLibrary().builtinCount(library);
}

/**
 * U2 inside a library: ONE category tree that stays in place. The top-level categories are always visible; a category
 * opens its entries in U3 and unfolds its sub-categories right under it (a chevron folds / unfolds without opening).
 */
export function ReferenceU2Tree({
  libraryKey,
}: {
  readonly libraryKey: string;
}): React.ReactElement | null {
  const ref = useReferenceLibrary();
  const db = useDatabase();
  const { tree, nav } = ref;
  if (ref.status?.state !== 'ready' || tree === null || tree.id !== libraryKey) return null;
  // a work-group library shows its general content here; a click on the tree always comes back from the project part
  const general = db.nav.group !== 'project';
  const pick = (path: readonly string[]): void => {
    if (!general) {
      db.go({ ...db.nav, group: 'global', categoryPath: [], selected: null, workId: null });
      ref.setCategory(path);
    } else if (db.nav.selected !== null) {
      db.go({ ...db.nav, selected: null });
      ref.setCategory(path);
    } else ref.selectNode(path);
  };
  const total = tree.builtinCount + tree.localCount;

  const row = (node: ReferenceCategoryNode, parent: readonly string[]): React.ReactElement => {
    const path = [...parent, node.name];
    const key = pathKey(path);
    const open = ref.expanded.has(key);
    const selected = general && key === pathKey(nav.category) && db.nav.selected === null;
    const branch = node.children.length > 0;
    return (
      <div key={key} className="tree-node" data-depth={path.length - 1}>
        <button
          type="button"
          className="nav-row tree-row"
          style={{ paddingLeft: 10 + (path.length - 1) * 14 }}
          data-od-id={`reftree-${node.name}`}
          aria-selected={selected}
          aria-expanded={branch ? open : undefined}
          onClick={() => pick(path)}
        >
          <span
            className={`tree-chev${branch ? '' : ' none'}`}
            aria-hidden="true"
            onClick={(event) => {
              if (!branch) return;
              event.stopPropagation();
              ref.toggleNode(path);
            }}
          >
            {branch && <Icon name={open ? 'chevD' : 'chevR'} size={13} />}
          </span>
          <span className="grow">{node.name}</span>
          <span className="sub">
            {(node.builtinCount + node.localCount).toLocaleString('zh-CN')}
          </span>
        </button>
        {branch && open && (
          <div className="tree-children" role="group">
            {node.children.map((child) => row(child, path))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="u2-label" data-od-id="reference-u2-label">
        {libraryKey === 'EXPRESSION' ? '通用表情分类' : '分类'}
      </div>
      <button
        type="button"
        className="nav-row tree-row"
        style={{ paddingLeft: 10 }}
        data-od-id="reftree-all"
        aria-selected={general && nav.category.length === 0 && db.nav.selected === null}
        onClick={() => pick([])}
      >
        <span className="tree-chev none" aria-hidden="true" />
        <Icon name={iconOf(tree.id)} size={16} />
        <span className="grow">全部</span>
        <span className="sub">{total.toLocaleString('zh-CN')}</span>
      </button>
      {tree.categories.map((node) => row(node, []))}
    </>
  );
}
