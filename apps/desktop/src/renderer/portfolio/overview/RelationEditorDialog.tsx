import { useState } from 'react';
import type { CharacterRelationDto, CharacterRelationToneDto } from '@hairuibo/ipc-contracts';
import { AppSelect } from '../../shell/AppSelect';
import { Dialog } from '../../shell/Dialog';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';

export interface RelationPreset {
  readonly label: string;
  readonly tone: CharacterRelationToneDto;
  readonly reverseLabel: string;
}

export const RELATION_PRESETS: readonly RelationPreset[] = [
  { label: '同盟', tone: 'POSITIVE', reverseLabel: '同盟' },
  { label: '挚友', tone: 'POSITIVE', reverseLabel: '挚友' },
  { label: '恋人', tone: 'POSITIVE', reverseLabel: '恋人' },
  { label: '亲属', tone: 'POSITIVE', reverseLabel: '亲属' },
  { label: '师徒', tone: 'POSITIVE', reverseLabel: '师徒' },
  { label: '上下级', tone: 'NEUTRAL', reverseLabel: '下属' },
  { label: '旧识', tone: 'NEUTRAL', reverseLabel: '旧识' },
  { label: '怀疑', tone: 'NEUTRAL', reverseLabel: '被怀疑' },
  { label: '对立', tone: 'NEGATIVE', reverseLabel: '对立' },
  { label: '宿敌', tone: 'NEGATIVE', reverseLabel: '宿敌' },
];

const TONE_OPTIONS: readonly {
  readonly value: CharacterRelationToneDto;
  readonly label: string;
}[] = [
  { value: 'NEUTRAL', label: '中性' },
  { value: 'POSITIVE', label: '正向' },
  { value: 'NEGATIVE', label: '对立' },
];

export interface RelationEditorCandidate {
  readonly id: string;
  readonly name: string;
}

export interface RelationEditorDialogProps {
  readonly projectId: string;
  readonly candidates: readonly RelationEditorCandidate[];
  readonly initial?: CharacterRelationDto | null;
  readonly defaultFromId?: string;
  readonly defaultToId?: string;
  readonly lockFromCharacter?: boolean;
  readonly onSaved?: () => void;
  readonly onClose: () => void;
  readonly wrapSave?: <T>(promise: Promise<T>) => Promise<T>;
}

const LABEL_MAX = 40;
const NOTE_MAX = 500;

export function RelationEditorDialog({
  projectId,
  candidates,
  initial = null,
  defaultFromId,
  defaultToId,
  lockFromCharacter = false,
  onSaved,
  onClose,
  wrapSave,
}: RelationEditorDialogProps): React.ReactElement {
  const editing = initial !== null;
  const firstCandidate = candidates[0]?.id ?? '';
  const resolveSecond = (from: string): string => candidates.find((c) => c.id !== from)?.id ?? '';

  const initialFrom = initial
    ? initial.fromCharacterId
    : defaultFromId && candidates.some((c) => c.id === defaultFromId)
      ? defaultFromId
      : firstCandidate;
  const initialTo = initial
    ? initial.toCharacterId
    : defaultToId && defaultToId !== initialFrom && candidates.some((c) => c.id === defaultToId)
      ? defaultToId
      : resolveSecond(initialFrom);

  const [fromId, setFromId] = useState(initialFrom);
  const [toId, setToId] = useState(initialTo);
  const [label, setLabel] = useState(initial?.label ?? '');
  const [tone, setTone] = useState<CharacterRelationToneDto>(initial?.tone ?? 'NEUTRAL');
  const [note, setNote] = useState(initial?.note ?? '');
  const [createReverse, setCreateReverse] = useState(false);
  const [reverseLabel, setReverseLabel] = useState('');
  const [reverseEdited, setReverseEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (preset: RelationPreset): void => {
    setLabel(preset.label);
    setTone(preset.tone);
    if (!reverseEdited) setReverseLabel(preset.reverseLabel);
    setError(null);
  };

  const handleLabelChange = (next: string): void => {
    setLabel(next);
    if (!reverseEdited) setReverseLabel(next);
    setError(null);
  };

  const handleFromChange = (nextFrom: string): void => {
    setFromId(nextFrom);
    if (toId === nextFrom) {
      setToId(resolveSecond(nextFrom));
    }
    setError(null);
  };

  const swapEndpoints = (): void => {
    if (editing || lockFromCharacter || !fromId || !toId) return;
    setFromId(toId);
    setToId(fromId);
    setError(null);
  };

  const submit = async (): Promise<void> => {
    const cleanLabel = label.trim();
    if (!cleanLabel) {
      setError('请填写关系名称。');
      return;
    }
    if (cleanLabel.length > LABEL_MAX) {
      setError(`关系名称不能超过 ${LABEL_MAX} 个字符。`);
      return;
    }
    const cleanNote = note.trim() || null;
    if (cleanNote && cleanNote.length > NOTE_MAX) {
      setError(`备注不能超过 ${NOTE_MAX} 个字符。`);
      return;
    }
    if (!editing) {
      if (!fromId || !toId) {
        setError('请选择关系两端的角色。');
        return;
      }
      if (fromId === toId) {
        setError('角色不能与自己建立关系。');
        return;
      }
    }
    const cleanReverse = (reverseLabel.trim() || cleanLabel).trim();
    if (!editing && createReverse && cleanReverse.length > LABEL_MAX) {
      setError(`反向关系名称不能超过 ${LABEL_MAX} 个字符。`);
      return;
    }

    setSaving(true);
    setError(null);
    const run = wrapSave ?? (<T,>(p: Promise<T>): Promise<T> => p);
    const api = window.hairuiboAPI;
    try {
      if (editing && initial) {
        await run(
          api.updateCharacterRelation({
            projectId,
            relationId: initial.id,
            label: cleanLabel,
            tone,
            note: cleanNote,
          }),
        );
      } else {
        await run(
          api.createCharacterRelation({
            projectId,
            fromCharacterId: fromId,
            toCharacterId: toId,
            label: cleanLabel,
            tone,
            note: cleanNote,
            ...(createReverse ? { reverseLabel: cleanReverse } : {}),
          }),
        );
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setError(describeIpcError(err));
    } finally {
      setSaving(false);
    }
  };

  const toOptions = candidates
    .filter((c) => c.id !== fromId)
    .map((c) => ({ value: c.id, label: c.name }));
  const fromOptions = candidates.map((c) => ({ value: c.id, label: c.name }));

  return (
    <Dialog
      title={editing ? '编辑人物关系' : '新增人物关系'}
      lead={
        editing
          ? `${initial.fromName} → ${initial.toName}`
          : '选择快捷标签或自定义角色间的有向关系，支持一键生成双向连线。'
      }
      dataOdId="relation-editor-dialog"
      boxClass="rg-relation-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? '保存中…' : editing ? '保存' : '添加'}
          </button>
        </>
      }
    >
      {!editing && (
        <div className="rg-endpoints-row">
          <div className="field">
            <label htmlFor="rg-from-char">起点角色</label>
            <AppSelect
              id="rg-from-char"
              ariaLabel="起点角色"
              dataOdId="rg-from-char"
              disabled={saving || lockFromCharacter}
              value={fromId}
              options={fromOptions}
              onChange={handleFromChange}
            />
          </div>
          {!lockFromCharacter && (
            <button
              type="button"
              className="btn btn-secondary sm rg-swap-btn"
              aria-label="交换起点与目标角色"
              title="交换起点与目标角色"
              disabled={saving || !fromId || !toId}
              onClick={swapEndpoints}
            >
              ⇄
            </button>
          )}
          <div className="field">
            <label htmlFor="rg-to-char">{lockFromCharacter ? '关联角色' : '目标角色'}</label>
            <AppSelect
              id="rg-to-char"
              ariaLabel={lockFromCharacter ? '关联角色' : '目标角色'}
              dataOdId="rg-to-char"
              disabled={saving || toOptions.length === 0}
              value={toId}
              options={toOptions}
              onChange={(next) => {
                setToId(next);
                setError(null);
              }}
            />
          </div>
        </div>
      )}

      <div className="field">
        <span className="rg-presets-label">快捷关系预设</span>
        <div className="rg-preset-chips" role="group" aria-label="快捷关系预设">
          {RELATION_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={`rg-preset-chip${label.trim() === preset.label ? ' is-active' : ''}`}
              data-tone={preset.tone}
              disabled={saving}
              onClick={() => applyPreset(preset)}
            >
              <i />
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rg-label-tone-row">
        <div className="field">
          <label htmlFor="rg-rel-label">关系名称</label>
          <input
            id="rg-rel-label"
            className="input"
            maxLength={LABEL_MAX}
            placeholder="例如：同盟、旧识、宿敌"
            disabled={saving}
            value={label}
            onChange={(event) => handleLabelChange(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="rg-rel-tone">倾向</label>
          <AppSelect
            id="rg-rel-tone"
            ariaLabel="倾向"
            dataOdId="rg-rel-tone"
            disabled={saving}
            value={tone}
            options={TONE_OPTIONS}
            onChange={(value) => setTone(value as CharacterRelationToneDto)}
          />
        </div>
      </div>

      {!editing && (
        <div className="rg-bidirectional-box">
          <label className="rg-check-row">
            <input
              type="checkbox"
              checked={createReverse}
              disabled={saving}
              onChange={(event) => {
                setCreateReverse(event.target.checked);
                if (event.target.checked && !reverseEdited && !reverseLabel.trim()) {
                  setReverseLabel(label.trim());
                }
              }}
            />
            <span>同时创建反向关系（目标 → 起点）</span>
          </label>
          {createReverse && (
            <div className="field" style={{ marginTop: 8 }}>
              <label htmlFor="rg-rev-label">反向关系名称</label>
              <input
                id="rg-rev-label"
                className="input"
                maxLength={LABEL_MAX}
                placeholder="默认与正向关系同名，如“下属”"
                disabled={saving}
                value={reverseLabel}
                onChange={(event) => {
                  setReverseEdited(true);
                  setReverseLabel(event.target.value);
                  setError(null);
                }}
              />
            </div>
          )}
        </div>
      )}

      <div className="field">
        <label htmlFor="rg-rel-note">备注</label>
        <textarea
          id="rg-rel-note"
          className="textarea"
          rows={3}
          maxLength={NOTE_MAX}
          placeholder="可选：补充关键事件、秘密或转折点"
          disabled={saving}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>

      {error && (
        <p
          className="field-err"
          role="alert"
          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <Icon name="alert" size={14} />
          <span>{error}</span>
        </p>
      )}
    </Dialog>
  );
}
