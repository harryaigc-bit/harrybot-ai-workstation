/**
 * 时间线 tab: in-tab navigation (故事事件 / 角色状态变化) and the two panes. Events and character
 * state nodes are Writing Desk records of the Work; scenes and characters are linked, never copied.
 * Which pane is open is a device-local preference of the Work.
 */
import { useState } from 'react';
import type { ArcPointDto, WorkDto, WritingEventDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { loadOutline } from '../outline/outline-loader';
import { useWritingDesk } from '../WritingDeskProvider';
import { EventsPane } from './EventsPane';
import { StatesPane } from './StatesPane';
import { NavRow, TabNav } from './TabNav';
import { EventDialog, LaneDialog, ScenePickerDialog, StateDialog } from './timeline-dialogs';
import type { SceneChoice } from './timeline-dialogs';
import { lanesOf } from './timeline-model';
import type { Lane } from './timeline-model';
import { loadLibraryCharacters } from './library-characters';
import type { LibraryCharacter } from './library-characters';
import { useArcs } from './use-arcs';
import { useEvents } from './use-events';

type TimelineView = 'events' | 'states';

type TimelineDialog =
  | { readonly kind: 'addEvent' }
  | { readonly kind: 'removeEvent'; readonly event: WritingEventDto }
  | {
      readonly kind: 'eventScene';
      readonly event: WritingEventDto;
      readonly scenes: readonly SceneChoice[];
    }
  | { readonly kind: 'addLane'; readonly candidates: readonly LibraryCharacter[] }
  | { readonly kind: 'addState'; readonly lane: Lane }
  | { readonly kind: 'editState'; readonly arc: ArcPointDto }
  | { readonly kind: 'removeState'; readonly arc: ArcPointDto };

export function TimelineTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, workspace, patchWorkspace } = useWritingDesk();
  const { toast, showMenu } = useFeedback();
  const events = useEvents(work.storyId);
  const arcs = useArcs(work.storyId);
  const [view, setView] = useState<TimelineView>(workspace.subView?.timeline ?? 'events');
  const [dialog, setDialog] = useState<TimelineDialog | null>(null);
  const lanes = lanesOf(arcs.arcs);

  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));
  const pick = (next: TimelineView): void => {
    setView(next);
    patchWorkspace({ subView: { timeline: next } });
  };
  const close = (): void => setDialog(null);

  const openScenePicker = (event: WritingEventDto): void => {
    loadOutline(projectId, work.storyId)
      .then((outline) => {
        const scenes = outline.units.flatMap((unit) =>
          unit.scenes.map((item) => ({
            id: item.scene.id,
            label: item.scene.title ?? '（未命名场景）',
          })),
        );
        setDialog({ kind: 'eventScene', event, scenes });
      })
      .catch(fail);
  };

  const openLaneDialog = (): void => {
    loadLibraryCharacters(projectId, work.category)
      .then((library) => {
        const present = new Set(lanes.map((lane) => lane.characterId));
        setDialog({
          kind: 'addLane',
          candidates: library.filter((character) => !present.has(character.id)),
        });
      })
      .catch(fail);
  };

  const failed = events.error ?? arcs.error;
  const loaded = events.loaded && arcs.loaded;
  return (
    <>
      <TabNav title="时间线">
        <NavRow
          icon="clock"
          label="故事事件"
          count={events.events.length}
          selected={view === 'events'}
          pick="events"
          onClick={() => pick('events')}
        />
        <NavRow
          icon="users"
          label="角色状态变化"
          count={lanes.length}
          selected={view === 'states'}
          pick="states"
          onClick={() => pick('states')}
        />
      </TabNav>
      <div className="u3-body" id="body" data-od-id="timeline-tab">
        {failed && (
          <div className="col">
            <div className="pstate bad" role="alert">
              <b>无法读取时间线</b>
              {failed}
            </div>
          </div>
        )}
        {!failed && !loaded && (
          <div className="col">
            <p className="lead">正在读取时间线…</p>
          </div>
        )}
        {!failed && loaded && view === 'events' && (
          <EventsPane
            api={events}
            readOnly={readOnly}
            onAdd={() => setDialog({ kind: 'addEvent' })}
            onRemove={(event) => setDialog({ kind: 'removeEvent', event })}
            onAddScene={openScenePicker}
            onRemoveScene={(linkId) => {
              events.removeLink(linkId).catch(fail);
            }}
          />
        )}
        {!failed && loaded && view === 'states' && (
          <StatesPane
            lanes={lanes}
            readOnly={readOnly}
            onAddLane={openLaneDialog}
            onAddState={(lane) => setDialog({ kind: 'addState', lane })}
            onEditState={(arc) =>
              readOnly ? toast('只读项目不能执行此操作。') : setDialog({ kind: 'editState', arc })
            }
            onStateMenu={(arc, x, y) =>
              showMenu(x, y, [
                {
                  label: '编辑状态节点',
                  disabled: readOnly,
                  run: () => setDialog({ kind: 'editState', arc }),
                },
                { separator: true },
                {
                  label: '删除状态节点',
                  danger: true,
                  disabled: readOnly,
                  run: () => setDialog({ kind: 'removeState', arc }),
                },
              ])
            }
          />
        )}
      </div>
      {dialog?.kind === 'addEvent' && (
        <EventDialog
          onSubmit={({ title, ...fields }) => events.create(title, fields)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'removeEvent' && (
        <ConfirmDialog
          title="删除故事事件"
          body={`将删除事件“${dialog.event.title}”及其与场的关联，此操作不能撤销；引用它的状态节点会变为不关联事件。`}
          okLabel="删除"
          danger
          onConfirm={async () => {
            await events.remove(dialog.event.id);
            await arcs.reload();
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'eventScene' && (
        <ScenePickerDialog
          event={dialog.event}
          scenes={dialog.scenes}
          onPick={(sceneId) => events.addScene(dialog.event.id, sceneId)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'addLane' && (
        <LaneDialog
          candidates={dialog.candidates}
          events={events.events}
          onSubmit={(characterId, fields) => arcs.create(characterId, fields)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'addState' && (
        <StateDialog
          title="添加状态节点"
          lead={`「${dialog.lane.characterName}」的状态`}
          events={events.events}
          okLabel="添加"
          onSubmit={(fields) => arcs.create(dialog.lane.characterId, fields)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'editState' && (
        <StateDialog
          title="编辑状态节点"
          lead={`「${dialog.arc.characterName}」的状态`}
          events={events.events}
          initial={dialog.arc}
          okLabel="保存"
          onSubmit={(fields) => arcs.update(dialog.arc.id, fields)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'removeState' && (
        <ConfirmDialog
          title="删除状态节点"
          body={`将删除「${dialog.arc.characterName}」的状态“${dialog.arc.label}”，此操作不能撤销。`}
          okLabel="删除"
          danger
          onConfirm={() => arcs.remove(dialog.arc.id)}
          onClose={close}
        />
      )}
    </>
  );
}
