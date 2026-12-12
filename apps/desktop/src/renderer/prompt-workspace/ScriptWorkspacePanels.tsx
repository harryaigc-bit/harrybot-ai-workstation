import { useEffect, useRef, useState } from 'react';
import { estimatePerformableSceneSeconds } from '@hairuibo/prompt-domain';
import { AppSelect } from '../shell/AppSelect';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { SegmentScopeRangeDropdown } from '../shell/SegmentTilePicker';
import { Icon } from '../shell/Icon';
import {
  SEGMENT_MAX_CAP_PRESETS,
  snapSegmentCapPreset,
  writePromptSegmentationPrefs,
} from '../settings/settings-preferences';
import { promptGenerationBlockedReason } from './generation-availability';
import { usePrompt } from './PromptProvider';
import {
  buildUniformSegmentDurations,
  createUniformSceneSegments,
  planSceneSegmentsWithAi,
  requestAssistantSceneAutomation,
} from './scene-auto-segment';
import { roundScriptSeconds, type ScriptTaskPolicy } from './script-task-queue';
import type { useScriptScenePicker } from './useScriptScenePicker';
export interface ScriptWorkspacePanelsProps {
  readonly projectId: string;
  readonly storyId: string;
  readonly picker: ReturnType<typeof useScriptScenePicker>;
  readonly onOpenTaskPlanner?: () => void;
  readonly onOpenWritingDesk?: () => void;
}
export function ScriptWorkspacePanels({
  projectId: _projectId,
  storyId,
  picker,
  onOpenTaskPlanner,
  onOpenWritingDesk,
}: ScriptWorkspacePanelsProps): React.ReactElement {
  const { store, state, platform, change, taskQueue, setActiveScriptSceneMeta } = usePrompt();
  const feedback = useOptionalFeedback();
  const {
    segPrefs,
    effectiveMaxCap,
    documents,
    selectedId,
    setSelectedId,
    current,
    error,
    scenes,
    headingId,
    setHeadingId,
    selectedScene,
    matchedUnit,
    actTitle,
    portfolio,
    loadPortfolio,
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
  const previewRef = useRef<HTMLDivElement>(null);
  const lastSyncKeyRef = useRef<string>('');
  const lastEmittedRef = useRef<{
    scriptId?: string;
    headingId?: string;
    segmentScope?: string;
  }>({});
  const isBusy = state.busy || taskQueue.state.running;
  const draftDirection =
    state.draft?.input.kind === 'SCRIPT' ? (state.draft.input.direction ?? '') : '';
  const [localDirection, setLocalDirection] = useState(draftDirection);
  const lastDraftDirectionRef = useRef(draftDirection);
  const [aiSegmenting, setAiSegmenting] = useState(false);
  const [segError, setSegError] = useState<string | null>(null);
  const defaultBatchCount = parsedEstimatedSeconds
    ? String(Math.max(1, Math.min(180, Math.round(parsedEstimatedSeconds / 15))))
    : '10';
  const [batchCount, setBatchCount] = useState(defaultBatchCount);
  const [batchSeconds, setBatchSeconds] = useState('15');
  useEffect(() => {
    setSegError(null);
    setBatchCount(
      parsedEstimatedSeconds
        ? String(Math.max(1, Math.min(180, Math.round(parsedEstimatedSeconds / 15))))
        : '10',
    );
  }, [headingId, parsedEstimatedSeconds]);
  useEffect(() => {
    if (!isBusy && draftDirection !== lastDraftDirectionRef.current) {
      lastDraftDirectionRef.current = draftDirection;
      setLocalDirection(draftDirection);
    }
  }, [draftDirection, isBusy]);
  useEffect(() => {
    if (previewRef.current) previewRef.current.scrollTop = 0;
  }, [headingId, selectedId]);
  useEffect(() => {
    if (isBusy) return;
    const draft = state.draft;
    if (!draft || draft.input.kind !== 'SCRIPT') return;
    const incomingScript = draft.selection.scriptId;
    if (
      incomingScript &&
      incomingScript !== lastEmittedRef.current.scriptId &&
      incomingScript !== selectedId &&
      documents?.some((doc) => doc.id === incomingScript)
    ) {
      lastEmittedRef.current.scriptId = incomingScript;
      setSelectedId(incomingScript);
    }
    const incomingHeading = draft.input.sceneHeadingBlockId;
    if (
      incomingHeading &&
      incomingHeading !== lastEmittedRef.current.headingId &&
      incomingHeading !== headingId &&
      scenes.some((scene) => scene.headingBlockId === incomingHeading)
    ) {
      lastEmittedRef.current.headingId = incomingHeading;
      setHeadingId(incomingHeading);
    }
    const incomingSegScope = draft.input.portfolioSegmentIds?.length
      ? draft.input.portfolioSegmentIds.length > 1
        ? `${draft.input.portfolioSegmentIds[0]}..${draft.input.portfolioSegmentIds.at(-1)}`
        : (draft.input.portfolioSegmentIds[0] ?? '')
      : (draft.input.portfolioSegmentId ?? '');
    const incomingSegParts = incomingSegScope ? incomingSegScope.split('..') : [];
    if (
      incomingSegScope !== (lastEmittedRef.current.segmentScope ?? '') &&
      incomingSegScope !== segmentScope &&
      (incomingSegScope === '' ||
        incomingSegParts.every((id) => existingUnitSegments.some((seg) => seg.id === id)))
    ) {
      lastEmittedRef.current.segmentScope = incomingSegScope;
      setSegmentScope(incomingSegScope);
    }
  }, [
    documents,
    existingUnitSegments,
    headingId,
    isBusy,
    scenes,
    segmentScope,
    selectedId,
    setHeadingId,
    setSegmentScope,
    setSelectedId,
    state.draft,
  ]);
  const activePolicy: ScriptTaskPolicy =
    selectedSegments.length > 0
      ? 'reuse'
      : existingUnitSegments.length > 0
        ? existingChoice
        : 'smart';
  useEffect(() => {
    if (!selectedScene || !selectedId) {
      setActiveScriptSceneMeta(null);
      return;
    }
    const rangeSumSeconds =
      selectedSegments.length > 0
        ? roundScriptSeconds(selectedSegments.reduce((sum, seg) => sum + seg.seconds, 0))
        : undefined;
    setActiveScriptSceneMeta({
      storyId,
      scriptId: selectedId,
      scriptTitle: current?.document.title ?? '',
      sceneHeadingBlockId: selectedScene.headingBlockId,
      sceneTitle: selectedScene.title,
      ...(actTitle ? { actTitle } : {}),
      ...(selectedScene.sceneId ? { sceneId: selectedScene.sceneId } : {}),
      ...(matchedUnit && (matchedUnit.kind === 'SCENE' || matchedUnit.kind === 'EPISODE')
        ? { portfolioUnit: { id: matchedUnit.id, kind: matchedUnit.kind } }
        : {}),
      ...(selectedSegments.length > 1
        ? {
            portfolioSegmentIds: selectedSegments.map((seg) => seg.id),
            portfolioSegmentStartOrder: selectedSegments[0]?.order,
            portfolioSegmentEndOrder: selectedSegments.at(-1)?.order,
            ...(rangeSumSeconds !== undefined ? { portfolioSegmentSeconds: rangeSumSeconds } : {}),
          }
        : selectedSegment
          ? {
              portfolioSegmentId: selectedSegment.id,
              portfolioSegmentOrder: selectedSegment.order,
              portfolioSegmentSeconds: selectedSegment.seconds,
            }
          : {}),
      estimatedSeconds: parsedEstimatedSeconds,
      policy: activePolicy,
      direction: localDirection.trim(),
    });
  }, [
    actTitle,
    activePolicy,
    current?.document.title,
    localDirection,
    matchedUnit,
    parsedEstimatedSeconds,
    selectedId,
    selectedScene,
    selectedSegment,
    selectedSegments,
    setActiveScriptSceneMeta,
    storyId,
  ]);
  useEffect(() => () => setActiveScriptSceneMeta(null), [setActiveScriptSceneMeta]);
  const syncKey = selectedScene
    ? JSON.stringify({
        storyId,
        selectedId,
        headingId: selectedScene.headingBlockId,
        unitId: matchedUnit?.id ?? '',
        segmentScope,
        existingChoice:
          canResumeBreakpoint || existingChoice !== 'resume' ? existingChoice : 'reuse',
        canResumeBreakpoint,
        parsedEstimatedSeconds: parsedEstimatedSeconds ?? null,
        effectiveMaxCap,
        segmentationMode: segPrefs.segmentationMode,
      })
    : '';
  useEffect(() => {
    if (!syncKey) return;
    if (isBusy) {
      lastSyncKeyRef.current = syncKey;
      return;
    }
    if (syncKey === lastSyncKeyRef.current) return;
    const next = buildSceneDraft();
    if (!next) return;
    lastSyncKeyRef.current = syncKey;
    const emittedScope =
      next.input.kind === 'SCRIPT'
        ? next.input.portfolioSegmentIds?.length
          ? `${next.input.portfolioSegmentIds[0]}..${next.input.portfolioSegmentIds.at(-1)}`
          : next.input.portfolioSegmentId
        : undefined;
    lastEmittedRef.current = {
      scriptId: next.selection.scriptId,
      headingId: next.input.kind === 'SCRIPT' ? next.input.sceneHeadingBlockId : undefined,
      segmentScope: emittedScope,
    };
    change(next);
  }, [buildSceneDraft, change, isBusy, syncKey]);
  const draft = state.draft;
  const readOnly = state.project?.readOnly === true;
  const disabled = readOnly;
  const smartSegOn = draft?.controls.smartSegmentation === true;
  const targetUnitId = matchedUnit?.id ?? selectedScene?.sceneId ?? '';
  const targetUnitKind: 'SCENE' | 'EPISODE' = matchedUnit?.kind === 'EPISODE' ? 'EPISODE' : 'SCENE';
  const blocked = draft
    ? promptGenerationBlockedReason(state, draft, {
        scriptSceneHasTimeline: existingUnitSegments.length > 0,
      })
    : null;
  const isShortDramaTrack = platform === 'SHORT_DRAMA';
  const performableEstimate = selectedScene
    ? estimatePerformableSceneSeconds(selectedScene, {
        workKind: platform,
        storedEstimatedDurationSeconds: parsedEstimatedSeconds,
      })
    : null;
  const activeCapPreset = snapSegmentCapPreset(effectiveMaxCap);
  const parsedBatchPlan = (() => {
    const count = Number(batchCount);
    const per = Number(batchSeconds);
    if (!Number.isInteger(count) || count < 1 || count > 180) return null;
    if (!Number.isFinite(per) || per < 3 || per > 30) return null;
    try {
      return buildUniformSegmentDurations(count, per);
    } catch {
      return null;
    }
  })();
  const handleAiAutoSegment = async (): Promise<void> => {
    if (!state.project || !selectedScene || !targetUnitId || disabled || isBusy || aiSegmenting) {
      return;
    }
    setAiSegmenting(true);
    setSegError(null);
    try {
      const res = await planSceneSegmentsWithAi({
        projectId: _projectId,
        sessionId: state.project.sessionId,
        storyId,
        divisionId: targetUnitId,
        divisionKind: targetUnitKind,
        scriptId: selectedId,
        headingBlockId: selectedScene.headingBlockId,
        targetDurationSeconds: parsedEstimatedSeconds,
        ...(state.planningModelId ? { planningModelId: state.planningModelId } : {}),
        maxSegmentSeconds: activeCapPreset,
        minSegmentSeconds: 3,
        portfolio,
      });
      await loadPortfolio();
      if (res.skippedReason) {
        setSegError(res.skippedReason);
        feedback?.toast(res.skippedReason);
      } else {
        feedback?.toast(
          `AI 自动分段完成：共 ${res.segmentCount} 段（合计 ${res.totalSeconds} 秒）`,
        );
      }
    } catch (reason: unknown) {
      const msg =
        reason instanceof Error && /[\u4e00-\u9fff]/.test(reason.message)
          ? reason.message
          : describeIpcError(reason);
      setSegError(msg);
      feedback?.toast(msg);
    } finally {
      setAiSegmenting(false);
    }
  };
  const handleBatchCreateSegments = async (): Promise<void> => {
    if (!state.project || !targetUnitId || disabled || isBusy || aiSegmenting) return;
    setAiSegmenting(true);
    setSegError(null);
    try {
      const res = await createUniformSceneSegments({
        projectId: _projectId,
        sessionId: state.project.sessionId,
        workId: storyId,
        actOrEpisodeId: targetUnitId,
        segmentCount: Number(batchCount),
        segmentDurationSeconds: Number(batchSeconds),
      });
      await loadPortfolio();
      feedback?.toast(
        `已创建 ${res.count} 段（每段 ${res.perSeconds} 秒，总计 ${res.totalSeconds} 秒）`,
      );
    } catch (reason: unknown) {
      const msg =
        reason instanceof Error && /[\u4e00-\u9fff]/.test(reason.message)
          ? reason.message
          : describeIpcError(reason);
      setSegError(msg);
      feedback?.toast(msg);
    } finally {
      setAiSegmenting(false);
    }
  };
  const handleAssistantAutomation = (): void => {
    if (!selectedScene || !targetUnitId || disabled || aiSegmenting) return;
    const workTitle = state.sources?.stories.find((item) => item.id === storyId)?.label;
    requestAssistantSceneAutomation({
      projectId: _projectId,
      workId: storyId,
      divisionId: targetUnitId,
      sceneTitle: selectedScene.title,
      ...(workTitle ? { workTitle } : {}),
      mode: 'segment-and-generate',
    });
  };
  return (
    <>
      <section
        className="panel script-scene-panel"
        data-od-id="script-scene-panel"
        aria-label="剧本与场次"
      >
        <div className="panel-h">
          <div className="row-flex" style={{ gap: 8, minWidth: 0 }}>
            <h2 style={{ fontSize: 15 }}>剧本与场次</h2>
            {matchedUnit && (
              <span className="muted" style={{ fontSize: 12 }}>
                已匹配作品集{matchedUnit.kind === 'EPISODE' ? '集' : '场'}
              </span>
            )}
          </div>
          {onOpenTaskPlanner && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="btn-plan-batch-tasks"
              disabled={readOnly || (documents?.length ?? 0) === 0}
              title={
                readOnly
                  ? '当前项目以只读方式打开，不能制定任务。'
                  : (documents?.length ?? 0) === 0
                    ? '请先在写作台创建剧本后再制定任务。'
                    : '批量选择场次加入待生成队列'
              }
              onClick={onOpenTaskPlanner}
            >
              <Icon name="list" size={14} />
              制定任务
            </button>
          )}
        </div>
        <div className="script-scene-body">
          {documents && documents.length > 1 && (
            <label className="script-prompt-scene-picker" htmlFor="prompt-script-doc">
              <span className="script-picker-label">剧本</span>
              <AppSelect
                id="prompt-script-doc"
                ariaLabel="选择剧本"
                disabled={disabled}
                value={selectedId}
                maxMenuWidth={440}
                options={documents.map((doc) => ({
                  value: doc.id,
                  label: doc.title,
                }))}
                onChange={(nextDocId) => {
                  setSegmentScope('');
                  setSelectedId(nextDocId);
                }}
              />
            </label>
          )}
          {current && scenes.length > 0 && (
            <label className="script-prompt-scene-picker" htmlFor="prompt-script-scene">
              <span className="script-picker-label">场次</span>
              <AppSelect
                id="prompt-script-scene"
                ariaLabel="选择场次"
                disabled={disabled}
                value={headingId}
                maxMenuWidth={440}
                options={scenes.map((scene) => ({
                  value: scene.headingBlockId,
                  label: scene.title,
                }))}
                onChange={(nextHeadingId) => {
                  setSegmentScope('');
                  setHeadingId(nextHeadingId);
                }}
              />
            </label>
          )}
          {selectedScene && existingUnitSegments.length > 0 && (
            <div className="script-prompt-scene-picker">
              <span className="script-picker-label">生成范围</span>
              <SegmentScopeRangeDropdown
                id="prompt-script-seg-scope"
                ariaLabel="生成范围"
                dataOdId="script-segment-scope"
                disabled={disabled}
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
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {canResumeBreakpoint && (
                  <label className="pf-behavior-check">
                    <input
                      type="radio"
                      name="script-existing-policy"
                      data-od-id="script-existing-resume"
                      disabled={disabled}
                      checked={existingChoice === 'resume'}
                      onChange={() => selectExistingChoice('resume')}
                    />
                    <span>
                      从断点继续（保留 {filledPromptCount} 段，补齐剩余 {missingPromptCount} 段）
                    </span>
                  </label>
                )}
                <label className="pf-behavior-check">
                  <input
                    type="radio"
                    name="script-existing-policy"
                    data-od-id="script-existing-reuse"
                    disabled={disabled}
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
                    disabled={disabled}
                    checked={existingChoice === 'overwrite'}
                    onChange={() => selectExistingChoice('overwrite')}
                  />
                  <span>覆盖重新分段（自动备份快照）</span>
                </label>
              </div>
            </div>
          )}
          {selectedScene && existingUnitSegments.length === 0 && (
            <div
              className={`script-no-timeline-card${smartSegOn ? ' is-smart' : ''}`}
              data-od-id="script-no-timeline-card"
            >
              {!targetUnitId ? (
                smartSegOn ? (
                  <div className="script-no-timeline-copy">
                    <strong>已开启「智能分段」全自动流程</strong>
                    <span>
                      点击下方「生成整场提示词」将由 AI
                      自动规划段数与时长并生成提示词（关联作品集场次后也可预设时间线）。
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="script-no-timeline-copy">
                      <strong>当前剧本场次尚未与作品集大纲场次关联</strong>
                      <span>
                        请先在写作台同步/保存场次结构后再创建分段，或直接开启「智能分段」由 AI
                        全自动完成。
                      </span>
                    </div>
                    <div className="script-no-timeline-actions">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        data-od-id="script-btn-enable-smart-seg"
                        disabled={disabled || isBusy || aiSegmenting}
                        onClick={() => store.setControls({ smartSegmentation: true })}
                      >
                        开启智能分段自动化
                      </button>
                    </div>
                  </>
                )
              ) : smartSegOn ? (
                <>
                  <div className="script-no-timeline-copy">
                    <strong>
                      {isShortDramaTrack
                        ? '已开启「智能分段」（短剧台 · 单集基准约 3 分钟 / 150–210s）'
                        : '已开启「智能分段」（电影台 · 按单场独立定长）'}
                    </strong>
                    <span>
                      点击下方「生成整场提示词」将按 3–{activeCapPreset}s
                      剧情节拍长短错落分段并连续生成提示词
                      {performableEstimate ? `（纯表演估算约 ${performableEstimate} 秒）` : ''}。
                    </span>
                  </div>
                  <div
                    className="row-flex"
                    style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}
                  >
                    <span className="muted" style={{ fontSize: 12 }}>
                      单镜上限
                    </span>
                    <div className="seg" role="group" aria-label="单镜时长上限">
                      {SEGMENT_MAX_CAP_PRESETS.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          disabled={disabled || isBusy || aiSegmenting}
                          aria-pressed={activeCapPreset === sec}
                          onClick={() =>
                            writePromptSegmentationPrefs({
                              maxSegmentSecondsMode: 'custom',
                              customMaxSegmentSeconds: sec,
                            })
                          }
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="script-no-timeline-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id="script-btn-assistant-auto"
                      disabled={disabled || isBusy || aiSegmenting}
                      onClick={handleAssistantAutomation}
                    >
                      <Icon name="prompt" size={13} />
                      交给 AI 助手全自动执行
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id="script-btn-ai-auto-segment"
                      disabled={disabled || isBusy || aiSegmenting}
                      onClick={() => void handleAiAutoSegment()}
                    >
                      {aiSegmenting ? 'AI 分段中…' : 'AI 预分段'}
                    </button>
                  </div>
                  <details className="script-batch-disclosure">
                    <summary>手动一键自主创建分段</summary>
                    <form
                      className="script-batch-create-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void handleBatchCreateSegments();
                      }}
                    >
                      <label className="script-batch-field">
                        <span>段数</span>
                        <input
                          type="number"
                          className="input"
                          aria-label="一键创建段数"
                          min={1}
                          max={180}
                          step={1}
                          disabled={disabled || isBusy || aiSegmenting}
                          value={batchCount}
                          onChange={(event) => {
                            setBatchCount(event.target.value);
                            setSegError(null);
                          }}
                        />
                      </label>
                      <label className="script-batch-field">
                        <span>每段</span>
                        <input
                          type="number"
                          className="input"
                          aria-label="每段秒数"
                          min={3}
                          max={30}
                          step={0.5}
                          disabled={disabled || isBusy || aiSegmenting}
                          value={batchSeconds}
                          onChange={(event) => {
                            setBatchSeconds(event.target.value);
                            setSegError(null);
                          }}
                        />
                        <span>秒</span>
                      </label>
                      <button
                        type="submit"
                        className="btn btn-secondary sm"
                        data-od-id="script-btn-batch-create"
                        disabled={disabled || isBusy || aiSegmenting || !parsedBatchPlan}
                      >
                        一键创建
                      </button>
                    </form>
                  </details>
                </>
              ) : (
                <>
                  <div className="script-no-timeline-copy">
                    <strong>
                      本场尚未创建作品集时间线（
                      {isShortDramaTrack ? '短剧台 · 单集基准 150–210s' : '电影台 · 单场独立规划'}）
                    </strong>
                    <span>
                      按 3–{activeCapPreset}s 长短错落分段
                      {performableEstimate ? `（纯表演估算约 ${performableEstimate} 秒）` : ''}
                      ；当前已关闭「智能分段」，需先分段再生成提示词。
                    </span>
                  </div>
                  <div
                    className="row-flex"
                    style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}
                  >
                    <span className="muted" style={{ fontSize: 12 }}>
                      单镜上限
                    </span>
                    <div className="seg" role="group" aria-label="单镜时长上限">
                      {SEGMENT_MAX_CAP_PRESETS.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          disabled={disabled || isBusy || aiSegmenting}
                          aria-pressed={activeCapPreset === sec}
                          onClick={() =>
                            writePromptSegmentationPrefs({
                              maxSegmentSecondsMode: 'custom',
                              customMaxSegmentSeconds: sec,
                            })
                          }
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="script-no-timeline-actions">
                    <button
                      type="button"
                      className="btn btn-primary sm"
                      data-od-id="script-btn-ai-auto-segment"
                      disabled={disabled || isBusy || aiSegmenting}
                      onClick={() => void handleAiAutoSegment()}
                    >
                      <Icon name="prompt" size={13} />
                      {aiSegmenting ? 'AI 分段中…' : 'AI 自动分段'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id="script-btn-enable-smart-seg"
                      disabled={disabled || isBusy || aiSegmenting}
                      onClick={() => store.setControls({ smartSegmentation: true })}
                    >
                      开启智能分段自动化
                    </button>
                  </div>
                  <form
                    className="script-batch-create-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleBatchCreateSegments();
                    }}
                  >
                    <span className="script-batch-label">一键自主创建</span>
                    <label className="script-batch-field">
                      <span>段数</span>
                      <input
                        type="number"
                        className="input"
                        aria-label="一键创建段数"
                        min={1}
                        max={180}
                        step={1}
                        disabled={disabled || isBusy || aiSegmenting}
                        value={batchCount}
                        onChange={(event) => {
                          setBatchCount(event.target.value);
                          setSegError(null);
                        }}
                      />
                    </label>
                    <label className="script-batch-field">
                      <span>每段</span>
                      <input
                        type="number"
                        className="input"
                        aria-label="每段秒数"
                        min={3}
                        max={30}
                        step={0.5}
                        disabled={disabled || isBusy || aiSegmenting}
                        value={batchSeconds}
                        onChange={(event) => {
                          setBatchSeconds(event.target.value);
                          setSegError(null);
                        }}
                      />
                      <span>秒</span>
                    </label>
                    <button
                      type="submit"
                      className="btn btn-secondary sm"
                      data-od-id="script-btn-batch-create"
                      disabled={disabled || isBusy || aiSegmenting || !parsedBatchPlan}
                    >
                      一键创建
                    </button>
                    {parsedBatchPlan && (
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        共 {parsedBatchPlan.totalSeconds}s
                      </span>
                    )}
                  </form>
                </>
              )}
              {segError && (
                <p
                  className="script-no-timeline-error"
                  role="alert"
                  data-od-id="script-no-timeline-error"
                >
                  {segError}
                </p>
              )}
            </div>
          )}
          {blocked && selectedScene && (
            <p className="muted" style={{ fontSize: 12, margin: 0 }} role="status">
              提示：{blocked}
            </p>
          )}
        </div>
      </section>
      <section
        className="panel script-preview-panel"
        data-od-id="script-preview-panel"
        aria-label="剧本预览区"
      >
        <div className="panel-h">
          <h2 style={{ fontSize: 15, flex: 'none' }}>剧本预览</h2>
          {selectedScene && (
            <span className="script-preview-scene-title" title={selectedScene.title}>
              {selectedScene.title}
            </span>
          )}
        </div>
        <div className="script-preview-body">
          {error ? (
            <p role="alert">{error}</p>
          ) : documents?.length === 0 ? (
            <div className="script-empty-state" data-od-id="script-empty-state">
              <span className="script-empty-ico" aria-hidden="true">
                <Icon name="write" size={22} />
              </span>
              <p className="script-empty-title" role="status">
                暂无剧本
              </p>
              <p className="script-empty-sub">
                在写作台创建并保存剧本后，这里会自动显示可生成的场次。
              </p>
              {onOpenWritingDesk && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="btn-goto-writing-desk"
                  onClick={onOpenWritingDesk}
                >
                  <Icon name="write" size={14} />
                  前往写作台
                </button>
              )}
            </div>
          ) : current && !selectedScene ? (
            <p className="muted" role="status">
              暂无可生成的场次
            </p>
          ) : current && selectedScene ? (
            <div
              key={`${selectedId}:${headingId}`}
              ref={previewRef}
              className="script-rich-preview"
              data-od-id="script-rich-preview"
              aria-label="剧本预览"
              role="region"
              tabIndex={0}
            >
              {(selectedScene.blocks?.length
                ? selectedScene.blocks
                : selectedScene.text.split('\n').map((line, i) => ({
                    id: `line-${i}`,
                    index: i,
                    type: i === 0 ? 'SCENE_HEADING' : 'ACTION',
                    text: line,
                  }))
              ).map((block) => {
                const badgeLabel =
                  block.type === 'SCENE_HEADING'
                    ? '场景'
                    : block.type === 'CHARACTER'
                      ? '角色'
                      : block.type === 'DIALOGUE'
                        ? '对白'
                        : block.type === 'PARENTHETICAL'
                          ? '神态'
                          : block.type === 'SHOT'
                            ? '镜头'
                            : block.type === 'TRANSITION'
                              ? '转场'
                              : block.type === 'NOTE'
                                ? '备注'
                                : null;
                return (
                  <div key={block.id} className="script-preview-block" data-block-type={block.type}>
                    {badgeLabel && (
                      <span className="script-preview-tag" aria-hidden="true">
                        {badgeLabel}
                      </span>
                    )}
                    <span className="script-preview-block-text">{block.text}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted" role="status">
              载入中…
            </p>
          )}
        </div>
        <div className="script-direction-box">
          <label className="muted" htmlFor="script-direction-input" style={{ fontSize: 12 }}>
            导演补充要求（可选）
          </label>
          <textarea
            id="script-direction-input"
            className="textarea script-direction-input"
            aria-label="导演补充要求"
            placeholder="可补充节奏、景别、光影或表演风格要求（不改动上方剧本原文）…"
            rows={2}
            disabled={disabled || isBusy}
            value={localDirection}
            onChange={(event) => {
              const nextText = event.target.value;
              setLocalDirection(nextText);
              if (isBusy) return;
              const currentDraft = store.getState().draft ?? state.draft;
              if (!currentDraft) return;
              lastDraftDirectionRef.current = nextText;
              if (currentDraft.input.kind === 'SCRIPT') {
                change({
                  ...currentDraft,
                  input: { ...currentDraft.input, direction: nextText },
                });
              } else {
                const built = buildSceneDraft(nextText);
                if (built) change(built);
              }
            }}
          />
        </div>
      </section>
    </>
  );
}
