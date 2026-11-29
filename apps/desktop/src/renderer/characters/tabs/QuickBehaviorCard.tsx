import { useState } from 'react';
import type {
  CharacterBehavior,
  CharacterBehaviorLookBinding,
  CharacterBehaviorTimelineContext,
} from '@hairuibo/shared-types';
import { BehaviorLookScopePicker } from './BehaviorLookScopePicker';

type QuickKind = 'HABIT_ACTION' | 'MICRO_EXPRESSION';

const nextId = (): string =>
  typeof globalThis.crypto?.randomUUID === 'function'
    ? `beh-${globalThis.crypto.randomUUID().slice(0, 8)}`
    : `beh-${Date.now().toString(36)}`;

function splitTriggerInput(raw: string): string[] {
  const out = new Set<string>();
  for (const part of raw.split(/[,，、;；\n]+/u)) {
    const clean = part.trim();
    if (clean) out.add(clean);
  }
  return [...out];
}

const COPY: Readonly<
  Record<
    QuickKind,
    {
      readonly odId: string;
      readonly pillClass: string;
      readonly pillText: string;
      readonly addTitle: string;
      readonly editTitle: string;
      readonly nameAria: string;
      readonly namePlaceholder: string;
      readonly contextAria: string;
      readonly contextPlaceholder: string;
      readonly detailAria: string;
      readonly detailPlaceholder: string;
      readonly triggerAria: string;
      readonly triggerPlaceholder: string;
      readonly alwaysAria: string;
      readonly alwaysLabel: string;
    }
  >
> = {
  HABIT_ACTION: {
    odId: 'habit-inline-form',
    pillClass: 'char-beh-pill habit',
    pillText: '习惯动作',
    addTitle: '记一条习惯小动作',
    editTitle: '编辑习惯小动作',
    nameAria: '习惯动作名称',
    namePlaceholder: '例如：思考时推眼镜、转手环、单手插兜',
    contextAria: '习惯动作情境',
    contextPlaceholder: '触发情境（例如：陷入沉思、说谎或紧张等待时）',
    detailAria: '习惯动作画面表现',
    detailPlaceholder: '写清可见肢体动作，供剧本与生视频直接使用（留空则自动用名称与情境合成）',
    triggerAria: '习惯动作触发词',
    triggerPlaceholder: '剧本触发词（可选，逗号分隔）',
    alwaysAria: '常驻习惯',
    alwaysLabel: '常驻习惯（出场即体现）',
  },
  MICRO_EXPRESSION: {
    odId: 'expression-inline-form',
    pillClass: 'char-beh-pill expr',
    pillText: '微表情',
    addTitle: '记一条下意识微表情',
    editTitle: '编辑微表情',
    nameAria: '微表情名称',
    namePlaceholder: '例如：单边挑眉冷笑、紧张抿唇、压低视线',
    contextAria: '微表情触发情绪',
    contextPlaceholder: '触发情绪 / 心理情境（例如：被戳破谎言、强忍怒意时）',
    detailAria: '微表情面部细节',
    detailPlaceholder: '写清眼神、眉眼与嘴角微动，供剧本与生视频直接使用（留空则自动用名称与情境合成）',
    triggerAria: '微表情触发词',
    triggerPlaceholder: '剧本触发词（可选，逗号分隔）',
    alwaysAria: '常驻神态',
    alwaysLabel: '常驻神态（出场即体现）',
  },
};

export function QuickBehaviorCard({
  kind,
  initial,
  isNew,
  timelineContext,
  readOnly,
  onSave,
  onCancel,
}: {
  readonly kind: QuickKind;
  readonly initial: CharacterBehavior | null;
  readonly isNew: boolean;
  readonly timelineContext: CharacterBehaviorTimelineContext;
  readonly readOnly: boolean;
  readonly onSave: (behavior: CharacterBehavior) => Promise<void>;
  readonly onCancel: () => void;
}): React.ReactElement {
  const copy = COPY[kind];
  const [name, setName] = useState(initial?.name ?? '');
  const [triggerContext, setTriggerContext] = useState(initial?.triggerContext ?? '');
  const [videoPrompt, setVideoPrompt] = useState(initial?.videoPrompt ?? '');
  const [triggerText, setTriggerText] = useState((initial?.triggers ?? []).join('，'));
  const [alwaysActive, setAlwaysActive] = useState(initial?.alwaysActive === true);
  const [lookBinding, setLookBinding] = useState<CharacterBehaviorLookBinding>(
    initial?.lookBinding ?? { mode: 'ALL' },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    if (busy || readOnly) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError(`请填写${copy.pillText}名称。`);
      return;
    }
    if (lookBinding.mode === 'SPECIFIC' && lookBinding.stateIds.length === 0) {
      setError('请至少选择一个适用形象。');
      return;
    }
    const cleanContext = triggerContext.trim();
    const synthesized = [cleanContext ? `${cleanContext}时` : '', cleanName]
      .filter(Boolean)
      .join('，');
    const cleanPrompt = videoPrompt.trim() || synthesized;

    const behavior: CharacterBehavior = {
      id: initial?.id ?? nextId(),
      kind,
      name: cleanName,
      triggers: splitTriggerInput(triggerText),
      ...(alwaysActive ? { alwaysActive: true } : {}),
      ...(cleanContext ? { triggerContext: cleanContext } : {}),
      ...(initial?.beats?.length ? { beats: initial.beats } : {}),
      videoPrompt: cleanPrompt,
      targetStateId: null,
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
        onCancel();
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '无法保存，请重试。');
        setBusy(false);
      });
  };

  return (
    <div className="char-beh-inline-form" data-od-id={copy.odId}>
      <div className="char-beh-card-top">
        <div className="char-beh-card-title">
          <span className={copy.pillClass}>{copy.pillText}</span>
          <b>{isNew ? copy.addTitle : copy.editTitle}</b>
        </div>
      </div>
      {error && (
        <div className="pstate bad" role="alert">
          {error}
        </div>
      )}
      <div className="char-beh-inline-row">
        <input
          className="input"
          aria-label={copy.nameAria}
          maxLength={100}
          readOnly={readOnly}
          placeholder={copy.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <input
          className="input"
          aria-label={copy.contextAria}
          maxLength={200}
          readOnly={readOnly}
          placeholder={copy.contextPlaceholder}
          value={triggerContext}
          onChange={(event) => setTriggerContext(event.target.value)}
        />
      </div>
      <textarea
        className="input"
        aria-label={copy.detailAria}
        rows={2}
        maxLength={3000}
        readOnly={readOnly}
        placeholder={copy.detailPlaceholder}
        value={videoPrompt}
        onChange={(event) => setVideoPrompt(event.target.value)}
      />
      <BehaviorLookScopePicker
        value={lookBinding}
        onChange={setLookBinding}
        context={timelineContext}
        readOnly={readOnly}
        compact
      />
      <div className="char-beh-inline-foot">
        <input
          className="input char-beh-inline-trigger"
          aria-label={copy.triggerAria}
          readOnly={readOnly}
          placeholder={copy.triggerPlaceholder}
          value={triggerText}
          onChange={(event) => setTriggerText(event.target.value)}
        />
        <label className="char-check-row" style={{ margin: 0 }}>
          <input
            type="checkbox"
            aria-label={copy.alwaysAria}
            checked={alwaysActive}
            disabled={readOnly}
            onChange={(event) => setAlwaysActive(event.target.checked)}
          />
          {copy.alwaysLabel}
        </label>
        <div className="char-beh-inline-btns">
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={busy}
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            disabled={busy || readOnly || !name.trim()}
            onClick={submit}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
