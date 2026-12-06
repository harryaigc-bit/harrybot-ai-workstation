/**
 * 特征行为: behavior-first library for a character's signature action sequences,
 * habitual small actions, and subconscious micro-expressions — each behavior binds to
 * specific looks, all looks, or automatically inherits forward from a timeline point.
 */
import { useMemo, useState } from 'react';
import type {
  CharacterActionLink,
  CharacterBehavior,
  CharacterBehaviorTimelineContext,
  CharacterState,
  CharacterTimelineEvent,
  Expression,
} from '@hairuibo/shared-types';
import {
  characterBehaviors,
  collectCharacterBehaviors,
  composeBehaviorVideoPrompt,
  describeBehaviorLookBinding,
  orderCharacterStatesChronologically,
  readableCharacterBehavior,
  resolveEffectiveBehaviorsForState,
  withCharacterBehaviors,
} from '@hairuibo/shared-types';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { lookColor } from '../../shell/look-color';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { bindingsFrom, eventsFrom } from '../character-shapes';
import type { ExpressionBinding } from '../character-shapes';
import { useCharacters } from '../CharactersProvider';
import { useScriptScenes } from '../use-script-scenes';
import { auCodesOf } from './ExpressionTab';
import { SignatureSequenceDialog } from './SignatureSequenceDialog';
import { QuickBehaviorCard } from './QuickBehaviorCard';
import { BehaviorImportDialog } from './BehaviorImportDialog';
import './character-behaviors.css';

interface LoadedExpressions {
  readonly bindings: readonly ExpressionBinding[];
  readonly library: readonly Expression[];
}

interface InlineBehaviorDraft {
  readonly isNew: boolean;
  readonly initial: CharacterBehavior | null;
}

type BehaviorDialog =
  | { readonly kind: 'import' }
  | { readonly kind: 'delete-behavior'; readonly item: CharacterBehavior }
  | {
      readonly kind: 'unlink-action';
      readonly link: CharacterActionLink;
      readonly originState: CharacterState;
    }
  | { readonly kind: 'unbind-expression'; readonly binding: ExpressionBinding; readonly label: string };

interface BehaviorCardProps {
  readonly item: CharacterBehavior;
  readonly tone: 'sig' | 'habit' | 'expr';
  readonly targetLookName: string | null;
  readonly bindingSummary: ReturnType<typeof describeBehaviorLookBinding>;
  readonly readOnly: boolean;
  readonly boundWork: boolean;
  readonly syncingWorkId: string | null;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onCopyPrompt: () => void;
  readonly onSaveToWork: () => void;
}

function BehaviorCard({
  item,
  tone,
  targetLookName,
  bindingSummary,
  readOnly,
  boundWork,
  syncingWorkId,
  onEdit,
  onDelete,
  onCopyPrompt,
  onSaveToWork,
}: BehaviorCardProps): React.ReactElement {
  const promptPreview =
    item.kind === 'SIGNATURE_SEQUENCE'
      ? item.videoPrompt.trim() || composeBehaviorVideoPrompt(item)
      : item.videoPrompt.trim();
  const hasBeats = Boolean(item.beats && item.beats.length > 0);
  return (
    <article className={`char-beh-card is-${tone}`} data-od-id={`behavior-card-${item.id}`}>
      <div className="char-beh-card-top">
        <div className="char-beh-card-title">
          <b>{item.name}</b>
          {targetLookName && (
            <span className="char-beh-pill look">
              {tone === 'sig' ? `变身 → ${targetLookName}` : `→ ${targetLookName}`}
            </span>
          )}
          {item.alwaysActive && <span className="tag ok">常驻</span>}
        </div>
        <div className="char-beh-card-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label={`编辑 ${item.name}`}
            disabled={readOnly}
            onClick={onEdit}
          >
            <Icon name="edit" size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`删除 ${item.name}`}
            disabled={readOnly}
            onClick={onDelete}
          >
            <Icon name="trash" size={14} />
          </button>
        </div>
      </div>

      <div className="char-beh-scope-row" data-od-id={`behavior-scope-${item.id}`}>
        <span className="char-beh-meta-label">适用形象</span>
        {bindingSummary.mode === 'ALL' ? (
          <span className="char-beh-scope-badge is-all">
            全形象生效（含后续新增形象）
          </span>
        ) : bindingSummary.mode === 'FROM_TIMELINE' ? (
          <>
            <span className="char-beh-scope-badge is-timeline">
              {bindingSummary.anchorLabel
                ? `自「${bindingSummary.anchorLabel}」起延续`
                : '从时间线起延续'}
            </span>
            {bindingSummary.boundStates.map((st) => (
              <span key={st.id} className="char-beh-look-chip">
                <i style={{ background: lookColor(st.id, st.isDefault) }} aria-hidden="true" />
                {st.name}
              </span>
            ))}
            {!bindingSummary.unresolvedAnchor && bindingSummary.autoInheritsFuture && (
              <span className="char-beh-pill look">＋ 后续新增自动绑定</span>
            )}
            {bindingSummary.unresolvedAnchor && (
              <span className="char-beh-scope-badge is-warn">待补充时间线关联形象</span>
            )}
          </>
        ) : bindingSummary.boundStates.length > 0 ? (
          bindingSummary.boundStates.map((st) => (
            <span key={st.id} className="char-beh-look-chip">
              <i style={{ background: lookColor(st.id, st.isDefault) }} aria-hidden="true" />
              {st.name}
            </span>
          ))
        ) : (
          <span className="char-beh-scope-badge is-warn">暂未绑定形象</span>
        )}
      </div>

      {item.triggerContext && (
        <div className="char-beh-context">
          <span className="char-beh-meta-label">适用情境</span>
          <span>{item.triggerContext}</span>
        </div>
      )}

      {item.triggers.length > 0 && (
        <div className="char-beh-trigger-row">
          <span className="char-beh-meta-label">触发词</span>
          {item.triggers.map((t) => (
            <span key={t} className="char-beh-trigger-chip">
              {t}
            </span>
          ))}
        </div>
      )}

      {hasBeats && item.beats && (
        <div className="char-beh-beats">
          {item.beats.map((beat, index) => (
            <div key={beat.id} className="char-beh-beat-row">
              <span className="char-beh-beat-num">{index + 1}</span>
              <div className="char-beh-beat-body">
                <div className="char-beh-beat-head">
                  <b>{beat.title}</b>
                  {beat.durationHint && (
                    <span className="char-beh-beat-dur">{beat.durationHint}</span>
                  )}
                </div>
                <p className="char-beh-beat-action">{beat.action}</p>
                {beat.cameraOrVfx && (
                  <span className="char-beh-beat-vfx">镜头 / 特效：{beat.cameraOrVfx}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {promptPreview && (
        <div className="char-beh-prompt-box">
          <span className="char-beh-prompt-label">生视频提示词</span>
          <p className="char-beh-prompt">{promptPreview}</p>
        </div>
      )}

      <div className="char-beh-card-foot">
        <div className="char-beh-foot-left">
          {item.syncedWorkEntryId && <span className="tag ok">已存入本作品库</span>}
          {item.source?.label && <span className="tag">{item.source.label}</span>}
        </div>
        <div className="char-beh-foot-actions">
          {promptPreview && (
            <button type="button" className="btn btn-secondary sm" onClick={onCopyPrompt}>
              复制提示词
            </button>
          )}
          {boundWork && (
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={readOnly || syncingWorkId !== null}
              onClick={onSaveToWork}
            >
              {syncingWorkId === item.id
                ? '存入中…'
                : item.syncedWorkEntryId
                  ? '再次存入作品库'
                  : '存入本作品库'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function BehaviorTab(): React.ReactElement | null {
  const {
    projectId,
    general,
    collection,
    character,
    state,
    states,
    refreshStates,
    stateError,
    readOnly,
    syncVersion,
    workOf,
    saveStateMetadataById,
    syncSelected,
    trackSave,
  } = useCharacters();
  const { toast } = useFeedback();
  const [dialog, setDialog] = useState<BehaviorDialog | null>(null);
  const [signatureModal, setSignatureModal] = useState<{
    readonly initial: CharacterBehavior | null;
  } | null>(null);
  const [inlineHabit, setInlineHabit] = useState<InlineBehaviorDraft | null>(null);
  const [inlineExpr, setInlineExpr] = useState<InlineBehaviorDraft | null>(null);
  const [syncingWorkId, setSyncingWorkId] = useState<string | null>(null);
  const [syncingExpr, setSyncingExpr] = useState(false);
  const [filterChoice, setFilterChoice] = useState<{
    readonly characterId: string;
    readonly stateId: string;
  } | null>(null);

  const characterId = character?.id ?? '';
  const { scenes } = useScriptScenes(!general);

  const { data: exprData, reload: reloadExpressions } = useLoaded<LoadedExpressions>(async () => {
    if (!characterId) return { bindings: [], library: [] };
    const api = window.hairuiboAPI;
    const [bindings, library] = await Promise.all([
      api.listCharacterExpressions({ characterId }),
      api.listExpressions({}),
    ]);
    return { bindings: bindingsFrom(bindings), library };
  }, `behavior-expr:${characterId}:${syncVersion}`);

  const { data: timelineData } = useLoaded<readonly CharacterTimelineEvent[]>(async () => {
    if (!characterId || !projectId) return [];
    const api = window.hairuiboAPI as typeof window.hairuiboAPI & {
      listTimelineEvents?: typeof window.hairuiboAPI.listTimelineEvents;
    };
    if (typeof api?.listTimelineEvents !== 'function') return [];
    try {
      return [...eventsFrom(await api.listTimelineEvents({ projectId, characterId }))].sort(
        (a, b) => a.orderIndex - b.orderIndex,
      );
    } catch {
      return [];
    }
  }, `behavior-timeline:${characterId}:${syncVersion}`);

  const filterStateId =
    filterChoice && filterChoice.characterId === characterId && filterChoice.stateId !== 'ALL'
      ? states.some((s) => s.id === filterChoice.stateId)
        ? filterChoice.stateId
        : 'ALL'
      : 'ALL';

  const setFilterStateId = (stateId: string | 'ALL'): void => {
    setFilterChoice({ characterId, stateId });
  };

  const timelineContext = useMemo<CharacterBehaviorTimelineContext>(
    () => ({
      defaultStateId: character?.defaultStateId ?? state?.id ?? '',
      states,
      scriptScenes: scenes,
      timelineEvents: timelineData ?? [],
    }),
    [character?.defaultStateId, state?.id, states, scenes, timelineData],
  );

  if (character === null) return null;
  if (stateError !== null) {
    return (
      <div className="col">
        <div className="pending" role="alert">
          <b>无法读取角色资料</b>
          <span>{stateError}</span>
        </div>
      </div>
    );
  }
  if (state === null) {
    return (
      <div className="col">
        <div className="muted" role="status">
          正在读取角色资料……
        </div>
      </div>
    );
  }

  const defaultState = states.find((item) => item.id === character.defaultStateId) ?? state;
  const allBehaviors = collectCharacterBehaviors(states, character.defaultStateId).map(readableCharacterBehavior);
  const orderedStates = orderCharacterStatesChronologically(timelineContext);

  const visibleBehaviors =
    filterStateId === 'ALL'
      ? allBehaviors
      : resolveEffectiveBehaviorsForState(allBehaviors, timelineContext, {
          stateId: filterStateId,
        });

  const signatureList = visibleBehaviors.filter((b) => b.kind === 'SIGNATURE_SEQUENCE');
  const habitList = visibleBehaviors.filter((b) => b.kind === 'HABIT_ACTION');
  const microExprList = visibleBehaviors.filter((b) => b.kind === 'MICRO_EXPRESSION');

  const allActionLinks = states.flatMap((s) =>
    (s.actionLinks ?? []).map((link) => ({ link, originState: s })),
  );
  const visibleActionLinks =
    filterStateId === 'ALL'
      ? allActionLinks
      : allActionLinks.filter((entry) => entry.originState.id === filterStateId);

  const exprBindings = exprData?.bindings ?? [];
  const exprLibrary = exprData?.library ?? [];
  const boundWork = !general && collection ? workOf(collection.id) : null;
  const codexAvailable = Boolean(window.hairuiboAgent);

  const persistBehaviors = async (next: readonly CharacterBehavior[]): Promise<void> => {
    const metadata = withCharacterBehaviors(defaultState.metadata, next);
    await saveStateMetadataById(defaultState.id, metadata);
    for (const s of states) {
      if (s.id === defaultState.id) continue;
      try {
        if (characterBehaviors(s.metadata).length > 0) {
          await saveStateMetadataById(s.id, withCharacterBehaviors(s.metadata, []));
        }
      } catch {
        // Ignore non-default states whose legacy metadata needs no pruning.
      }
    }
  };

  const handleSaveBehavior = async (saved: CharacterBehavior): Promise<void> => {
    const exists = allBehaviors.some((item) => item.id === saved.id);
    const next = exists
      ? allBehaviors.map((item) => (item.id === saved.id ? saved : item))
      : [...allBehaviors, saved];
    await persistBehaviors(next);
    toast(exists ? `已更新「${saved.name}」` : `已添加「${saved.name}」`);
  };

  const handleDeleteBehavior = async (target: CharacterBehavior): Promise<void> => {
    await persistBehaviors(allBehaviors.filter((item) => item.id !== target.id));
    toast(`已删除「${target.name}」`);
  };

  const handleImportBehavior = async (
    imported: CharacterBehavior,
    openEditor: boolean,
  ): Promise<void> => {
    if (openEditor) {
      if (imported.kind === 'SIGNATURE_SEQUENCE') {
        setSignatureModal({ initial: imported });
      } else if (imported.kind === 'HABIT_ACTION') {
        setInlineHabit({ isNew: true, initial: imported });
      } else {
        setInlineExpr({ isNew: true, initial: imported });
      }
      return;
    }
    await persistBehaviors([...allBehaviors, imported]);
    toast(`已引入「${imported.name}」`);
  };

  const saveBehaviorToWorkLibrary = async (item: CharacterBehavior): Promise<void> => {
    if (!boundWork || syncingWorkId) return;
    setSyncingWorkId(item.id);
    try {
      const libraryKey = item.kind === 'MICRO_EXPRESSION' ? 'EXPRESSION' : 'ACTION';
      const promptDescription = item.videoPrompt.trim() || composeBehaviorVideoPrompt(item);
      const entry = await window.hairuiboAPI.createWorkEntry({
        projectId,
        workId: boundWork.storyId,
        libraryKey,
        entry: {
          name: item.name,
          categoryPath: [
            item.kind === 'SIGNATURE_SEQUENCE'
              ? '招牌动作序列'
              : item.kind === 'HABIT_ACTION'
                ? '习惯小动作'
                : '特征微表情',
          ],
          description: promptDescription,
          tags: [...item.triggers],
          fields: {
            promptDescription,
            ...(item.triggers.length > 0 ? { triggers: item.triggers.join('，') } : {}),
            ...(item.triggerContext ? { triggerContext: item.triggerContext } : {}),
            ...(item.beats?.length ? { beatsJson: JSON.stringify(item.beats) } : {}),
            behaviorKind: item.kind,
            sourceCharacterId: character.id,
            sourceBehaviorId: item.id,
          },
        },
      });
      await persistBehaviors(
        allBehaviors.map((b) => (b.id === item.id ? { ...b, syncedWorkEntryId: entry.id } : b)),
      );
      toast(`已存入《${boundWork.title}》作品库，可在「数据库 › 作品集」进一步同步到总库`);
    } catch (reason: unknown) {
      toast(describeIpcError(reason));
    } finally {
      setSyncingWorkId(null);
    }
  };

  const promoteActionLinkToBehavior = (
    link: CharacterActionLink,
    originState: CharacterState,
  ): void => {
    const draft: CharacterBehavior = {
      id: `beh-${Date.now().toString(36)}`,
      kind: 'HABIT_ACTION',
      name: link.name,
      triggers: [],
      ...(link.category ? { triggerContext: link.category } : {}),
      videoPrompt: link.promptDescription || link.name,
      lookBinding:
        originState.id === character.defaultStateId
          ? { mode: 'ALL' }
          : { mode: 'SPECIFIC', stateIds: [originState.id] },
      source: { kind: 'GLOBAL_LIBRARY', id: link.actionId, label: '角色已关联动作' },
    };
    setInlineHabit({ isNew: true, initial: draft });
  };

  const askCodexToExtract = (): void => {
    if (readOnly) return;
    const text = [
      `请分析当前项目的剧本正文与角色时间线，为角色「${character.name}」（characterId=${character.id}，defaultStateId=${defaultState.id}）整理行为优先的特征行为库：`,
      '1) 招牌动作序列（如变身、绝招、关键动作仪式，给出触发词、分拍步骤及可直接生视频的视觉提示词，如有变化后形象请标注 targetStateId）；',
      '2) 下意识习惯小动作与微表情（含触发情境、常驻开关 alwaysActive 和可见视觉动作描述）；',
      '3) 请为每条行为明确设置 lookBinding：固有习惯设 { mode: "ALL" }；特定装束限定设 { mode: "SPECIFIC", stateIds: [...] }；若属于某场次或时间线节点之后的永久性特征（如断腿后一直跛脚），设 { mode: "FROM_TIMELINE", anchorKind: "SCENE"|"STATE"|"TIMELINE_EVENT", ... } 以自动延续之后所有形象。',
      '整理后统一写入默认状态 defaultState 的 metadata.characterBehaviors（保留原有 sceneLooks、appearanceNotes 与 relatedAssetCards）。',
    ].join('\n');
    window.dispatchEvent(
      new CustomEvent('hairuibo:assistant:compose', {
        detail: { projectId, text },
      }),
    );
    toast('已将提取指令填入助手输入框');
  };

  const copyPrompt = (item: CharacterBehavior): void => {
    const text = item.videoPrompt.trim() || composeBehaviorVideoPrompt(item);
    if (!text) return;
    void globalThis.navigator?.clipboard?.writeText(text).then(
      () => toast('已复制生视频提示词'),
      () => toast('无法访问剪贴板，请进入编辑框手动复制'),
    );
  };

  const renderTargetName = (targetId: string | null | undefined): string | null => {
    if (!targetId) return null;
    return states.find((s) => s.id === targetId)?.name ?? null;
  };

  const handleSetDefaultExpression = async (binding: ExpressionBinding): Promise<void> => {
    try {
      await trackSave(
        window.hairuiboAPI.setCharacterDefaultExpression({
          characterId: character.id,
          referenceId: binding.id,
        }),
      );
      reloadExpressions();
      toast('已设为默认表情');
    } catch (reason: unknown) {
      toast(describeIpcError(reason));
    }
  };

  const handleSyncExpressions = async (): Promise<void> => {
    setSyncingExpr(true);
    try {
      toast(await syncSelected());
      reloadExpressions();
    } catch (reason: unknown) {
      toast(describeIpcError(reason));
    } finally {
      setSyncingExpr(false);
    }
  };

  const hasExprUpdates = exprBindings.some((b) => b.syncState === 'UPDATE_AVAILABLE');

  return (
    <div className="col char-beh-page" data-od-id="character-behaviors">
      <div className="char-beh-head">
        <div className="char-beh-head-title">
          <div className="char-beh-head-row">
            <h3>特征行为</h3>
            <span className="muted" style={{ fontSize: 12.5 }}>
              以动作/神态为主线定义，自由绑定全部形象、指定形象或自某时间线起延续后续形象
            </span>
          </div>
          <div className="char-beh-summary-pills">
            <span className="char-beh-pill sig">招牌序列 {signatureList.length}</span>
            <span className="char-beh-pill habit">
              习惯动作 {habitList.length + visibleActionLinks.length}
            </span>
            <span className="char-beh-pill expr">
              微表情 {microExprList.length + exprBindings.length}
            </span>
          </div>
        </div>
        <div className="char-beh-actions">
          {codexAvailable && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="behavior-codex"
              disabled={readOnly}
              onClick={askCodexToExtract}
            >
              <Icon name="star" size={14} />
              交给助手提取
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="behavior-import"
            disabled={readOnly}
            onClick={() => setDialog({ kind: 'import' })}
          >
            <Icon name="folder" size={14} />
            从库引入
          </button>
        </div>
      </div>

      {states.length > 1 && (
        <div className="char-beh-filter-bar" data-od-id="behavior-look-filter">
          <span className="char-beh-filter-label">按形象预览生效行为</span>
          <div className="char-beh-filter-pills" role="group" aria-label="按形象预览生效行为">
            <button
              type="button"
              className={`char-beh-filter-pill${filterStateId === 'ALL' ? ' is-active' : ''}`}
              data-od-id="behavior-filter-all"
              aria-pressed={filterStateId === 'ALL'}
              onClick={() => setFilterStateId('ALL')}
            >
              全部行为
              <small>{allBehaviors.length}</small>
            </button>
            {orderedStates.map((entry) => {
              const count = resolveEffectiveBehaviorsForState(allBehaviors, timelineContext, {
                stateId: entry.state.id,
              }).length;
              const active = filterStateId === entry.state.id;
              return (
                <button
                  key={entry.state.id}
                  type="button"
                  className={`char-beh-filter-pill${active ? ' is-active' : ''}`}
                  data-od-id={`behavior-filter-${entry.state.id}`}
                  aria-pressed={active}
                  onClick={() => setFilterStateId(entry.state.id)}
                >
                  <i
                    style={{ background: lookColor(entry.state.id, entry.isDefault) }}
                    aria-hidden="true"
                  />
                  <span>{entry.state.name}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Group 1: Signature Action Sequences */}
      <section className="char-beh-section" data-od-id="behavior-group-signature">
        <div className="char-beh-sec-head">
          <h4>
            招牌动作序列
            <span className="char-beh-sec-count">{signatureList.length}</span>
          </h4>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="behavior-add-signature"
            disabled={readOnly}
            onClick={() => setSignatureModal({ initial: null })}
          >
            <Icon name="plus" size={14} />
            编排招牌序列
          </button>
        </div>
        {signatureList.length === 0 ? (
          <div className="char-beh-empty-slot">
            <span>
              {filterStateId === 'ALL'
                ? '管理角色的变身、绝招、标志性出场等可分拍拆解的行为序列'
                : '当前筛选形象暂无生效的招牌动作序列'}
            </span>
          </div>
        ) : (
          <div className="char-beh-sig-list">
            {signatureList.map((item) => (
              <BehaviorCard
                key={item.id}
                item={item}
                tone="sig"
                targetLookName={renderTargetName(item.targetStateId)}
                bindingSummary={describeBehaviorLookBinding(item, timelineContext)}
                readOnly={readOnly}
                boundWork={Boolean(boundWork)}
                syncingWorkId={syncingWorkId}
                onEdit={() => setSignatureModal({ initial: item })}
                onDelete={() => setDialog({ kind: 'delete-behavior', item })}
                onCopyPrompt={() => copyPrompt(item)}
                onSaveToWork={() => void saveBehaviorToWorkLibrary(item)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Group 2: Habitual Small Actions (Structured + Legacy Action Links) */}
      <section className="char-beh-section" data-od-id="behavior-group-habit">
        <div className="char-beh-sec-head">
          <h4>
            习惯小动作
            <span className="char-beh-sec-count">
              {habitList.length + visibleActionLinks.length}
            </span>
          </h4>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="behavior-add-habit"
            disabled={readOnly}
            onClick={() => setInlineHabit({ isNew: true, initial: null })}
          >
            <Icon name="plus" size={14} />
            记一条习惯动作
          </button>
        </div>
        {inlineHabit?.isNew && (
          <QuickBehaviorCard
            kind="HABIT_ACTION"
            initial={inlineHabit.initial}
            isNew
            timelineContext={timelineContext}
            readOnly={readOnly}
            onSave={handleSaveBehavior}
            onCancel={() => setInlineHabit(null)}
          />
        )}
        {habitList.length === 0 && visibleActionLinks.length === 0 ? (
          !inlineHabit?.isNew && (
            <div className="char-beh-empty-slot">
              <span>
                {filterStateId === 'ALL'
                  ? '记录角色的下意识小动作（如推眼镜、转手环、腿伤后跛行步态）'
                  : '当前筛选形象暂无生效的习惯小动作'}
              </span>
            </div>
          )
        ) : (
          <div className="char-beh-grid">
            {habitList.map((item) => {
              if (inlineHabit && !inlineHabit.isNew && inlineHabit.initial?.id === item.id) {
                return (
                  <QuickBehaviorCard
                    key={item.id}
                    kind="HABIT_ACTION"
                    initial={item}
                    isNew={false}
                    timelineContext={timelineContext}
                    readOnly={readOnly}
                    onSave={handleSaveBehavior}
                    onCancel={() => setInlineHabit(null)}
                  />
                );
              }
              return (
                <BehaviorCard
                  key={item.id}
                  item={item}
                  tone="habit"
                  targetLookName={renderTargetName(item.targetStateId)}
                  bindingSummary={describeBehaviorLookBinding(item, timelineContext)}
                  readOnly={readOnly}
                  boundWork={Boolean(boundWork)}
                  syncingWorkId={syncingWorkId}
                  onEdit={() => setInlineHabit({ isNew: false, initial: item })}
                  onDelete={() => setDialog({ kind: 'delete-behavior', item })}
                  onCopyPrompt={() => copyPrompt(item)}
                  onSaveToWork={() => void saveBehaviorToWorkLibrary(item)}
                />
              );
            })}
            {visibleActionLinks.map(({ link, originState }) => (
              <article
                key={`link:${originState.id}:${link.id}`}
                className="char-beh-card is-habit"
                data-od-id={`char-move-${link.id}`}
              >
                <div className="char-beh-card-top">
                  <div className="char-beh-card-title">
                    <span className="char-beh-pill habit">关联动作</span>
                    <b>{link.name}</b>
                    {link.category && <span className="char-role-pill">{link.category}</span>}
                    <span className="char-beh-look-chip">
                      <i
                        style={{
                          background: lookColor(
                            originState.id,
                            originState.id === character.defaultStateId,
                          ),
                        }}
                        aria-hidden="true"
                      />
                      {originState.name}
                    </span>
                  </div>
                  <div className="char-beh-card-tools">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`移出动作 ${link.name}`}
                      disabled={readOnly}
                      onClick={() => setDialog({ kind: 'unlink-action', link, originState })}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </div>
                {link.promptDescription && (
                  <p className="char-beh-prompt">{link.promptDescription}</p>
                )}
                <div className="char-beh-card-foot">
                  <div className="char-beh-foot-left">
                    {link.bodyRegion && <span className="tag">{link.bodyRegion}</span>}
                  </div>
                  <div className="char-beh-foot-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={readOnly}
                      onClick={() => promoteActionLinkToBehavior(link, originState)}
                    >
                      转为可触发特征
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Group 3: Subconscious Micro-expressions (Structured + Legacy Expression Bindings) */}
      <section className="char-beh-section" data-od-id="behavior-group-expression">
        <div className="char-beh-sec-head">
          <h4>
            下意识微表情 / 特征神态
            <span className="char-beh-sec-count">
              {microExprList.length + exprBindings.length}
            </span>
          </h4>
          <div className="row-flex" style={{ gap: 8 }}>
            {hasExprUpdates && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly || syncingExpr}
                onClick={() => void handleSyncExpressions()}
              >
                <Icon name="sync" size={13} />
                同步表情库更新
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="behavior-add-expression"
              disabled={readOnly}
              onClick={() => setInlineExpr({ isNew: true, initial: null })}
            >
              <Icon name="plus" size={14} />
              记一条微表情
            </button>
          </div>
        </div>
        {inlineExpr?.isNew && (
          <QuickBehaviorCard
            kind="MICRO_EXPRESSION"
            initial={inlineExpr.initial}
            isNew
            timelineContext={timelineContext}
            readOnly={readOnly}
            onSave={handleSaveBehavior}
            onCancel={() => setInlineExpr(null)}
          />
        )}
        {microExprList.length === 0 && exprBindings.length === 0 ? (
          !inlineExpr?.isNew && (
            <div className="char-beh-empty-slot">
              <span>
                {filterStateId === 'ALL'
                  ? '管理角色微表情或情绪触发神态（如挑眉冷笑、压低视线、紧张抿唇）'
                  : '当前筛选形象暂无生效的微表情'}
              </span>
            </div>
          )
        ) : (
          <div className="char-beh-grid">
            {microExprList.map((item) => {
              if (inlineExpr && !inlineExpr.isNew && inlineExpr.initial?.id === item.id) {
                return (
                  <QuickBehaviorCard
                    key={item.id}
                    kind="MICRO_EXPRESSION"
                    initial={item}
                    isNew={false}
                    timelineContext={timelineContext}
                    readOnly={readOnly}
                    onSave={handleSaveBehavior}
                    onCancel={() => setInlineExpr(null)}
                  />
                );
              }
              return (
                <BehaviorCard
                  key={item.id}
                  item={item}
                  tone="expr"
                  targetLookName={renderTargetName(item.targetStateId)}
                  bindingSummary={describeBehaviorLookBinding(item, timelineContext)}
                  readOnly={readOnly}
                  boundWork={Boolean(boundWork)}
                  syncingWorkId={syncingWorkId}
                  onEdit={() => setInlineExpr({ isNew: false, initial: item })}
                  onDelete={() => setDialog({ kind: 'delete-behavior', item })}
                  onCopyPrompt={() => copyPrompt(item)}
                  onSaveToWork={() => void saveBehaviorToWorkLibrary(item)}
                />
              );
            })}
            {exprBindings.map((binding) => {
              const expr = exprLibrary.find((e) => e.id === binding.expressionId);
              const label = expr?.name ?? binding.expressionId;
              const codes = auCodesOf(expr);
              const desc = expr?.promptDescription || expr?.description || binding.notes;
              return (
                <article
                  key={`expr:${binding.id}`}
                  className="char-beh-card is-expr"
                  data-od-id={`char-expr-${binding.expressionId}`}
                >
                  <div className="char-beh-card-top">
                    <div className="char-beh-card-title">
                      <span className="char-beh-pill expr">关联表情</span>
                      <b>{label}</b>
                      {binding.isDefault === 1 && <span className="tag ok">默认表情</span>}
                    </div>
                    <div className="char-beh-card-tools">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`移出表情 ${label}`}
                        disabled={readOnly}
                        onClick={() =>
                          setDialog({ kind: 'unbind-expression', binding, label })
                        }
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  </div>
                  {codes.length > 0 && (
                    <div className="char-au-list">
                      {codes.map((code) => (
                        <span key={code} className="au">{`AU${code}`}</span>
                      ))}
                    </div>
                  )}
                  {desc && <p className="char-beh-prompt">{desc}</p>}
                  <div className="char-beh-card-foot">
                    <div className="char-beh-foot-left" />
                    <div className="char-beh-foot-actions">
                      {binding.isDefault !== 1 && (
                        <button
                          type="button"
                          className="btn btn-secondary sm"
                          disabled={readOnly}
                          onClick={() => void handleSetDefaultExpression(binding)}
                        >
                          设为默认
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {signatureModal && (
        <SignatureSequenceDialog
          initial={signatureModal.initial}
          currentStateId={defaultState.id}
          states={states}
          timelineContext={timelineContext}
          readOnly={readOnly}
          onSave={handleSaveBehavior}
          onClose={() => setSignatureModal(null)}
        />
      )}
      {dialog?.kind === 'import' && (
        <BehaviorImportDialog
          projectId={projectId}
          workId={boundWork?.storyId ?? null}
          workTitle={boundWork?.title ?? null}
          readOnly={readOnly}
          onImport={handleImportBehavior}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete-behavior' && (
        <ConfirmDialog
          title="删除特征行为"
          body={`从角色「${character.name}」移出特征行为「${dialog.item.name}」？`}
          okLabel="删除"
          onConfirm={() => handleDeleteBehavior(dialog.item)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'unlink-action' && (
        <ConfirmDialog
          title="移出动作"
          body={`从「${dialog.originState.name}」移出动作「${dialog.link.name}」？`}
          okLabel="移出"
          onConfirm={async () => {
            await trackSave(
              window.hairuiboAPI.updateCharacterState({
                projectId,
                stateId: dialog.originState.id,
                actionLinks: { remove: [dialog.link.id] },
              }),
            );
            refreshStates();
            toast(`已移出「${dialog.link.name}」`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'unbind-expression' && (
        <ConfirmDialog
          title="移出表情"
          body={`从「${character.name}」解除关联表情「${dialog.label}」？`}
          okLabel="移出"
          onConfirm={async () => {
            await trackSave(
              window.hairuiboAPI.unbindCharacterExpression({
                referenceId: dialog.binding.id,
              }),
            );
            reloadExpressions();
            toast(`已移出「${dialog.label}」`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
