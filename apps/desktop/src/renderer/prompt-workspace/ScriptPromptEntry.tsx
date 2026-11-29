import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { SegmentScopeRangeDropdown } from '../shell/SegmentTilePicker';
import { describeIpcError } from '../shell/ipc-error';
import { useFeedback } from '../shell/FeedbackProvider';
import { PROMPT_SEGMENTATION_MODE_LABELS } from '../settings/settings-preferences';
import { usePrompt } from './PromptProvider';
import { promptGenerationBlockedReason } from './generation-availability';
import { roundScriptSeconds, useScriptScenePicker } from './useScriptScenePicker';

interface ScriptSource {
  projectId: string;
  storyId: string;
}

/** Select a scene (or one existing segment to regenerate) and generate prompts using Settings modes. */
export function ScriptPromptEntry(source: ScriptSource): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary prompt-script-entry"
        data-od-id="script-to-prompt"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        剧本转提示词
      </button>
      {open && <ScriptPromptDialog {...source} onClose={() => setOpen(false)} />}
    </>
  );
}

function ScriptPromptDialog({
  projectId,
  storyId,
  onClose,
}: ScriptSource & { onClose: () => void }): React.ReactElement {
  const { store, state, platform, change, generate, setTab } = usePrompt();
  const { toast } = useFeedback();
  const picker = useScriptScenePicker({ projectId, storyId });
  const {
    segPrefs,
    effectiveMaxCap,
    modelLabel,
    documents,
    selectedId,
    setSelectedId,
    current,
    error,
    scenes,
    headingId,
    setHeadingId,
    selectedScene,
    existingUnitSegments,
    hasAnyRealContent,
    filledPromptCount,
    missingPromptCount,
    canResumeBreakpoint,
    existingTotalSeconds,
    segmentScope,
    setSegmentScope,
    segmentRangeStart,
    segmentRangeEnd,
    setSegmentRange,
    selectedSegment,
    selectedSegments,
    existingChoice,
    selectExistingChoice,
    parsedEstimatedSeconds,
    buildSceneDraft,
  } = picker;
  const previewRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (previewRef.current) previewRef.current.scrollTop = 0;
  }, [headingId, selectedId]);

  const planningId = state.planningModelId;
  const blocked = promptGenerationBlockedReason(
    { ...state, planningModelId: planningId },
    buildSceneDraft(),
  );
  const stories = (state.sources?.stories ?? []).filter(
    (story) => story.category == null || story.category === platform,
  );

  return (
    <Dialog
      title="剧本转提示词"
      wide
      dataOdId="script-to-prompt-dialog"
      boxClass="script-prompt-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={state.busy || !selectedScene || blocked !== null}
            title={blocked ?? undefined}
            onClick={() => {
              const next = buildSceneDraft();
              if (!next || state.busy || blocked) return;
              store.choosePlanning(planningId);
              change(next);
              setTab('final');
              onClose();
              void generate().catch((reason: unknown) => toast(describeIpcError(reason)));
            }}
          >
            {selectedSegments.length > 1
              ? `重新生成第 ${selectedSegments[0]!.order}–${selectedSegments.at(-1)!.order} 段`
              : selectedSegment
                ? `重新生成第 ${selectedSegment.order} 段`
                : existingChoice === 'resume' && canResumeBreakpoint
                  ? `从断点继续（剩余 ${missingPromptCount} 段）`
                  : '生成提示词'}
          </button>
        </>
      }
    >
      {stories.length > 1 && (
        <label className="script-prompt-scene-picker" htmlFor="prompt-script-work">
          作品
          <select
            id="prompt-script-work"
            className="select"
            aria-label="选择作品"
            value={storyId}
            onChange={(event) => {
              setSegmentScope('');
              void store.chooseStory(event.target.value);
            }}
          >
            {stories.map((story) => (
              <option key={story.id} value={story.id}>
                {story.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {documents && documents.length > 1 && (
        <label className="script-prompt-scene-picker" htmlFor="prompt-script-doc">
          剧本
          <select
            id="prompt-script-doc"
            className="select"
            aria-label="选择剧本"
            value={selectedId}
            onChange={(event) => {
              setSegmentScope('');
              setSelectedId(event.target.value);
            }}
          >
            {documents.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {current && scenes.length > 0 && (
        <label className="script-prompt-scene-picker" htmlFor="prompt-script-scene">
          场次
          <select
            id="prompt-script-scene"
            className="select"
            aria-label="选择场次"
            value={headingId}
            onChange={(event) => {
              setSegmentScope('');
              setHeadingId(event.target.value);
            }}
          >
            {scenes.map((scene) => (
              <option key={scene.headingBlockId} value={scene.headingBlockId}>
                {scene.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {selectedScene && existingUnitSegments.length > 0 && (
        <div className="script-prompt-scene-picker">
          <span className="script-picker-label">生成范围</span>
          <SegmentScopeRangeDropdown
            id="prompt-script-seg-scope"
            ariaLabel="生成范围"
            dataOdId="script-segment-scope"
            allLabel="总"
            allTriggerLabel={`总（共 ${existingUnitSegments.length} 段）`}
            allTitle={`生成本场全部提示词（共 ${existingUnitSegments.length} 段）`}
            startValue={segmentRangeStart}
            endValue={segmentRangeEnd}
            maxMenuWidth={304}
            segments={existingUnitSegments.map((seg) => ({
              value: seg.id,
              label: String(seg.order),
              ...(seg.hasVideo
                ? {
                    status: 'ready' as const,
                    title: `第 ${seg.order} 段 · 已有提示词与视频`,
                  }
                : seg.hasPrompt
                  ? {
                      status: 'occupied' as const,
                      title: `第 ${seg.order} 段 · 已有提示词`,
                    }
                  : {
                      title: seg.hasDraftMeta
                        ? `第 ${seg.order} 段 · 未生成提示词（已预配角色/素材）`
                        : `第 ${seg.order} 段 · 未生成提示词`,
                    }),
            }))}
            onChange={(nextStart, nextEnd) => setSegmentRange(nextStart, nextEnd)}
          />
        </div>
      )}
      {selectedScene && !segmentScope && existingUnitSegments.length > 0 && (
        <div
          className="script-duration-align"
          data-od-id="script-existing-segments-choice"
          style={{ gap: 6 }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>
            作品集本场已有 {existingUnitSegments.length} 个分段（{existingTotalSeconds} 秒）：
          </div>
          {!hasAnyRealContent && (
            <div className="muted" style={{ fontSize: 11.5 }}>
              当前分段尚无提示词与按段剧情拆解，默认覆盖按剧情重新分段（旧版自动备份可回退）
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {canResumeBreakpoint && (
              <label className="pf-behavior-check">
                <input
                  type="radio"
                  name="script-existing-policy"
                  data-od-id="script-existing-resume"
                  checked={existingChoice === 'resume'}
                  onChange={() => selectExistingChoice('resume')}
                />
                <span>
                  从断点继续（保留已有 {filledPromptCount} 段，仅生成剩余 {missingPromptCount} 段）
                </span>
              </label>
            )}
            <label className="pf-behavior-check">
              <input
                type="radio"
                name="script-existing-policy"
                data-od-id="script-existing-reuse"
                checked={existingChoice === 'reuse'}
                onChange={() => selectExistingChoice('reuse')}
              />
              <span>沿用已有分段生成新版本</span>
            </label>
            <label className="pf-behavior-check">
              <input
                type="radio"
                name="script-existing-policy"
                data-od-id="script-existing-overwrite"
                checked={existingChoice === 'overwrite'}
                onChange={() => selectExistingChoice('overwrite')}
              />
              <span>覆盖重新分段（自动备份快照，作品集可一键回退）</span>
            </label>
          </div>
        </div>
      )}
      {selectedScene && (
        <div className="muted" style={{ fontSize: 12 }} data-od-id="script-settings-mode-summary">
          当前分段模式：{PROMPT_SEGMENTATION_MODE_LABELS[segPrefs.segmentationMode]} · 单段上限{' '}
          {effectiveMaxCap} 秒（{modelLabel}，可在「设置」修改）
          {parsedEstimatedSeconds !== null && !segmentScope
            ? ` · 本场预计 ${roundScriptSeconds(parsedEstimatedSeconds)} 秒`
            : ''}
          {segmentScope ? ' · 仅重新生成所选段，不改其他段' : ' · 点击生成后自动返回分段并创建作品集制作段'}
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : documents?.length === 0 ? (
        <p className="muted" role="status">
          暂无剧本
        </p>
      ) : current && !selectedScene ? (
        <p className="muted" role="status">
          暂无可生成的场次
        </p>
      ) : current && selectedScene ? (
        <textarea
          key={`${selectedId}:${headingId}`}
          ref={previewRef}
          className="textarea script-prompt-preview"
          aria-label="剧本预览"
          readOnly
          value={selectedScene.text}
        />
      ) : (
        <p className="muted" role="status">
          载入中…
        </p>
      )}
    </Dialog>
  );
}
