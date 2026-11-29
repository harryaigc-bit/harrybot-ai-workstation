import type {
  CharacterBehavior,
  CharacterBehaviorLookBinding,
  CharacterBehaviorTimelineContext,
} from '@hairuibo/shared-types';
import {
  describeBehaviorLookBinding,
  orderCharacterStatesChronologically,
} from '@hairuibo/shared-types';
import { lookColor } from '../../shell/look-color';

function encodeAnchorValue(binding: Extract<CharacterBehaviorLookBinding, { mode: 'FROM_TIMELINE' }>): string {
  if (binding.anchorKind === 'SCENE' && binding.fromScene) {
    return `scene:${binding.fromScene.scriptId}::${binding.fromScene.headingBlockId}`;
  }
  if (binding.anchorKind === 'TIMELINE_EVENT' && binding.fromTimelineEventId) {
    return `event:${binding.fromTimelineEventId}`;
  }
  return `state:${binding.fromStateId ?? ''}`;
}

export function defaultTimelineBindingForContext(
  context: CharacterBehaviorTimelineContext,
): CharacterBehaviorLookBinding {
  const ordered = orderCharacterStatesChronologically(context);
  const firstNonDefault = ordered.find((item) => !item.isDefault);
  if (firstNonDefault) {
    return {
      mode: 'FROM_TIMELINE',
      anchorKind: 'STATE',
      fromStateId: firstNonDefault.state.id,
      anchorLabel: firstNonDefault.state.name,
    };
  }
  const firstScene = context.scriptScenes?.[0];
  if (firstScene) {
    return {
      mode: 'FROM_TIMELINE',
      anchorKind: 'SCENE',
      fromScene: { scriptId: firstScene.scriptId, headingBlockId: firstScene.headingBlockId },
      ...(firstScene.title ? { anchorLabel: firstScene.title } : {}),
    };
  }
  const firstEvent = context.timelineEvents?.[0];
  if (firstEvent) {
    return {
      mode: 'FROM_TIMELINE',
      anchorKind: 'TIMELINE_EVENT',
      fromTimelineEventId: firstEvent.id,
      anchorLabel: firstEvent.title,
    };
  }
  return {
    mode: 'FROM_TIMELINE',
    anchorKind: 'STATE',
    fromStateId: ordered[0]?.state.id ?? context.defaultStateId,
    anchorLabel: ordered[0]?.state.name ?? '默认形象',
  };
}

export function BehaviorLookScopePicker({
  value,
  onChange,
  context,
  readOnly = false,
  compact = false,
  label = '适用形象范围',
}: {
  readonly value: CharacterBehaviorLookBinding;
  readonly onChange: (next: CharacterBehaviorLookBinding) => void;
  readonly context: CharacterBehaviorTimelineContext;
  readonly readOnly?: boolean;
  readonly compact?: boolean;
  readonly label?: string;
}): React.ReactElement {
  const ordered = orderCharacterStatesChronologically(context);
  const scenes = context.scriptScenes ?? [];
  const events = [...(context.timelineEvents ?? [])].sort(
    (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0),
  );
  const previewBehavior = {
    id: 'preview',
    kind: 'HABIT_ACTION',
    name: '预览',
    triggers: [],
    videoPrompt: '',
    lookBinding: value,
  } satisfies CharacterBehavior;
  const summary = describeBehaviorLookBinding(previewBehavior, context);

  const switchMode = (mode: 'ALL' | 'SPECIFIC' | 'FROM_TIMELINE'): void => {
    if (readOnly || value.mode === mode) return;
    if (mode === 'ALL') {
      onChange({ mode: 'ALL' });
      return;
    }
    if (mode === 'SPECIFIC') {
      const seedIds =
        summary.boundStates.length > 0
          ? summary.boundStates.map((s) => s.id)
          : [ordered[0]?.state.id ?? context.defaultStateId].filter(Boolean);
      onChange({ mode: 'SPECIFIC', stateIds: seedIds });
      return;
    }
    onChange(defaultTimelineBindingForContext(context));
  };

  const toggleSpecificState = (id: string): void => {
    if (readOnly || value.mode !== 'SPECIFIC') return;
    const exists = value.stateIds.includes(id);
    const nextIds = exists
      ? value.stateIds.filter((item) => item !== id)
      : [...value.stateIds, id];
    onChange({ mode: 'SPECIFIC', stateIds: nextIds });
  };

  const handleTimelineAnchorChange = (raw: string): void => {
    if (raw.startsWith('state:')) {
      const fromStateId = raw.slice('state:'.length);
      const matched = ordered.find((item) => item.state.id === fromStateId);
      onChange({
        mode: 'FROM_TIMELINE',
        anchorKind: 'STATE',
        fromStateId,
        ...(matched ? { anchorLabel: matched.state.name } : {}),
      });
      return;
    }
    if (raw.startsWith('scene:')) {
      const rest = raw.slice('scene:'.length);
      const sep = rest.indexOf('::');
      if (sep < 0) return;
      const scriptId = rest.slice(0, sep);
      const headingBlockId = rest.slice(sep + 2);
      const matched = scenes.find(
        (sc) => sc.scriptId === scriptId && sc.headingBlockId === headingBlockId,
      );
      onChange({
        mode: 'FROM_TIMELINE',
        anchorKind: 'SCENE',
        fromScene: { scriptId, headingBlockId },
        ...(matched?.title ? { anchorLabel: matched.title } : {}),
      });
      return;
    }
    if (raw.startsWith('event:')) {
      const fromTimelineEventId = raw.slice('event:'.length);
      const matched = events.find((ev) => ev.id === fromTimelineEventId);
      onChange({
        mode: 'FROM_TIMELINE',
        anchorKind: 'TIMELINE_EVENT',
        fromTimelineEventId,
        ...(matched ? { anchorLabel: matched.title } : {}),
      });
    }
  };

  const specificSet = new Set(value.mode === 'SPECIFIC' ? value.stateIds : []);

  return (
    <div
      className={`char-beh-scope-picker${compact ? ' is-compact' : ''}`}
      data-od-id="behavior-scope-picker"
    >
      <div className="char-beh-scope-picker-head">
        <span className="char-beh-meta-label">{label}</span>
        <div className="seg char-beh-scope-tabs" role="group" aria-label={label}>
          <button
            type="button"
            data-od-id="scope-mode-all"
            aria-pressed={value.mode === 'ALL'}
            disabled={readOnly}
            onClick={() => switchMode('ALL')}
          >
            全形象
          </button>
          <button
            type="button"
            data-od-id="scope-mode-specific"
            aria-pressed={value.mode === 'SPECIFIC'}
            disabled={readOnly}
            onClick={() => switchMode('SPECIFIC')}
          >
            指定形象
          </button>
          <button
            type="button"
            data-od-id="scope-mode-timeline"
            aria-pressed={value.mode === 'FROM_TIMELINE'}
            disabled={readOnly}
            onClick={() => switchMode('FROM_TIMELINE')}
          >
            从时间线延续
          </button>
        </div>
      </div>

      {value.mode === 'ALL' && (
        <div className="char-beh-scope-hint">
          对角色当前及今后新增的所有形象生效（适合固有小动作、天生微表情等）。
        </div>
      )}

      {value.mode === 'SPECIFIC' && (
        <div className="char-beh-scope-chips" role="group" aria-label="选择适用形象">
          {ordered.map((item) => {
            const active = specificSet.has(item.state.id);
            const color = lookColor(item.state.id, item.isDefault);
            return (
              <button
                key={item.state.id}
                type="button"
                className={`char-beh-look-toggle${active ? ' is-selected' : ''}`}
                data-od-id={`scope-chip-${item.state.id}`}
                aria-pressed={active}
                disabled={readOnly}
                onClick={() => toggleSpecificState(item.state.id)}
              >
                <i style={{ background: color }} aria-hidden="true" />
                <span>{item.state.name}</span>
                {item.state.ageLabel && <small>{item.state.ageLabel}</small>}
              </button>
            );
          })}
        </div>
      )}

      {value.mode === 'FROM_TIMELINE' && (
        <div className="char-beh-scope-timeline">
          <div className="char-beh-scope-selects">
            <select
              className="select"
              aria-label="时间线起点"
              data-od-id="scope-timeline-anchor"
              disabled={readOnly}
              value={encodeAnchorValue(value)}
              onChange={(event) => handleTimelineAnchorChange(event.target.value)}
            >
              <optgroup label="按形象阶段起点">
                {ordered.map((item) => (
                  <option key={item.state.id} value={`state:${item.state.id}`}>
                    {item.state.name}
                    {item.state.ageLabel ? `（${item.state.ageLabel}）` : ''}
                    {item.isDefault ? ' · 默认' : ''}
                  </option>
                ))}
              </optgroup>
              {scenes.length > 0 && (
                <optgroup label="按剧本场次起点">
                  {scenes.map((sc, idx) => (
                    <option
                      key={`${sc.scriptId}:${sc.headingBlockId}`}
                      value={`scene:${sc.scriptId}::${sc.headingBlockId}`}
                    >
                      {sc.title?.trim() || `第 ${idx + 1} 场`}
                    </option>
                  ))}
                </optgroup>
              )}
              {events.length > 0 && (
                <optgroup label="按成长时间线节点起点">
                  {events.map((ev) => (
                    <option key={ev.id} value={`event:${ev.id}`}>
                      {ev.title}
                      {ev.storyTimeLabel ? `（${ev.storyTimeLabel}）` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            {value.anchorKind === 'TIMELINE_EVENT' && (summary.unresolvedAnchor || value.fromStateId) && (
              <select
                className="select"
                aria-label="补充起始形象"
                data-od-id="scope-timeline-companion"
                disabled={readOnly}
                value={value.fromStateId ?? ''}
                onChange={(event) =>
                  onChange({
                    ...value,
                    ...(event.target.value ? { fromStateId: event.target.value } : { fromStateId: undefined }),
                  })
                }
              >
                <option value="">补充指定从哪套形象起（可选）</option>
                {ordered.map((item) => (
                  <option key={item.state.id} value={item.state.id}>
                    从「{item.state.name}」起延续
                  </option>
                ))}
              </select>
            )}
          </div>

          <div
            className={`char-beh-scope-preview${summary.unresolvedAnchor ? ' is-warn' : ''}`}
            data-od-id="scope-timeline-preview"
          >
            {summary.unresolvedAnchor ? (
              <span>
                该时间线节点未标注场次号或年龄，请在右侧补充起始形象（或为节点填写故事时间）。
              </span>
            ) : (
              <>
                <span className="char-beh-scope-preview-label">
                  当前自动覆盖 {summary.boundStates.length} 个形象：
                </span>
                {summary.boundStates.map((st) => (
                  <span key={st.id} className="char-beh-look-chip">
                    <i style={{ background: lookColor(st.id, st.isDefault) }} aria-hidden="true" />
                    {st.name}
                  </span>
                ))}
                <span className="char-beh-pill look">＋ 后续新增形象自动继承</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
