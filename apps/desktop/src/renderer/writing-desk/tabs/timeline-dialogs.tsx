/** Dialogs of 时间线: link a scene to an event, add / edit a character state node, start a lane. */
import type { ArcPointDto, WritingEventDto } from '@hairuibo/ipc-contracts';
import { FormDialog } from '../../shell/DialogKit';
import type { ArcFields } from './use-arcs';
import type { EventFields } from './use-events';
import { DIMENSION_LABELS, DIMENSION_ORDER } from './timeline-model';
import type { LibraryCharacter } from './library-characters';

export interface SceneChoice {
  readonly id: string;
  readonly label: string;
}

export function EventDialog({
  onSubmit,
  onClose,
}: {
  readonly onSubmit: (fields: EventFields) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <FormDialog
      title="添加事件"
      fields={[
        { id: 'title', label: '事件名称' },
        { id: 'timeLabel', label: '故事内时间' },
        { id: 'description', label: '事件内容', type: 'textarea' },
        { id: 'consequences', label: '后果与影响', type: 'textarea' },
      ]}
      okLabel="添加"
      check={(values) => {
        if (!values['title']?.trim()) return '请填写事件名称。';
        for (const [key, limit, label] of [
          ['title', 200, '事件名称'],
          ['timeLabel', 100, '故事内时间'],
          ['description', 20000, '事件内容'],
          ['consequences', 20000, '后果与影响'],
        ] as const) {
          if ((values[key]?.trim().length ?? 0) > limit) return `${label}不能超过${limit}字。`;
        }
        return null;
      }}
      onSubmit={(values) =>
        onSubmit({
          title: values['title']?.trim() ?? '',
          timeLabel: values['timeLabel']?.trim() || null,
          description: values['description']?.trim() || null,
          consequences: values['consequences']?.trim() || null,
        })
      }
      onClose={onClose}
    />
  );
}

export function ScenePickerDialog({
  event,
  scenes,
  onPick,
  onClose,
}: {
  readonly event: WritingEventDto;
  readonly scenes: readonly SceneChoice[];
  readonly onPick: (sceneId: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  const linked = new Set(event.links.map((link) => link.sceneId));
  const choices = scenes.filter((scene) => !linked.has(scene.id));
  if (choices.length === 0) {
    return (
      <FormDialog
        title="关联场"
        lead="大纲里没有可以关联的场：还没有场，或这个事件已经关联了全部的场。"
        fields={[]}
        okLabel="知道了"
        cancellable={false}
        onSubmit={() => undefined}
        onClose={onClose}
      />
    );
  }
  return (
    <FormDialog
      title="关联场"
      lead={`选择“${event.title}”发生的场。`}
      fields={[
        {
          id: 's',
          label: '场',
          type: 'select',
          options: choices.map((scene) => ({ value: scene.id, label: scene.label })),
        },
      ]}
      okLabel="关联"
      onSubmit={(values) => onPick(values['s'] ?? '')}
      onClose={onClose}
    />
  );
}

const NO_EVENT = '';

function stateFields(
  events: readonly WritingEventDto[],
  initial?: ArcPointDto,
): readonly {
  readonly id: string;
  readonly label: string;
  readonly type?: 'text' | 'textarea' | 'select';
  readonly value?: string;
  readonly placeholder?: string;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
}[] {
  return [
    {
      id: 'label',
      label: '状态',
      value: initial?.label ?? '',
      placeholder: '例如：警觉、动摇、愤怒',
    },
    {
      id: 'dimension',
      label: '维度',
      type: 'select',
      value: initial?.dimension ?? 'OTHER',
      options: DIMENSION_ORDER.map((dimension) => ({
        value: dimension,
        label: DIMENSION_LABELS[dimension],
      })),
    },
    {
      id: 'description',
      label: '说明',
      type: 'textarea',
      value: initial?.description ?? '',
      placeholder: '可不填',
    },
    {
      id: 'event',
      label: '由哪个事件引起',
      type: 'select',
      value: initial?.eventId ?? NO_EVENT,
      options: [
        { value: NO_EVENT, label: '不关联事件' },
        ...events.map((event) => ({ value: event.id, label: event.title })),
      ],
    },
  ];
}

function fieldsOf(values: Readonly<Record<string, string>>): ArcFields {
  const description = (values['description'] ?? '').trim();
  const event = values['event'] ?? NO_EVENT;
  return {
    label: (values['label'] ?? '').trim(),
    dimension: DIMENSION_ORDER.find((item) => item === values['dimension']) ?? 'OTHER',
    description: description === '' ? null : description,
    eventId: event === NO_EVENT ? null : event,
  };
}

const requireLabel = (values: Readonly<Record<string, string>>): string | null =>
  (values['label'] ?? '').trim() === '' ? '请填写状态。' : null;

export function StateDialog({
  title,
  lead,
  events,
  initial,
  okLabel,
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly lead: string;
  readonly events: readonly WritingEventDto[];
  readonly initial?: ArcPointDto;
  readonly okLabel: string;
  readonly onSubmit: (fields: ArcFields) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <FormDialog
      title={title}
      lead={lead}
      fields={stateFields(events, initial)}
      okLabel={okLabel}
      errorField="label"
      check={requireLabel}
      onSubmit={(values) => onSubmit(fieldsOf(values))}
      onClose={onClose}
    />
  );
}

export function LaneDialog({
  candidates,
  events,
  onSubmit,
  onClose,
}: {
  readonly candidates: readonly LibraryCharacter[];
  readonly events: readonly WritingEventDto[];
  readonly onSubmit: (characterId: string, fields: ArcFields) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  if (candidates.length === 0) {
    return (
      <FormDialog
        title="添加角色轨道"
        lead="角色库中没有可以添加的角色。请先在角色库中创建角色，或已全部有了轨道。"
        fields={[]}
        okLabel="知道了"
        cancellable={false}
        onSubmit={() => undefined}
        onClose={onClose}
      />
    );
  }
  return (
    <FormDialog
      title="添加角色轨道"
      lead="从角色库中选择角色，并写下他的第一个状态。"
      fields={[
        {
          id: 'character',
          label: '角色',
          type: 'select',
          options: candidates.map((candidate) => ({ value: candidate.id, label: candidate.name })),
        },
        ...stateFields(events),
      ]}
      okLabel="添加"
      errorField="label"
      check={requireLabel}
      onSubmit={(values) => onSubmit(values['character'] ?? '', fieldsOf(values))}
      onClose={onClose}
    />
  );
}
