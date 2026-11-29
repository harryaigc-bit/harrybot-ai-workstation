/** Dialogs of the outline: category notice, add 幕/集, add 场, rename, summary and cast picker. */
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import { FormDialog } from '../../shell/DialogKit';
import type { FormOption } from '../../shell/DialogKit';
import { CATEGORY_LABELS } from '../writing-tabs';
import {
  joinTitle,
  nextSceneNumber,
  sceneNumber,
  splitTitle,
  suggestUnitTitle,
  titleError,
  unitAddLabel,
  unitLabel,
} from './outline-model';
import type { Outline } from './outline-model';
import type { NewSceneInput } from './use-outline';

export function NeedCategoryDialog({
  onClose,
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <FormDialog
      title="请先选择作品类别"
      lead="电影的顶层单位是“幕”，短剧的是“集”。请先在上方“作品类别”中选择；选定后会锁定，不能再修改。"
      fields={[]}
      okLabel="知道了"
      cancellable={false}
      onSubmit={() => undefined}
      onClose={onClose}
    />
  );
}

export function AddUnitDialog({
  work,
  outline,
  onCreate,
  onClose,
}: {
  readonly work: WorkDto;
  readonly outline: Outline;
  readonly onCreate: (title: string, summary: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  const label = unitLabel(work.category);
  return (
    <FormDialog
      title={`新增${label}`}
      lead={`当前作品：《${work.title}》${work.category ? ` · ${CATEGORY_LABELS[work.category]}` : ''}`}
      fields={[
        {
          id: 't',
          label: `${label}名称`,
          value: suggestUnitTitle(work.category, outline.units.length),
        },
        { id: 's', label: '剧情概述（可选）', type: 'textarea' },
      ]}
      okLabel={`创建${label}`}
      note={() => '名称可以随时在大纲里修改。'}
      check={(values) =>
        titleError(values['t'] ?? '', outline.units, { unitLabel: label, isUnit: true })
      }
      onSubmit={(values) => onCreate((values['t'] ?? '').trim(), (values['s'] ?? '').trim())}
      onClose={onClose}
    />
  );
}

export interface AddSceneDialogProps {
  readonly work: WorkDto;
  readonly outline: Outline;
  readonly unitId?: string;
  readonly afterSceneId?: string;
  readonly onCreate: (input: NewSceneInput) => Promise<unknown>;
  readonly onClose: () => void;
}

export function AddSceneDialog({
  work,
  outline,
  unitId,
  afterSceneId,
  onCreate,
  onClose,
}: AddSceneDialogProps): React.ReactElement {
  const label = unitLabel(work.category);
  const allScenes = outline.units.flatMap((unit) => unit.scenes);
  const afterUnit = afterSceneId
    ? outline.units.find((unit) => unit.scenes.some((item) => item.scene.id === afterSceneId))
    : undefined;
  const defaultUnit =
    (unitId && outline.units.some((unit) => unit.act.id === unitId) ? unitId : afterUnit?.act.id) ??
    outline.units[outline.units.length - 1]?.act.id ??
    '';
  const positions = (values: Readonly<Record<string, string>>): readonly FormOption[] => {
    const unit =
      outline.units.find((candidate) => candidate.act.id === values['unit']) ?? outline.units[0];
    return [
      { value: 'end', label: `本${label}末尾（默认）` },
      ...(unit?.scenes ?? []).map((item) => ({
        value: `after:${item.scene.id}`,
        label: `放在「${item.scene.title ?? '未命名'}」之后`,
      })),
    ];
  };
  const note = (values: Readonly<Record<string, string>>): string => {
    const unit = outline.units.find((candidate) => candidate.act.id === values['unit']);
    if (!unit) return '';
    const pos = values['pos'] ?? 'end';
    if (pos.startsWith('after:')) {
      const found = unit.scenes.find((item) => item.scene.id === pos.slice(6));
      return found ? `将放入「${found.sequence.title ?? '序列'}」。` : '';
    }
    const last = unit.sequences[unit.sequences.length - 1];
    return last
      ? `将放入「${last.title ?? '序列'}」。`
      : `当前${label}还没有序列，将建立“序列 ${unit.sequences.length + 1}”用于存放新场景。`;
  };

  return (
    <FormDialog
      title="新增场"
      lead={`当前作品：《${work.title}》`}
      fields={[
        {
          id: 'unit',
          label: `所属${unitAddLabel(work.category)}`,
          type: 'select',
          value: defaultUnit,
          options: outline.units.map((unit) => ({
            value: unit.act.id,
            label: unit.act.title ?? '未命名',
          })),
        },
        {
          id: 'pos',
          label: '插入位置',
          type: 'select',
          value: afterSceneId ? `after:${afterSceneId}` : 'end',
          options: positions,
        },
        { id: 'no', label: '场次编号', value: String(nextSceneNumber(allScenes)) },
        { id: 'title', label: '场景标题', placeholder: '例如：雾港医院' },
        { id: 'loc', label: '地点（可选）' },
        { id: 'time', label: '时间（可选）', placeholder: '例如：夜' },
      ]}
      okLabel="创建场景"
      errorField="title"
      note={note}
      check={(values) => {
        if (!(values['title'] ?? '').trim()) return '请填写场景标题。';
        const number = (values['no'] ?? '').trim();
        if (!/^\d+$/.test(number) || Number(number) < 1) return '场次编号需要是大于 0 的整数。';
        if (allScenes.some((item) => sceneNumber(item.scene.title) === Number(number))) {
          return `场 ${Number(number)} 已存在，请换一个场次编号。`;
        }
        return null;
      }}
      onSubmit={(values) => {
        const time = (values['time'] ?? '').trim();
        const pos = values['pos'] ?? 'end';
        return onCreate({
          unitId: values['unit'] ?? defaultUnit,
          afterSceneId: pos.startsWith('after:') ? pos.slice(6) : null,
          title: `场 ${Number(values['no'])} · ${(values['title'] ?? '').trim()}${time ? ` ${time}` : ''}`,
          location: (values['loc'] ?? '').trim(),
          timeOfDay: time,
        });
      }}
      onClose={onClose}
    />
  );
}

export function RenameDialog({
  kind,
  title,
  category,
  outline,
  exceptActId,
  onRename,
  onClose,
}: {
  readonly kind: 'unit' | 'scene';
  readonly title: string;
  readonly category: WorkCategoryDto | null;
  readonly outline: Outline;
  readonly exceptActId?: string;
  readonly onRename: (title: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  const label = unitLabel(category);
  const what = kind === 'unit' ? label : '场景';
  const parts = splitTitle(title);
  return (
    <FormDialog
      title={`重命名${what}`}
      lead="编号和名称分开编辑，保存时用“ · ”连接；编号可以留空。"
      fields={[
        {
          id: 'pre',
          label: '编号',
          value: parts.prefix,
          placeholder:
            kind === 'unit'
              ? category === 'SHORT_DRAMA'
                ? '例如：第3集'
                : '例如：第三幕'
              : '例如：场 5',
        },
        { id: 't', label: `${what}名称`, value: parts.rest },
      ]}
      okLabel="确认"
      errorField="t"
      check={(values) =>
        !(values['t'] ?? '').trim()
          ? '名称不能为空，请填写后再确认。'
          : titleError(joinTitle(values['pre'] ?? '', values['t'] ?? ''), outline.units, {
              unitLabel: label,
              isUnit: kind === 'unit',
              ...(exceptActId ? { exceptActId } : {}),
            })
      }
      onSubmit={(values) => onRename(joinTitle(values['pre'] ?? '', values['t'] ?? ''))}
      onClose={onClose}
    />
  );
}

export function SummaryDialog({
  label,
  value,
  onSave,
  onClose,
}: {
  readonly label: string;
  readonly value: string;
  readonly onSave: (summary: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <FormDialog
      title={`编辑${label}概述`}
      fields={[{ id: 's', label: '剧情概述', type: 'textarea', value }]}
      okLabel="保存"
      onSubmit={(values) => onSave((values['s'] ?? '').trim())}
      onClose={onClose}
    />
  );
}

export function CastPickerDialog({
  candidates,
  onPick,
  onClose,
}: {
  readonly candidates: readonly { readonly id: string; readonly name: string }[];
  readonly onPick: (characterId: string) => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  if (candidates.length === 0) {
    return (
      <FormDialog
        title="添加出场角色"
        lead="角色库中没有可以添加的角色。请先在角色库中创建角色，或已全部加入本场。"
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
      title="添加出场角色"
      lead="从角色库中选择角色；这里只记录他在这一场出场。"
      fields={[
        {
          id: 'c',
          label: '角色',
          type: 'select',
          options: candidates.map((candidate) => ({ value: candidate.id, label: candidate.name })),
        },
      ]}
      okLabel="添加"
      onSubmit={(values) => onPick(values['c'] ?? '')}
      onClose={onClose}
    />
  );
}
