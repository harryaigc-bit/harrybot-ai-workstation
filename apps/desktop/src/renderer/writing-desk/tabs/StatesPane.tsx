/** 角色状态变化: one lane per character with its state nodes in order. */
import type { ArcPointDto } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import { DIMENSION_LABELS } from './timeline-model';
import type { Lane } from './timeline-model';

export function StatesPane({
  lanes,
  readOnly,
  onAddLane,
  onAddState,
  onEditState,
  onStateMenu,
}: {
  readonly lanes: readonly Lane[];
  readonly readOnly: boolean;
  readonly onAddLane: () => void;
  readonly onAddState: (lane: Lane) => void;
  readonly onEditState: (arc: ArcPointDto) => void;
  readonly onStateMenu: (arc: ArcPointDto, x: number, y: number) => void;
}): React.ReactElement {
  return (
    <div className="col">
      <h1 className="h-page">角色状态变化</h1>
      <div className="sect-head">
        <span className="muted">{lanes.length} 个角色</span>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="timeline-add-lane"
          disabled={readOnly}
          onClick={onAddLane}
        >
          <Icon name="plus" size={15} />
          添加角色轨道
        </button>
      </div>
      {lanes.length > 0 ? (
        lanes.map((lane) => (
          <div className="lane" key={lane.characterId} data-lane={lane.characterId}>
            <b>{lane.characterName}</b>
            <div className="trk2">
              {lane.points.map((arc, index) => (
                <button
                  type="button"
                  className={`sbar s${(index % 3) + 1}`}
                  key={arc.id}
                  data-seg={arc.id}
                  title={`${DIMENSION_LABELS[arc.dimension]}${arc.eventTitle ? ` · ${arc.eventTitle}` : ''}`}
                  onClick={() => onEditState(arc)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onStateMenu(arc, event.clientX, event.clientY);
                  }}
                >
                  {arc.label}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                style={{ color: 'var(--muted)' }}
                data-act="addstate"
                disabled={readOnly}
                onClick={() => onAddState(lane)}
              >
                <Icon name="plus" size={14} />
                状态
              </button>
            </div>
          </div>
        ))
      ) : (
        <div className="pending">
          <Icon name="users" size={28} />
          <b>还没有角色轨道</b>
          <span>点击“添加角色轨道”，再为角色添加状态节点。</span>
        </div>
      )}
    </div>
  );
}
