import { useEffect, useRef, useState } from 'react';
import { expandPromptWithCharacterBehaviors, type CharacterBehavior } from '@hairuibo/shared-types';
import type { PortfolioAssetMeta, SceneDpLockDto } from '@hairuibo/ipc-contracts';
import type {
  PortfolioPromptBindingView,
  PortfolioSegment,
  SegmentShotBinding,
} from '@hairuibo/portfolio-domain';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import {
  effectiveBehaviorsForEntry,
  summarizeLookState,
  type CharacterBehaviorEntry,
} from '../../characters/behavior-lookup';
import { Icon } from '../../shell/Icon';
import { PortfolioPortrait } from '../portfolio-media';
import type { SegmentFrameRef, SegmentFrameSlot } from '../portfolio-segment-frames';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { durationLabel } from '../portfolio-view-props';
import type { VideoPreview } from '../portfolio-video-preview';
import type { PortfolioVideoEngine } from '../portfolio-video-tasks';
import { MODEL_PRESET_LABELS } from './studio-types';

export interface ShotInspectorProps {
  readonly store: PortfolioViewProps['store'];
  readonly selectedSegment: PortfolioSegment | null;
  readonly activeShot?: SegmentShotBinding | null;
  readonly dpLock: SceneDpLockDto | null;
  readonly boundCharactersForShot: readonly PortfolioCharacterView[];
  readonly boundAssetsForShot: readonly {
    readonly id: string;
    readonly asset: { readonly id: string; readonly label: string } | undefined;
    readonly meta: PortfolioAssetMeta | undefined;
  }[];
  readonly seriesSharedAssetIds?: ReadonlySet<string>;
  readonly matchedVoiceSeedCharacters: readonly string[];
  readonly dialogueSummary?: string | null;
  readonly firstFrame?: SegmentFrameRef | null;
  readonly lastFrame?: SegmentFrameRef | null;
  readonly onOpenFramesModal?: (slot: SegmentFrameSlot) => void;
  readonly promptDraft: string;
  readonly setPromptDraft: (text: string) => void;
  readonly promptDirty: boolean;
  readonly setPromptDirty: (dirty: boolean) => void;
  readonly promptSaving: boolean;
  readonly promptVersionBindings?: readonly PortfolioPromptBindingView[];
  readonly activePromptBindingId?: string | null;
  readonly onAdoptPromptBinding?: (bindingId: string) => Promise<void>;
  readonly characterBehaviorEntries?: readonly CharacterBehaviorEntry[];
  readonly includeVoiceSeeds: boolean;
  readonly setIncludeVoiceSeeds: (v: boolean) => void;
  readonly readOnly: boolean;
  readonly videoPreset: VideoPreview['preset'];
  readonly videoEngine: PortfolioVideoEngine;
  readonly onVideoEngineChange?: ((engine: PortfolioVideoEngine) => void) | undefined;
  readonly comfyConnection: ComfyConnectionView | null;
  readonly shootingStage: string | null;
  readonly longVideoFrames?: number;
  readonly workId: string;
  readonly divisionId: string;
  readonly onOpenDurationModal: () => void;
  readonly onQuickSetDuration?: (seconds: number) => Promise<void>;
  readonly onOpenInTela?: () => void;
  readonly onEditCharacter: (charView: PortfolioCharacterView) => void;
  readonly onOpenMaterialsModal: () => void;
  readonly onSavePrompt: () => Promise<void>;
  readonly onRegeneratePrompt: () => Promise<void>;
  readonly onShootTake: (segment: PortfolioSegment) => Promise<boolean>;
}

const QUICK_DURATION_PRESETS = [3, 5, 8, 10, 15, 20, 30] as const;

export function ShotInspector(props: ShotInspectorProps): React.ReactElement {
  const {
    store,
    selectedSegment,
    activeShot = null,
    dpLock,
    boundCharactersForShot,
    boundAssetsForShot,
    seriesSharedAssetIds,
    matchedVoiceSeedCharacters,
    dialogueSummary,
    firstFrame,
    lastFrame,
    onOpenFramesModal,
    promptDraft,
    setPromptDraft,
    promptDirty,
    setPromptDirty,
    promptSaving,
    promptVersionBindings = [],
    activePromptBindingId,
    onAdoptPromptBinding,
    characterBehaviorEntries = [],
    includeVoiceSeeds,
    setIncludeVoiceSeeds,
    readOnly,
    videoPreset,
    videoEngine,
    onVideoEngineChange,
    comfyConnection,
    shootingStage, longVideoFrames = 0,
    workId,
    divisionId,
    onOpenDurationModal,
    onQuickSetDuration,
    onOpenInTela,
    onEditCharacter,
    onOpenMaterialsModal,
    onSavePrompt,
    onRegeneratePrompt,
    onShootTake,
  } = props;

  const [durOpen, setDurOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!durOpen && !behaviorOpen) return undefined;
    const onDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setDurOpen(false);
        setBehaviorOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setDurOpen(false);
        setBehaviorOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [durOpen, behaviorOpen]);

  useEffect(() => {
    setDurOpen(false);
    setBehaviorOpen(false);
  }, [selectedSegment?.id, activeShot?.shotId]);

  const shotNumber = selectedSegment ? String(selectedSegment.order + 1).padStart(2, '0') : '--';
  const effectiveDurationSec = activeShot?.coverageDurationSec ?? selectedSegment?.durationSeconds ?? 0;
  const setupOffsetSec = activeShot?.coverageStartOffsetSec ?? 0;
  const setupEndSec = Number((setupOffsetSec + effectiveDurationSec).toFixed(1));
  const inspectorHeading = activeShot
    ? `节拍 #${shotNumber} ▸ ${activeShot.cameraSlot ? `${activeShot.cameraSlot}·` : ''}${activeShot.label}`
    : `镜头 #${shotNumber}`;
  const activeLensMm = activeShot?.lensMm ?? dpLock?.defaultFocalMm;
  const focalLabel = activeLensMm ? `${activeLensMm}mm` : null;

  const boundCharIds = new Set(boundCharactersForShot.map((c) => c.binding.characterId));
  const stateIdByChar: Record<string, string> = {};
  for (const c of boundCharactersForShot) {
    if (c.binding.stateId) stateIdByChar[c.binding.characterId] = c.binding.stateId;
  }
  const orderedBehaviorEntries = [...characterBehaviorEntries].sort((a, b) => {
    const aBound = boundCharIds.has(a.character.id) ? 0 : 1;
    const bBound = boundCharIds.has(b.character.id) ? 0 : 1;
    return aBound - bBound;
  });

  const insertBehavior = (entry: CharacterBehaviorEntry, behavior: CharacterBehavior): void => {
    const target = behavior.targetStateId
      ? entry.states.find((s) => s.id === behavior.targetStateId)
      : undefined;
    const snippet = behavior.videoPrompt.trim() || `${entry.character.name}${behavior.name}`;
    const el = textareaRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const prefix = start > 0 && !/\s$/u.test(promptDraft.slice(0, start)) ? '，' : '';
      const next = `${promptDraft.slice(0, start)}${prefix}${snippet}${promptDraft.slice(end)}`;
      setPromptDraft(next);
      setPromptDirty(true);
      setBehaviorOpen(false);
      return;
    }
    const expanded = expandPromptWithCharacterBehaviors(promptDraft, [
      {
        characterName: entry.character.name,
        behavior,
        matched: behavior.name,
        ...(target
          ? { targetStateName: target.name, targetLookSummary: summarizeLookState(target) }
          : {}),
      },
    ]);
    setPromptDraft(expanded.expandedText);
    setPromptDirty(true);
    setBehaviorOpen(false);
  };

  const hasDialogueOrVoice = Boolean(dialogueSummary) || matchedVoiceSeedCharacters.length > 0;
  const estSpeechSec = dialogueSummary
    ? Math.max(1.5, Math.round((dialogueSummary.replace(/\s+/gu, '').length / 4.2) * 10) / 10)
    : null;

  return (
    <aside ref={rootRef} className="clean-inspector-card" data-testid="clean-shot-inspector">
      {/* Row 1: Fixed 46px Header */}
      <div className="clean-inspector-head">
        <div className="clean-inspector-head-left">
          <h2 title={inspectorHeading}>{inspectorHeading}</h2>
          {selectedSegment && (
            <div className="clean-popover-wrap">
              <button
                type="button"
                className="clean-mini-pill"
                data-testid="clean-duration-pill"
                onClick={() => {
                  setDurOpen((v) => !v);
                  setBehaviorOpen(false);
                }}
                title="快捷调整时长"
              >
                {durationLabel(effectiveDurationSec)} ▾
              </button>
              {durOpen && (
                <div
                  className="clean-popover is-left"
                  style={{ width: 220, display: 'grid', gap: 8, padding: 10 }}
                  role="dialog"
                  aria-label="镜头时长快调"
                >
                  <div className="clean-mini-pills">
                    {QUICK_DURATION_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        className={`clean-mini-pill${Math.abs(effectiveDurationSec - sec) < 0.2 ? ' is-active' : ''}`}
                        disabled={readOnly}
                        onClick={() => {
                          setDurOpen(false);
                          if (onQuickSetDuration) {
                            void onQuickSetDuration(sec);
                          } else {
                            onOpenDurationModal();
                          }
                        }}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="clean-script-link"
                    onClick={() => {
                      setDurOpen(false);
                      onOpenDurationModal();
                    }}
                  >
                    精确调整时长…
                  </button>
                </div>
              )}
            </div>
          )}
          {focalLabel && (
            <span className="clean-inspector-setup-tag">
              {activeShot ? `${focalLabel} · ${setupOffsetSec.toFixed(1)}s→${setupEndSec.toFixed(1)}s` : focalLabel}
            </span>
          )}
        </div>
        <div className="clean-inspector-badges">
          <button
            type="button"
            className="clean-mini-pill"
            data-testid="clean-open-in-tela-btn"
            disabled={!selectedSegment}
            onClick={() => onOpenInTela?.()}
            title="携带当前镜头提示词、参考图与首尾帧前往 Tela 精修"
          >
            ⚡ 在 Tela 精修 ↗
          </button>
        </div>
      </div>

      {/* Row 2: Independently Scrollable Body (3 blocks on screen, zero nested tabs) */}
      <div key={`${selectedSegment?.id ?? 'none'}:${activeShot?.shotId ?? 'seg'}`} className="clean-inspector-body">
        {/* Block ① Dialogue & Reference Audio */}
        {hasDialogueOrVoice && (
          <div className="clean-dialogue-strip" data-testid="clean-dialogue-strip">
            <span className="clean-dialogue-summary" title={dialogueSummary ?? ''}>
              {dialogueSummary
                ? `🎙️ ${dialogueSummary}${estSpeechSec ? ` · 约 ${estSpeechSec}s` : ''}`
                : `🎙️ 声线：${matchedVoiceSeedCharacters.join('、')}`}
            </span>
            {matchedVoiceSeedCharacters.length > 0 && (
              <label className="clean-inline-actions" data-testid="clean-h3-voice-seed-toggle">
                <input
                  type="checkbox"
                  checked={includeVoiceSeeds}
                  onChange={(e) => setIncludeVoiceSeeds(e.target.checked)}
                />
                <span>参考音</span>
              </label>
            )}
          </div>
        )}

        {/* Block ② Bound Cast/Assets + Micro First/Last Frame Slots */}
        <div className="clean-cast-frames-row">
          <div className="clean-ref-row">
            {boundCharactersForShot.map((charView) => (
              <button
                key={charView.binding.id}
                type="button"
                className="clean-ref-chip"
                disabled={readOnly}
                onClick={() => onEditCharacter(charView)}
                title="点击更换本镜头角色造型"
              >
                <span className="clean-ref-avatar">
                  <PortfolioPortrait
                    store={store}
                    assetId={charView.snapshot?.portraitAssetId}
                    assetVersionId={charView.snapshot?.portraitAssetVersionId}
                  />
                </span>
                <span className="clean-ref-chip-text">
                  {charView.snapshot?.name ?? '角色'}
                  {charView.snapshot?.stateName ? `·${charView.snapshot.stateName}` : ''}
                </span>
              </button>
            ))}
            {boundAssetsForShot.map(({ id, asset, meta }) => (
              <button
                key={id}
                type="button"
                className="clean-ref-chip"
                disabled={readOnly}
                onClick={onOpenMaterialsModal}
                title={asset?.label}
              >
                <span className="clean-ref-avatar">
                  <Icon
                    name={
                      meta?.kind === 'SCENE'
                        ? 'scene'
                        : meta?.kind === 'COSTUME'
                          ? 'layers'
                          : 'cube'
                    }
                    size={12}
                  />
                </span>
                <span className="clean-ref-chip-text">{asset?.label}</span>
                {seriesSharedAssetIds?.has(id) && (
                  <span className="clean-shared-tag">系列共享</span>
                )}
              </button>
            ))}
            <button
              type="button"
              className="clean-mini-pill is-dashed"
              disabled={readOnly}
              onClick={onOpenMaterialsModal}
            >
              <Icon name="plus" size={11} />
              <span>绑定</span>
            </button>
            <button
              type="button"
              className="clean-mini-pill"
              disabled={readOnly}
              title="从剧本自动同步出场角色与场景资产"
              onClick={() =>
                void store.mutate({
                  action: 'sync-scene-assets',
                  workId,
                  actOrEpisodeId: divisionId,
                })
              }
            >
              <Icon name="sync" size={11} />
            </button>
          </div>

          <div className="clean-frame-slots">
            <button
              type="button"
              className={`clean-frame-slot-btn${firstFrame ? ' has-frame' : ''}`}
              data-testid="clean-first-frame-slot"
              disabled={!selectedSegment}
              title={firstFrame ? `首帧：${firstFrame.label}` : '设置本镜首帧'}
              onClick={() => onOpenFramesModal?.('first')}
            >
              {firstFrame ? (
                <>
                  <PortfolioPortrait
                    store={store}
                    assetId={firstFrame.assetId}
                    assetVersionId={firstFrame.assetVersionId}
                  />
                  <span className="clean-frame-slot-tag">首帧</span>
                </>
              ) : (
                <span>首帧</span>
              )}
            </button>
            <button
              type="button"
              className={`clean-frame-slot-btn${lastFrame ? ' has-frame' : ''}`}
              data-testid="clean-last-frame-slot"
              disabled={!selectedSegment}
              title={lastFrame ? `尾帧：${lastFrame.label}` : '设置本镜尾帧'}
              onClick={() => onOpenFramesModal?.('last')}
            >
              {lastFrame ? (
                <>
                  <PortfolioPortrait
                    store={store}
                    assetId={lastFrame.assetId}
                    assetVersionId={lastFrame.assetVersionId}
                  />
                  <span className="clean-frame-slot-tag">尾帧</span>
                </>
              ) : (
                <span>尾帧</span>
              )}
            </button>
          </div>
        </div>

        {/* Block ③ Prompt Editor Card */}
        <div className="clean-form-label" style={{ flex: 1 }}>
          <div className="clean-section-head">
            <span>画面提示词</span>
            <div className="clean-inline-actions">
              {promptDirty && (
                <button
                  type="button"
                  className="clean-mini-pill is-active"
                  disabled={promptSaving || readOnly}
                  onClick={() => void onSavePrompt()}
                >
                  {promptSaving ? '保存中…' : '保存'}
                </button>
              )}
              <span className="clean-target-hint">
                {promptSaving
                  ? '保存中…'
                  : promptDirty
                    ? 'Ctrl+Enter'
                    : `${promptDraft.trim().length} 字`}
              </span>
            </div>
          </div>
          <div className="clean-prompt-card">
            <textarea
              ref={textareaRef}
              className="clean-prompt-box"
              value={promptDraft}
              placeholder="输入画面提示词，或点击下方「↻ 重新编译」自动生成…"
              disabled={readOnly}
              onChange={(e) => {
                setPromptDraft(e.target.value);
                setPromptDirty(true);
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && promptDirty) {
                  e.preventDefault();
                  void onSavePrompt();
                }
              }}
              onBlur={() => {
                if (promptDirty) void onSavePrompt();
              }}
            />
            <div className="clean-prompt-tools-row">
              <div className="clean-popover-wrap">
                <button
                  type="button"
                  className="clean-mini-pill"
                  data-testid="clean-behavior-popover-btn"
                  disabled={readOnly || orderedBehaviorEntries.length === 0}
                  onClick={() => {
                    setBehaviorOpen((v) => !v);
                    setDurOpen(false);
                  }}
                >
                  + 特征行为 ▾
                </button>
                {behaviorOpen && (
                  <div
                    className="clean-popover is-left is-up clean-behavior-popover"
                    role="dialog"
                    aria-label="插入角色特征行为"
                  >
                    {orderedBehaviorEntries.flatMap((entry) => {
                      const eff = effectiveBehaviorsForEntry(
                        entry,
                        stateIdByChar[entry.character.id]
                          ? { stateIdByCharacter: stateIdByChar }
                          : undefined,
                      );
                      return eff.map((behavior) => (
                        <button
                          key={`${entry.character.id}:${behavior.id}`}
                          type="button"
                          className="clean-menu-item"
                          onClick={() => insertBehavior(entry, behavior)}
                        >
                          <strong>
                            {entry.character.name} · {behavior.name}
                          </strong>
                          <small>{behavior.videoPrompt || behavior.kind}</small>
                        </button>
                      ));
                    })}
                  </div>
                )}
              </div>
              <div className="clean-inline-actions">
                {promptVersionBindings.length > 0 && (
                  <div className="clean-version-dots" role="group" aria-label="提示词版本">
                    {promptVersionBindings.slice(0, 5).map((item, idx) => {
                      const active = item.binding.id === activePromptBindingId || item.adopted;
                      return (
                        <button
                          key={item.binding.id}
                          type="button"
                          className={`clean-version-dot${active ? ' is-active' : ''}`}
                          disabled={readOnly || promptSaving}
                          onClick={() => void onAdoptPromptBinding?.(item.binding.id)}
                          title={`切换至 v${idx + 1}`}
                        >
                          {active ? `●v${idx + 1}` : `v${idx + 1}`}
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  className="clean-script-link"
                  disabled={!selectedSegment || promptSaving || readOnly}
                  onClick={() => void onRegeneratePrompt()}
                >
                  <span>↻ 重新编译</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Fixed 58px Generate Bottom Bar (never pushed off-screen) */}
      <div className="clean-inspector-foot">

        <div className="clean-foot-left">
          {onVideoEngineChange && (
            <div className="clean-engine-pills" role="group" aria-label="视频生成引擎">
              <button
                type="button"
                className={`clean-engine-pill-btn${videoEngine === 'TELA' ? ' is-active' : ''}`}
                disabled={readOnly || Boolean(shootingStage)}
                onClick={() => onVideoEngineChange('TELA')}
              >
                ☁️ Tela
              </button>
              <button
                type="button"
                className={`clean-engine-pill-btn${videoEngine === 'COMFYUI' ? ' is-active' : ''}`}
                disabled={readOnly || Boolean(shootingStage)}
                onClick={() => onVideoEngineChange('COMFYUI')}
              >
                🧩 ComfyUI
              </button>
            </div>
          )}
          {longVideoFrames > 362 && <small className="clean-model-meta">滑窗无缝长镜 · {longVideoFrames}帧</small>}
          <span className="clean-model-meta">
            <strong>
              {videoEngine === 'TELA'
                ? 'Tela 原生引擎'
                : videoPreset && MODEL_PRESET_LABELS[videoPreset]
                  ? MODEL_PRESET_LABELS[videoPreset]
                  : comfyConnection?.status === 'CONNECTED'
                    ? '已连云端算力'
                    : '未连云端算力'}
            </strong>
          </span>
        </div>
        <button
          type="button"
          className="clean-pill-btn is-accent"
          data-testid="clean-generate-video-btn"
          disabled={!selectedSegment || readOnly || Boolean(shootingStage)}
          onClick={() => selectedSegment && void onShootTake(selectedSegment)}
        >
          {shootingStage ?? '🎬 生成此镜头'}
        </button>
      </div>
    </aside>
  );
}
