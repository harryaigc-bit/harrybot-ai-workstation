/** In-tab navigation (页内导航) of the outline: 幕/集 and scenes as a tree, with expand / collapse all. */
import { Icon } from '../../shell/Icon';
import { stripNumber, unitLabel } from './outline-model';
import type { Outline } from './outline-model';
import type { WorkDto } from '@hairuibo/ipc-contracts';

export interface OutlineNavProps {
  readonly work: WorkDto;
  readonly outline: Outline;
  readonly node: string;
  readonly open: string | null;
  readonly collapsed: ReadonlySet<string>;
  readonly readOnly: boolean;
  readonly onAddUnit: () => void;
  readonly onSelect: (id: string) => void;
  readonly onToggleUnit: (actId: string) => void;
  readonly onExpandAll: () => void;
  readonly onCollapseAll: () => void;
  readonly onContext: (id: string, x: number, y: number) => void;
}

export function OutlineNav(props: OutlineNavProps): React.ReactElement {
  const { work, outline, node, open, collapsed, readOnly } = props;
  return (
    <aside className="pnav" data-od-id="page-nav" aria-label="页内导航">
      <div className="u2-head">
        <div className="u2-title">
          大纲
          <span className="row-flex" style={{ gap: 2 }}>
            <button
              type="button"
              className="icon-btn"
              title="展开全部"
              aria-label="展开全部"
              onClick={props.onExpandAll}
            >
              <Icon name="expand" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="折叠全部"
              aria-label="折叠全部"
              onClick={props.onCollapseAll}
            >
              <Icon name="minus" size={16} />
            </button>
          </span>
        </div>
      </div>
      <div className="u2-scroll" id="tree">
        <button
          type="button"
          className="nav-row add"
          data-od-id="add-act"
          disabled={readOnly}
          onClick={props.onAddUnit}
        >
          <Icon name="plus" size={16} />
          <span className="grow">添加{unitLabel(work.category)}</span>
        </button>
        <button
          type="button"
          className="nav-row"
          data-node="root"
          aria-selected={node === 'root' && open === null}
          onClick={() => props.onSelect('root')}
        >
          <Icon name="book" size={16} />
          <span className="grow">故事大纲</span>
        </button>
        {outline.units.map((unit) => {
          const isOpen = !collapsed.has(unit.act.id);
          return (
            <div key={unit.act.id}>
              <div
                className="nav-row"
                role="button"
                tabIndex={0}
                data-node={unit.act.id}
                aria-selected={node === unit.act.id && open === null}
                onClick={() => props.onSelect(unit.act.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    props.onSelect(unit.act.id);
                  }
                }}
                onContextMenu={(event) =>
                  props.onContext(unit.act.id, event.clientX, event.clientY)
                }
              >
                <span
                  className="tg"
                  data-tg={unit.act.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onToggleUnit(unit.act.id);
                  }}
                >
                  {unit.scenes.length > 0 && (
                    <span className={`chev${isOpen ? ' open' : ''}`}>
                      <Icon name="chevR" size={14} />
                    </span>
                  )}
                </span>
                <span className="grow">{unit.act.title ?? '未命名'}</span>
              </div>
              {isOpen &&
                unit.scenes.map((item) => (
                  <div
                    key={item.scene.id}
                    className="nav-row"
                    role="button"
                    tabIndex={0}
                    data-node={item.scene.id}
                    aria-selected={open === item.scene.id}
                    style={{ paddingLeft: 30 }}
                    onClick={() => props.onSelect(item.scene.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        props.onSelect(item.scene.id);
                      }
                    }}
                    onContextMenu={(event) =>
                      props.onContext(item.scene.id, event.clientX, event.clientY)
                    }
                  >
                    <span className="grow">{stripNumber(item.scene.title) || '未命名'}</span>
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
