/** 故事事件: the axis (1 to 7 events) and the editable event rows with their scene links. */
import type { WritingEventDto } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import { LinkChips } from './LinkChips';
import { RowText } from './RowText';
import { AXIS_MAX_EVENTS, axisPosition } from './timeline-model';
import type { EventsApi } from './use-events';

function sceneLinks(event: WritingEventDto): { id: string; name: string }[] {
  return event.links
    .filter((link) => link.sceneId !== null)
    .map((link) => ({ id: link.id, name: link.sceneTitle ?? '（场景已删除）' }));
}

function Axis({
  events,
}: {
  readonly events: readonly WritingEventDto[];
}): React.ReactElement | null {
  const count = events.length;
  if (count === 0 || count > AXIS_MAX_EVENTS) return null;
  return (
    <div className="axis-sc" data-od-id="timeline-axis">
      <div
        className="axis"
        style={{ minWidth: count > 1 ? Math.round(((count - 1) * 120) / 0.84) : 0 }}
      >
        {events.map((event, index) => (
          <button
            type="button"
            className="ev"
            key={event.id}
            style={{ left: `${axisPosition(index, count)}%` }}
            aria-label={`编辑事件 ${event.title}`}
            onClick={() => {
              const row = document.getElementById(`timeline-event-${event.id}`);
              row?.scrollIntoView({ block: 'nearest' });
              row?.querySelector<HTMLInputElement>('input[data-bind$="-title"]')?.focus();
            }}
          >
            <span className="day">{event.timeLabel ?? ''}</span>
            <i />
            <b>{event.title}</b>
            <small>{sceneLinks(event)[0]?.name ?? ''}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function EventsPane({
  api,
  readOnly,
  onAdd,
  onRemove,
  onAddScene,
  onRemoveScene,
}: {
  readonly api: EventsApi;
  readonly readOnly: boolean;
  readonly onAdd: () => void;
  readonly onRemove: (event: WritingEventDto) => void;
  readonly onAddScene: (event: WritingEventDto) => void;
  readonly onRemoveScene: (linkId: string) => void;
}): React.ReactElement {
  return (
    <div className="col">
      <h1 className="h-page">故事事件</h1>
      <div className="sect-head">
        <span className="muted">{api.events.length} 个事件</span>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="timeline-add-event"
          disabled={readOnly}
          onClick={onAdd}
        >
          <Icon name="plus" size={15} />
          添加事件
        </button>
      </div>
      <div id="axis">
        <Axis events={api.events} />
      </div>
      {api.events.length > 0 ? (
        <div className="group">
          {api.events.map((event) => (
            <div
              className="rowed evr"
              key={event.id}
              id={`timeline-event-${event.id}`}
              data-event={event.id}
            >
              <RowText
                name={`ev-${event.id}-time`}
                label="故事内时间"
                placeholder="故事内时间"
                value={event.timeLabel ?? ''}
                maxLength={100}
                readOnly={readOnly}
                save={(text) => api.update(event.id, { timeLabel: text === '' ? null : text })}
              />
              <RowText
                name={`ev-${event.id}-title`}
                label="事件名称"
                placeholder="事件名称"
                value={event.title}
                maxLength={200}
                required
                readOnly={readOnly}
                save={(text) => api.update(event.id, { title: text })}
              />
              <LinkChips
                entries={sceneLinks(event)}
                readOnly={readOnly}
                addLabel="场"
                emptyLabel="关联场"
                onAdd={() => onAddScene(event)}
                onRemove={onRemoveScene}
              />
              <button
                type="button"
                className="icon-btn danger"
                aria-label="删除事件"
                disabled={readOnly}
                onClick={() => onRemove(event)}
              >
                <Icon name="trash" size={16} />
              </button>
              <label className="field timeline-event-field">
                <span>事件内容</span>
                <RowText
                  name={`ev-${event.id}-description`}
                  label="事件内容"
                  placeholder="事件内容"
                  value={event.description ?? ''}
                  maxLength={20000}
                  textarea
                  readOnly={readOnly}
                  save={(text) => api.update(event.id, { description: text || null })}
                />
              </label>
              <label className="field timeline-event-field">
                <span>后果与影响</span>
                <RowText
                  name={`ev-${event.id}-consequences`}
                  label="后果与影响"
                  placeholder="后果与影响"
                  value={event.consequences ?? ''}
                  maxLength={20000}
                  textarea
                  readOnly={readOnly}
                  save={(text) => api.update(event.id, { consequences: text || null })}
                />
              </label>
            </div>
          ))}
        </div>
      ) : (
        <div className="pending">
          <Icon name="clock" size={28} />
          <b>还没有故事事件</b>
        </div>
      )}
    </div>
  );
}
