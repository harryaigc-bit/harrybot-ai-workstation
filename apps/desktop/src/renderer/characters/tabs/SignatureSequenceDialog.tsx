import { useState } from 'react';
import type {
  CharacterBehavior,
  CharacterBehaviorBeat,
  CharacterBehaviorLookBinding,
  CharacterBehaviorTimelineContext,
  CharacterState,
} from '@hairuibo/shared-types';
import { composeBehaviorVideoPrompt } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { Icon } from '../../shell/Icon';
import { BehaviorLookScopePicker } from './BehaviorLookScopePicker';

const nextId = (prefix: string): string =>
  typeof globalThis.crypto?.randomUUID === 'function'
    ? `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}`;

function splitTriggerInput(raw: string): string[] {
  const out = new Set<string>();
  for (const part of raw.split(/[,，、;；\n]+/u)) {
    const clean = part.trim();
    if (clean) out.add(clean);
  }
  return [...out];
}

export function SignatureSequenceDialog({
  initial,
  currentStateId,
  states,
  timelineContext,
  readOnly,
  onSave,
  onClose,
}: {
  readonly initial: CharacterBehavior | null;
  readonly currentStateId: string;
  readonly states: readonly CharacterState[];
  readonly timelineContext: CharacterBehaviorTimelineContext;
  readonly readOnly: boolean;
  readonly onSave: (behavior: CharacterBehavior) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [name, setName] = useState(initial?.name ?? '');
  const [triggerText, setTriggerText] = useState((initial?.triggers ?? []).join('，'));
  const [triggerContext, setTriggerContext] = useState(initial?.triggerContext ?? '');
  const [beats, setBeats] = useState<CharacterBehaviorBeat[]>(
    initial?.beats?.length
      ? initial.beats.map((b) => ({ ...b }))
      : [{ id: nextId('beat'), title: '起手动作', durationHint: '1.5秒', action: '', cameraOrVfx: '' }],
  );
  const [videoPrompt, setVideoPrompt] = useState(initial?.videoPrompt ?? '');
  const [targetStateId, setTargetStateId] = useState(initial?.targetStateId ?? '');
  const [lookBinding, setLookBinding] = useState<CharacterBehaviorLookBinding>(
    initial?.lookBinding ?? { mode: 'ALL' },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTriggers = splitTriggerInput(triggerText);
  const otherStates = states.filter((item) => item.id !== currentStateId);

  const addBeat = (): void => {
    setBeats((list) => [
      ...list,
      {
        id: nextId('beat'),
        title: `第${list.length + 1}拍`,
        durationHint: '1.5秒',
        action: '',
        cameraOrVfx: '',
      },
    ]);
  };

  const updateBeat = (id: string, patch: Partial<CharacterBehaviorBeat>): void => {
    setBeats((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeBeat = (id: string): void => {
    setBeats((list) => list.filter((b) => b.id !== id));
  };

  const synthesizeFromBeats = (): void => {
    const validBeats = beats.filter((b) => b.action.trim().length > 0);
    if (validBeats.length === 0) {
      setError('请先填写至少一个分拍的动作描述。');
      return;
    }
    setError(null);
    const composed = composeBehaviorVideoPrompt({
      name: name.trim() || '招牌动作序列',
      beats: validBeats.map((b, i) => ({
        ...b,
        title: b.title.trim() || `第${i + 1}拍`,
        action: b.action.trim(),
      })),
      videoPrompt,
      triggerContext,
    });
    setVideoPrompt(composed);
  };

  const submit = (): void => {
    if (busy || readOnly) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError('请填写招牌动作序列名称。');
      return;
    }
    const validBeats = beats
      .filter((b) => b.action.trim().length > 0 || b.title.trim().length > 0)
      .map((b, i) => ({
        id: b.id,
        title: b.title.trim() || `第${i + 1}拍`,
        ...(b.durationHint?.trim() ? { durationHint: b.durationHint.trim() } : {}),
        action: b.action.trim() || b.title.trim(),
        ...(b.cameraOrVfx?.trim() ? { cameraOrVfx: b.cameraOrVfx.trim() } : {}),
      }));
    const cleanPrompt =
      videoPrompt.trim() ||
      composeBehaviorVideoPrompt({
        name: cleanName,
        beats: validBeats,
        videoPrompt: '',
        triggerContext,
      });
    if (!cleanPrompt && validBeats.length === 0) {
      setError('请填写生视频视觉提示词或至少一拍动作描述。');
      return;
    }
    if (lookBinding.mode === 'SPECIFIC' && lookBinding.stateIds.length === 0) {
      setError('请至少选择一个适用形象。');
      return;
    }

    const behavior: CharacterBehavior = {
      id: initial?.id ?? nextId('beh'),
      kind: 'SIGNATURE_SEQUENCE',
      name: cleanName,
      triggers: parsedTriggers,
      ...(triggerContext.trim() ? { triggerContext: triggerContext.trim() } : {}),
      ...(validBeats.length > 0 ? { beats: validBeats } : {}),
      videoPrompt: cleanPrompt,
      ...(targetStateId ? { targetStateId } : { targetStateId: null }),
      lookBinding,
      ...(initial?.referenceAssetIds ? { referenceAssetIds: initial.referenceAssetIds } : {}),
      ...(initial?.source ? { source: initial.source } : {}),
      ...(initial?.syncedWorkEntryId !== undefined
        ? { syncedWorkEntryId: initial.syncedWorkEntryId }
        : {}),
      ...(initial?.syncedGlobalEntryId !== undefined
        ? { syncedGlobalEntryId: initial.syncedGlobalEntryId }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    setBusy(true);
    setError(null);
    void onSave(behavior)
      .then(() => {
        onClose();
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '无法保存招牌动作序列，请重试。');
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={initial?.name ? `编辑招牌动作序列 · ${initial.name}` : '新建招牌动作序列'}
      wide
      busy={busy}
      dataOdId="signature-sequence-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || readOnly || !name.trim()}
            onClick={submit}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <div className="char-dialog-stack">
        {error && (
          <div className="pstate bad" role="alert">
            {error}
          </div>
        )}
        <div className="grid2">
          <div className="field">
            <label htmlFor="sig-name">序列名称</label>
            <input
              id="sig-name"
              className="input"
              maxLength={100}
              readOnly={readOnly}
              placeholder="例如：炎龙铠甲变身、拔剑必杀、机械义眼启动"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sig-triggers">剧本触发词（逗号分隔）</label>
            <input
              id="sig-triggers"
              className="input"
              readOnly={readOnly}
              placeholder="例如：变身, 召唤铠甲"
              value={triggerText}
              onChange={(event) => setTriggerText(event.target.value)}
            />
          </div>
        </div>
        {parsedTriggers.length > 0 && (
          <div className="char-beh-trigger-row">
            {parsedTriggers.map((trigger) => (
              <span key={trigger} className="char-beh-trigger-chip">
                触发词 · {trigger}
              </span>
            ))}
          </div>
        )}
        <div className="grid2">
          <div className="field">
            <label htmlFor="sig-context">触发时机 / 适用情境</label>
            <input
              id="sig-context"
              className="input"
              maxLength={200}
              readOnly={readOnly}
              placeholder="例如：遭遇危机决意迎战时"
              value={triggerContext}
              onChange={(event) => setTriggerContext(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sig-target-state">变化后切换形象（可选）</label>
            <select
              id="sig-target-state"
              className="select"
              disabled={readOnly}
              value={targetStateId}
              onChange={(event) => setTargetStateId(event.target.value)}
            >
              <option value="">不切换形象</option>
              {otherStates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {otherStates.length === 0 && (
              <small className="muted">可在「角色时间线」新增变身/阶段形象后关联</small>
            )}
          </div>
        </div>

        <BehaviorLookScopePicker
          value={lookBinding}
          onChange={setLookBinding}
          context={timelineContext}
          readOnly={readOnly}
          label="适用形象范围（触发该动作前角色可能处于哪些形象）"
        />

        <div className="field">
          <div className="char-beh-sec-head">
            <label>动作分拍拆解（写清每一步画面节奏）</label>
            <div className="row-flex" style={{ gap: 8 }}>
              {beats.length > 0 && (
                <button
                  type="button"
                  className="link-btn"
                  disabled={readOnly}
                  onClick={synthesizeFromBeats}
                >
                  由分拍合成提示词
                </button>
              )}
              {beats.length < 12 && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={readOnly}
                  onClick={addBeat}
                >
                  <Icon name="plus" size={13} />
                  添加一拍
                </button>
              )}
            </div>
          </div>
          <div className="char-beh-beat-editor-list">
            {beats.map((beat, index) => (
              <div key={beat.id} className="char-beh-beat-editor-item">
                <div className="char-beh-beat-editor-head">
                  <b>第 {index + 1} 拍</b>
                  <input
                    className="input"
                    aria-label={`第${index + 1}拍标题`}
                    placeholder="拍名（如：亮召唤器）"
                    maxLength={80}
                    readOnly={readOnly}
                    value={beat.title}
                    onChange={(event) => updateBeat(beat.id, { title: event.target.value })}
                  />
                  <input
                    className="input"
                    style={{ maxWidth: 110 }}
                    aria-label={`第${index + 1}拍时长`}
                    placeholder="时长（1.5秒）"
                    maxLength={40}
                    readOnly={readOnly}
                    value={beat.durationHint ?? ''}
                    onChange={(event) =>
                      updateBeat(beat.id, { durationHint: event.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`删除第${index + 1}拍`}
                    disabled={readOnly}
                    onClick={() => removeBeat(beat.id)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
                <input
                  className="input"
                  aria-label={`第${index + 1}拍动作细节`}
                  placeholder="动作细节（如：右手抬至胸前激活召唤器，火晶石高速旋转）"
                  maxLength={600}
                  readOnly={readOnly}
                  value={beat.action}
                  onChange={(event) => updateBeat(beat.id, { action: event.target.value })}
                />
                <input
                  className="input"
                  aria-label={`第${index + 1}拍镜头特效`}
                  placeholder="镜头 / 特效说明（可选，如：特写推镜，赤红火焰螺旋包裹全身）"
                  maxLength={400}
                  readOnly={readOnly}
                  value={beat.cameraOrVfx ?? ''}
                  onChange={(event) => updateBeat(beat.id, { cameraOrVfx: event.target.value })}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="sig-video-prompt">生视频视觉提示词（生成提示词及导入作品集时直接展开使用）</label>
          <textarea
            id="sig-video-prompt"
            className="input"
            rows={4}
            maxLength={3000}
            readOnly={readOnly}
            placeholder="写清楚直接给生视频软件使用的具体画面、光影特效、镜头运动与动作细节..."
            value={videoPrompt}
            onChange={(event) => setVideoPrompt(event.target.value)}
          />
        </div>
      </div>
    </Dialog>
  );
}
