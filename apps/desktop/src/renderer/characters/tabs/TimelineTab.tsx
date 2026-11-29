/** Character timeline: script appearance track, character looks, and life-stage timeline. */
import { useCallback, useState } from 'react';
import { CHARACTER_TIMELINE_EVENT_TYPES } from '@hairuibo/shared-types';
import type { Character, CharacterTimelineEvent } from '@hairuibo/shared-types';
import { ConfirmDialog, FormDialog } from '../../shell/DialogKit';
import { Icon } from '../../shell/Icon';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { eventsFrom } from '../character-shapes';
import { useCharacters } from '../CharactersProvider';
import { CharacterLooks } from '../CharacterLooks';
import type { LookDialogRequest } from '../CharacterLooks';
import { CharacterScriptTrack, computeScriptTrackData } from '../CharacterScriptTrack';
import { CharacterLifeline, EVENT_TYPE_LABELS, eventTypeTone } from '../CharacterLifeline';
import { composeCharacterWardrobePrompt, dispatchAssistantPrompt } from '../wardrobe-prompts';
import { usePortfolioCast } from '../use-portfolio-cast';
import { useScriptScenes } from '../use-script-scenes';

export function TimelineTab(): React.ReactElement | null {
  const { projectId, character, states, collection, workOf } = useCharacters();
  const work = collection ? workOf(collection.id) : null;
  const { scenes, loaded, error: scenesError } = useScriptScenes();
  const cast = usePortfolioCast(projectId, work?.storyId ?? null, character?.id ?? null);
  const [lookDialogRequest, setLookDialogRequest] = useState<LookDialogRequest | null>(null);
  const clearDialogRequest = useCallback(() => setLookDialogRequest(null), []);

  if (!character) return null;

  const track = computeScriptTrackData(character, states, scenes, cast.divisions);
  const appearingSceneKeys = new Set(
    track.cells
      .filter((cell) => cell.appears)
      .map((cell) => `${cell.scene.scriptId}:${cell.scene.headingBlockId}`),
  );
  const scriptStateIds =
    scenes.length > 0 && track.appearing > 0
      ? new Set(
          [...track.appearingCountByState.entries()]
            .filter(([, count]) => count > 0)
            .map(([id]) => id),
        )
      : undefined;

  return (
    <div className="col">
      <CharacterScriptTrack
        key={`${projectId}:${character.id}:script`}
        scenes={scenes}
        loaded={loaded}
        error={scenesError}
        track={track}
        onCreateLookForScene={(presetScene) =>
          setLookDialogRequest({ kind: 'new', presetScene })
        }
        onPlanWardrobe={() =>
          dispatchAssistantPrompt(
            projectId,
            composeCharacterWardrobePrompt(character.name, character.id),
          )
        }
      />
      <CharacterLooks
        key={`${projectId}:${character.id}:looks`}
        scenes={scenes}
        scenesError={scenesError}
        appearingCountByState={track.appearingCountByState}
        appearingSceneKeys={scenes.length > 0 ? appearingSceneKeys : undefined}
        dialogRequest={lookDialogRequest}
        onClearDialogRequest={clearDialogRequest}
      />
      <TimelinePage
        key={`${projectId}:${character.id}`}
        character={character}
        scriptStateIds={scriptStateIds}
        onRequestLookDialog={setLookDialogRequest}
      />
    </div>
  );
}

function TimelinePage({
  character,
  scriptStateIds,
  onRequestLookDialog,
}: {
  character: Character;
  scriptStateIds?: ReadonlySet<string>;
  onRequestLookDialog: (request: LookDialogRequest) => void;
}): React.ReactElement {
  const { projectId, readOnly, trackSave } = useCharacters();
  const characterId = character.id;
  const [dialog, setDialog] = useState<{
    kind: 'edit' | 'remove';
    event?: CharacterTimelineEvent;
    presetTime?: string;
  } | null>(null);
  const { data, error, reload } = useLoaded(
    async () =>
      [...eventsFrom(await window.hairuiboAPI.listTimelineEvents({ projectId, characterId }))].sort(
        (left, right) => left.orderIndex - right.orderIndex,
      ),
    `${projectId}:${characterId}:timeline`,
  );
  const initial = dialog?.event;
  const nextOrder = Math.max(-1, ...(data ?? []).map((event) => event.orderIndex)) + 1;
  return (
    <div className="col character-timeline-page">
      <div className="character-timeline-toolbar">
        <strong className="lifeline-title">成长时间线</strong>
        <button
          type="button"
          className="btn btn-primary sm"
          data-od-id="timeline-add"
          disabled={readOnly || data === null}
          onClick={() => setDialog({ kind: 'edit' })}
        >
          <Icon name="plus" size={15} />
          新增节点
        </button>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取角色时间线</b>
          {error}
        </div>
      )}
      {data !== null && (
        <CharacterLifeline
          events={data}
          scriptStateIds={scriptStateIds}
          onEditEvent={(event) => setDialog({ kind: 'edit', event })}
          onAddEventAtStage={(stage) => setDialog({ kind: 'edit', presetTime: stage.defaultTime })}
          onEditLook={(state) => onRequestLookDialog({ kind: 'edit', state })}
          onCreateLookAtStage={(stage) =>
            onRequestLookDialog({
              kind: 'new',
              presetAge: stage.defaultAge,
              presetName: stage.id === 'infant' ? '幼年时期' : `${stage.label}时期`,
            })
          }
        />
      )}
      {data !== null && data.length > 0 && (
        <div className="card character-timeline-ledger" data-od-id="character-timeline">
          <div className="tline">
            {data.map((event) => {
              const tone = eventTypeTone(event.eventType);
              return (
                <div className="tn" key={event.id}>
                  <div className="tn-rail">
                    <span className="ep">{event.storyTimeLabel ?? '未标注时间'}</span>
                    {event.exactDate && <span className="tn-date">{event.exactDate}</span>}
                  </div>
                  <i className={`tn-dot tone-${tone}`} aria-hidden="true" />
                  <div className="tn-body">
                    <div className="tn-head">
                      <button
                        type="button"
                        className="character-timeline-edit"
                        aria-label={`编辑节点 ${event.title}`}
                        disabled={readOnly}
                        onClick={() => setDialog({ kind: 'edit', event })}
                      >
                        <b>{event.title}</b>
                        <Icon name="edit" size={12} />
                      </button>
                      <span className={`character-timeline-type tone-${tone}`}>
                        {EVENT_TYPE_LABELS[event.eventType] ?? event.eventType}
                      </span>
                      <button
                        type="button"
                        className="character-timeline-remove"
                        aria-label={`移除节点 ${event.title}`}
                        disabled={readOnly}
                        onClick={() => setDialog({ kind: 'remove', event })}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </div>
                    {event.description && <small className="tn-desc">{event.description}</small>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {dialog?.kind === 'edit' && (
        <FormDialog
          key={initial?.id ?? `new:${dialog.presetTime ?? ''}`}
          title={initial ? '编辑节点' : '新增节点'}
          okLabel={initial ? '保存' : '添加'}
          onClose={() => setDialog(null)}
          fields={[
            { id: 'title', label: '节点名称', value: initial?.title ?? '' },
            ...(!initial
              ? [
                  {
                    id: 'type',
                    label: '类型',
                    type: 'select' as const,
                    value: 'LIFE_EVENT',
                    options: CHARACTER_TIMELINE_EVENT_TYPES.map((type) => ({
                      value: type,
                      label: EVENT_TYPE_LABELS[type] ?? type,
                    })),
                  },
                ]
              : []),
            {
              id: 'time',
              label: '故事时间 / 年龄',
              value: initial?.storyTimeLabel ?? dialog.presetTime ?? '',
              placeholder: '如：18岁、童年、1998年',
            },
            {
              id: 'date',
              label: '日期',
              value: initial?.exactDate ?? '',
              placeholder: 'YYYY-MM-DD',
            },
            {
              id: 'description',
              label: '内容',
              type: 'textarea',
              value: initial?.description ?? '',
            },
            { id: 'order', label: '排序', value: String(initial?.orderIndex ?? nextOrder) },
          ]}
          check={(values) => {
            if (!(values['title'] ?? '').trim()) return '请填写节点名称。';
            if ([...(values['title'] ?? '')].length > 200) return '节点名称最多 200 个字符。';
            if ([...(values['description'] ?? '')].length > 4000) return '内容最多 4000 个字符。';
            if ([...(values['time'] ?? '')].length > 100) return '故事时间最多 100 个字符。';
            if (
              !/^\d+$/.test(values['order'] ?? '') ||
              !Number.isSafeInteger(Number(values['order']))
            )
              return '排序须为非负整数。';
            const date = (values['date'] ?? '').trim();
            if (
              date &&
              (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
                Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
                new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)
            )
              return '请填写有效日期（YYYY-MM-DD）。';
            return null;
          }}
          onSubmit={async (values) => {
            if (readOnly) return;
            const fields = {
              title: (values['title'] ?? '').trim(),
              description: (values['description'] ?? '').trim() || null,
              storyTimeLabel: (values['time'] ?? '').trim() || null,
              exactDate: (values['date'] ?? '').trim() || null,
              orderIndex: Number(values['order']),
            };
            if (initial)
              await trackSave(
                window.hairuiboAPI.updateTimelineEvent({
                  projectId,
                  eventId: initial.id,
                  ...fields,
                }),
              );
            else
              await trackSave(
                window.hairuiboAPI.createTimelineEvent({
                  projectId,
                  characterId,
                  eventType: values['type'] ?? 'LIFE_EVENT',
                  ...fields,
                  description: fields.description ?? undefined,
                  storyTimeLabel: fields.storyTimeLabel ?? undefined,
                  exactDate: fields.exactDate ?? undefined,
                }),
              );
            await reload();
          }}
        />
      )}
      {dialog?.kind === 'remove' && initial && (
        <ConfirmDialog
          title="移除节点"
          body={`从「${character.name}」的时间线移除「${initial.title}」？`}
          okLabel="移除"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            if (readOnly) return;
            const detail = await window.hairuiboAPI.getTimelineEvent({
              projectId,
              eventId: initial.id,
            });
            const participant = detail.participants.find(
              (item) => item.characterId === characterId,
            );
            if (!participant) throw new Error('该角色已不在这个节点中，请刷新后重试。');
            await trackSave(
              window.hairuiboAPI.removeTimelineParticipant({
                projectId,
                participantId: participant.id,
              }),
            );
            await reload();
          }}
        />
      )}
    </div>
  );
}
