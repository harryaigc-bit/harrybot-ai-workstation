/** A scene card of the outline board: compact (title, place, summary, cast) or opened for in-place editing. */
import { SceneEdit } from './SceneEdit';
import type { SceneEditProps } from './SceneEdit';
import { sceneNumber, stripNumber } from './outline-model';

export type DropMark = 'before' | 'after' | 'no' | null;

export interface SceneCardProps extends SceneEditProps {
  readonly open: boolean;
  readonly readOnly: boolean;
  readonly dropMark: DropMark;
  readonly dragging: boolean;
  readonly onToggle: () => void;
  readonly onMore: (anchor: HTMLElement) => void;
  readonly onContextMenu: (x: number, y: number) => void;
  readonly onDragStart: () => void;
  readonly onDragOver: (clientX: number, clientY: number, element: HTMLElement) => void;
  readonly onDrop: (clientX: number, clientY: number, element: HTMLElement) => void;
  readonly onDragEnd: () => void;
}

export function SceneCard(props: SceneCardProps): React.ReactElement {
  const { item, open, readOnly, dropMark, dragging, onToggle, onMore } = props;
  const { scene } = item;
  const number = sceneNumber(scene.title);
  const place = [scene.location, scene.timeOfDay].filter(Boolean).join(' · ');
  const classes = [
    'ob-card',
    open ? 'open' : '',
    dragging ? 'dragging' : '',
    dropMark ? `ob-drop-${dropMark}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const head = (
    <div
      className="ob-ch"
      onClick={open ? onToggle : undefined}
      role={open ? 'button' : undefined}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? '收起场景' : undefined}
      onKeyDown={(event) => {
        if (open && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onToggle();
        }
      }}
    >
      <span className="tag solid">{number ? `第${number}场` : '场'}</span>
      <span className="ob-t">{stripNumber(scene.title) || '未命名'}</span>
      <button
        type="button"
        className="icon-btn"
        data-ob="more"
        aria-label="更多操作"
        onClick={(event) => {
          event.stopPropagation();
          onMore(event.currentTarget);
        }}
      >
        ⋯
      </button>
    </div>
  );

  if (open) {
    return (
      <article
        className={classes}
        data-oc={scene.id}
        aria-expanded="true"
        onContextMenu={(event) => props.onContextMenu(event.clientX, event.clientY)}
      >
        {head}
        <SceneEdit
          item={item}
          outline={props.outline}
          beatsOpen={props.beatsOpen}
          onToggleBeats={props.onToggleBeats}
          onAddCast={props.onAddCast}
        />
        <div className="ob-actions">
          <button type="button" className="btn btn-ghost sm" data-ob="collapse" onClick={onToggle}>
            收起
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      className={classes}
      data-oc={scene.id}
      data-ob-toggle={scene.id}
      role="button"
      tabIndex={0}
      aria-expanded="false"
      draggable={!readOnly}
      onClick={onToggle}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault();
          onToggle();
        }
      }}
      onContextMenu={(event) => props.onContextMenu(event.clientX, event.clientY)}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', scene.id);
        props.onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        props.onDragOver(event.clientX, event.clientY, event.currentTarget);
      }}
      onDrop={(event) => {
        event.preventDefault();
        props.onDrop(event.clientX, event.clientY, event.currentTarget);
      }}
      onDragEnd={props.onDragEnd}
    >
      {head}
      <div className="ob-meta">
        {place ? place : <span className="muted">未填写地点和时间</span>}
      </div>
      <p className="ob-s">
        {scene.summary ? scene.summary : <span className="muted">尚未填写剧情概要</span>}
      </p>
      <div className="ob-foot">
        <span className="ob-cast">
          {item.cast.length > 0
            ? item.cast.map((entry) => entry.name).join(' / ')
            : '未添加出场角色'}
        </span>
        <span className="grow" />
      </div>
    </article>
  );
}
