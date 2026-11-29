/**
 * U3 of the 提示词: the platform title, Focus Mode switch between 文字创作 and 剧本转提示词,
 * reference materials / script scene selector, creative brief / script preview, control bar, and output area.
 * Also receives one-shot targets handed off from Portfolio.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { useApiSettings } from '../api-settings/ApiSettingsProvider';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { ModuleSlotProps } from '../shell/shell-types';
import { ControlBar } from './ControlBar';
import { CreativeBrief } from './CreativeBrief';
import { OutputPanel } from './OutputPanel';
import { PLATFORMS, platformOf } from './prompt-model';
import {
  consumePromptTargetHandoff,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
  requestPortfolioTargetHandoff,
} from './prompt-handoff';
import { usePrompt } from './PromptProvider';
import { ReferenceMaterials } from './ReferenceMaterials';
import { matchScriptSceneToPortfolioUnit } from './script-scene-match';
import {
  scriptTaskDedupeKey,
  type ScriptTaskDraftInput,
} from './script-task-queue';
import { ScriptTaskQueuePanel } from './ScriptTaskQueuePanel';
import { ScriptWorkSplitDialog } from './ScriptWorkSplitDialog';
import { ScriptWorkspacePanels } from './ScriptWorkspacePanels';
import { useScriptScenePicker } from './useScriptScenePicker';
import './prompt-design.css';

export function PromptU3({ subRoute, active, navigate }: ModuleSlotProps): React.ReactElement {
  const { state, platform, switchPlatform, store, change, taskQueue } = usePrompt();
  const { prompt: promptApi } = useApiSettings();
  const { toast } = useFeedback();
  const info = PLATFORMS[platform];
  const focusedStory = state.draft?.selection.storyId
    ? state.sources?.stories.find((story) => story.id === state.draft?.selection.storyId)
    : undefined;
  const focused =
    focusedStory && (!focusedStory.category || focusedStory.category === platform)
      ? focusedStory.label
      : undefined;
  const seenApi = useRef(promptApi);
  useEffect(() => {
    if (seenApi.current === promptApi) return;
    seenApi.current = promptApi;
    void store.refreshModels();
  }, [promptApi, store]);

  const projectId = state.project?.projectId ?? '';
  const sessionId = state.project?.sessionId ?? '';
  const hasDraft = state.draft !== null;

  // Apply cross-module handoffs (e.g. Portfolio -> regenerate scene or single segment in PromptU3).
  useEffect(() => {
    if (!active || !projectId || !hasDraft) return;
    const handoff = consumePromptTargetHandoff(projectId);
    if (!handoff) return;

    let alive = true;
    void (async () => {
      try {
        const currentDraft = store.getState().draft;
        if (!currentDraft) return;
        const portfolioLoad =
          typeof window.hairuiboAPI.portfolio?.LOAD === 'function'
            ? await window.hairuiboAPI.portfolio
                .LOAD({
                  projectId,
                  sessionId,
                  revision: 0,
                  requestId: crypto.randomUUID(),
                })
                .catch(() => null)
            : null;
        if (!alive) return;

        const targetWork = portfolioLoad?.production?.state.works.find(
          (work) => work.id === handoff.workId,
        );
        if (targetWork && targetWork.kind !== platformOf(currentDraft)) {
          switchPlatform(targetWork.kind);
        }

        if ((store.getState().draft?.selection.storyId ?? '') !== handoff.workId) {
          await store.chooseStory(handoff.workId);
        }
        if (!alive) return;

        let matchedScriptId: string | undefined;
        let matchedHeadingId: string | undefined;
        const docList = await window.hairuiboAPI
          .listScriptDocuments({ projectId, storyId: handoff.workId })
          .catch(() => null);
        const docs =
          docList?.records.filter(
            (doc) =>
              doc.projectId === projectId &&
              doc.storyId === handoff.workId &&
              doc.status === 'ACTIVE',
          ) ?? [];
        const pickedDoc = docs.find((doc) => doc.documentType === 'MAIN') ?? docs[0];
        if (pickedDoc) {
          matchedScriptId = pickedDoc.id;
          const fullDoc = await window.hairuiboAPI
            .getScriptDocument({ projectId, documentId: pickedDoc.id })
            .catch(() => null);
          if (fullDoc) {
            const parsedScenes = promptScriptScenes(fullDoc.blocks);
            const matched =
              parsedScenes.find(
                (scene) =>
                  matchScriptSceneToPortfolioUnit(scene, handoff.workId, portfolioLoad)?.id ===
                  handoff.divisionId,
              ) ?? parsedScenes[0];
            matchedHeadingId = matched?.headingBlockId;
          }
        }
        if (!alive) return;

        const latestDraft = store.getState().draft;
        if (!latestDraft) return;
        const targetSeg = portfolioLoad?.production?.state.segments.find(
          (seg) => seg.id === handoff.segmentId && seg.state === 'ACTIVE',
        );
        const nextControls = { ...latestDraft.controls };
        delete nextControls.segmentPlan;
        delete nextControls.overwriteExistingSegments;
        if (handoff.startSmartSegmentation && !targetSeg) nextControls.smartSegmentation = true;
        if (targetSeg) {
          delete nextControls.smartSegmentation;
          nextControls.targetDuration = Math.max(5, Math.round(targetSeg.durationSeconds * 10) / 10);
        } else {
          delete nextControls.targetDuration;
        }

        const selection = {
          ...latestDraft.selection,
          storyId: handoff.workId,
          ...(matchedScriptId ? { scriptId: matchedScriptId } : {}),
          ...(handoff.divisionKind === 'SCENE' ? { sceneId: handoff.divisionId } : {}),
        };
        change({
          ...latestDraft,
          configuration: {
            ...latestDraft.configuration,
            ...(targetWork ? { creativeProfile: targetWork.kind } : {}),
          },
          selection,
          controls: nextControls,
          input: {
            kind: 'SCRIPT',
            ...(matchedHeadingId ? { sceneHeadingBlockId: matchedHeadingId } : {}),
            portfolioUnit: { id: handoff.divisionId, kind: handoff.divisionKind },
            ...(targetSeg ? { portfolioSegmentId: targetSeg.id } : {}),
            direction: latestDraft.input.kind === 'SCRIPT' ? (latestDraft.input.direction ?? '') : '',
          },
        });
        if (handoff.startSmartSegmentation && matchedHeadingId) setPlannerOpen(true);
        toast(
          targetSeg
            ? `已定位到第 ${targetSeg.order + 1} 段（${targetSeg.durationSeconds}秒），可直接修改创作需求并点击「生成提示词」`
            : handoff.startSmartSegmentation
              ? '已选择智能分段，请核对场次与分段计划。'
              : '已定位到所选场次，可继续准备提示词。',
        );
      } catch {
        /* Best-effort cross-module handoff. */
      }
    })();

    return () => {
      alive = false;
    };
  }, [active, subRoute, projectId, sessionId, hasDraft, store, switchPlatform, change, toast]);

  useEffect(() => {
    if (
      !state.busy &&
      !taskQueue.state.running &&
      focusedStory?.category &&
      focusedStory.category !== platform
    ) {
      void store.chooseStory('');
    }
  }, [focusedStory?.category, platform, state.busy, store, taskQueue.state.running]);

  const [inlineRefreshTick, setInlineRefreshTick] = useState(0);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [controlDialog, setControlDialog] = useState<'settings' | 'api' | null>(null);
  const savedTextBriefRef = useRef('');

  useEffect(() => {
    const bump = (): void => setInlineRefreshTick((n) => n + 1);
    window.addEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, bump);
    return () => window.removeEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, bump);
  }, []);

  useEffect(() => {
    const draft = state.draft;
    if (!draft) return;
    if (draft.input.kind === 'NATURAL_LANGUAGE') {
      savedTextBriefRef.current = draft.input.text;
      return;
    }
    if (!draft.selection.storyId) {
      const selection = { ...draft.selection };
      delete selection.scriptId;
      delete selection.sceneId;
      const controls = { ...draft.controls };
      delete controls.overwriteExistingSegments;
      delete controls.resumeFromBreakpoint;
      delete controls.segmentPlan;
      change({
        ...draft,
        selection,
        controls,
        input: { kind: 'NATURAL_LANGUAGE', text: savedTextBriefRef.current },
      });
    }
  }, [change, state.draft]);

  const hasFocusStory = Boolean(
    state.project &&
      state.draft?.selection.storyId &&
      (!focusedStory?.category || focusedStory.category === platform),
  );
  const isScriptMode = Boolean(hasFocusStory && state.draft?.input.kind === 'SCRIPT');
  const autoImportPortfolio = state.draft?.controls.autoImportPortfolio !== false;
  const showTaskQueue = isScriptMode && autoImportPortfolio;
  const modeDisabled = state.busy || taskQueue.state.running || state.project?.readOnly === true;
  const scriptStoryId = state.draft?.selection.storyId ?? '';
  const scriptPicker = useScriptScenePicker({
    projectId,
    storyId: scriptStoryId,
    refreshTick: inlineRefreshTick,
    enabled: Boolean(isScriptMode && projectId && scriptStoryId),
    prefetch: Boolean(hasFocusStory && projectId && scriptStoryId),
  });

  const pendingTaskKeys = useMemo(
    () =>
      new Set(
        taskQueue.state.tasks
          .filter((item) => item.status === 'pending' || item.status === 'running')
          .map((item) => scriptTaskDedupeKey(item)),
      ),
    [taskQueue.state.tasks],
  );

  useEffect(() => {
    if (!showTaskQueue) setPlannerOpen(false);
  }, [showTaskQueue]);

  const handleEnqueueCurrentScene = (): void => {
    if (
      scriptPicker.selectedScene &&
      scriptPicker.existingUnitSegments.length === 0 &&
      state.draft?.controls.smartSegmentation !== true
    ) {
      toast('当前场次尚未创建作品集时间线，请先分段或开启「智能分段」。');
      return;
    }
    const res = taskQueue.enqueueCurrentScene();
    if (res.addedCount > 0) {
      toast(`已加入待生成：${res.sceneTitle ?? '当前场次'}`);
    } else if (res.skippedCount > 0) {
      toast('当前场次已在待生成列表中');
    } else {
      toast('请先在上方选择场次');
    }
  };

  const handleSplitConfirm = (
    items: readonly ScriptTaskDraftInput[],
    startImmediately: boolean,
  ): void => {
    const res = taskQueue.enqueue(items);
    if (res.addedCount > 0) {
      toast(
        res.skippedCount > 0
          ? `已加入 ${res.addedCount} 个任务到「待生成」（跳过 ${res.skippedCount} 个已在队列中的场次）`
          : `已加入 ${res.addedCount} 个任务到「待生成」`,
      );
    } else if (res.skippedCount > 0) {
      toast('所选场次均已在「待生成」列表中');
    }
    if (startImmediately && !taskQueue.state.running && !state.busy) {
      void taskQueue.start().catch((error: unknown) => toast(describeIpcError(error)));
    }
  };

  const switchToTextMode = (): void => {
    const draft = store.getState().draft ?? state.draft;
    if (!draft || draft.input.kind === 'NATURAL_LANGUAGE') return;
    const selection = { ...draft.selection };
    delete selection.scriptId;
    delete selection.sceneId;
    const controls = { ...draft.controls };
    delete controls.overwriteExistingSegments;
    delete controls.resumeFromBreakpoint;
    delete controls.segmentPlan;
    change({
      ...draft,
      selection,
      controls,
      input: { kind: 'NATURAL_LANGUAGE', text: savedTextBriefRef.current },
    });
  };

  const switchToScriptMode = (): void => {
    const draft = store.getState().draft ?? state.draft;
    if (!draft || draft.input.kind === 'SCRIPT') return;
    if (draft.input.kind === 'NATURAL_LANGUAGE') {
      savedTextBriefRef.current = draft.input.text;
    }
    change({
      ...draft,
      input: { kind: 'SCRIPT', direction: '' },
    });
  };

  return (
    <>
      <div className="u3-top pw-u3-top">
        <div className="row-flex prompt-title-row">
          <h1 style={{ fontSize: 17 }}>{info.label}</h1>
          {focused && (
            <span
              className="focus-chip"
              data-od-id="focus-indicator"
              title={`专注作品：${focused}`}
            >
              <Icon name="film" size={12} />
              <span>专注：{focused}</span>
            </span>
          )}
          <span className="tag">默认画幅 {info.ratio}</span>
        </div>
        {hasFocusStory && (
          <div
            className="prompt-mode-switch"
            data-od-id="prompt-mode-switch"
            role="group"
            aria-label="创作模式切换"
          >
            <button
              type="button"
              className={`prompt-mode-btn${!isScriptMode ? ' active' : ''}`}
              data-od-id="prompt-mode-text"
              aria-pressed={!isScriptMode}
              disabled={modeDisabled}
              onClick={switchToTextMode}
            >
              文字创作
            </button>
            <button
              type="button"
              className={`prompt-mode-btn${isScriptMode ? ' active' : ''}`}
              data-od-id="prompt-mode-script"
              aria-pressed={isScriptMode}
              disabled={modeDisabled}
              onClick={switchToScriptMode}
            >
              剧本转提示词
            </button>
          </div>
        )}
        {state.project?.readOnly === true && <span className="muted">项目以只读方式打开。</span>}
      </div>
      {state.draft === null ? (
        <div className="u3-body pw-body">
          <div className="col">
            <p className="lead" role={state.error ? 'alert' : 'status'}>
              {state.error ?? '正在载入提示词工作区……'}
            </p>
          </div>
        </div>
      ) : (
        <div className={`u3-body fill pw-body${showTaskQueue ? ' is-focus-script-layout' : ''}`}>
          {isScriptMode && state.project && state.draft.selection.storyId ? (
            <>
              <div
                className={`top is-script-mode${showTaskQueue ? ' is-focus-script-grid' : ''}`}
              >
                <ScriptWorkspacePanels
                  key={`${state.project.projectId}:${state.draft.selection.storyId}:${platform}`}
                  projectId={state.project.projectId}
                  storyId={state.draft.selection.storyId}
                  picker={scriptPicker}
                  onOpenWritingDesk={() => navigate('writing')}
                  {...(showTaskQueue ? { onOpenTaskPlanner: () => setPlannerOpen(true) } : {})}
                />
                {showTaskQueue && (
                  <ScriptTaskQueuePanel
                    key={`queue:${state.project.projectId}:${state.draft.selection.storyId}:${platform}`}
                    picker={scriptPicker}
                    onOpenPortfolio={(target) => {
                      if (target) {
                        const sub = requestPortfolioTargetHandoff({
                          projectId,
                          workId: target.workId,
                          ...(target.divisionId ? { divisionId: target.divisionId } : {}),
                          ...(target.segmentId ? { segmentId: target.segmentId } : {}),
                        });
                        navigate('portfolio', sub);
                      } else {
                        navigate('portfolio');
                      }
                    }}
                  />
                )}
              </div>
              <ControlBar
                showTaskQueue={showTaskQueue}
                openDialog={controlDialog}
                onDialogChange={setControlDialog}
                scriptSceneHasTimeline={
                  !scriptPicker.selectedScene || scriptPicker.existingUnitSegments.length > 0
                }
                canEnqueueCurrentScene={
                  Boolean(scriptPicker.selectedScene) &&
                  (scriptPicker.existingUnitSegments.length > 0 ||
                    state.draft.controls.smartSegmentation === true)
                }
                onEnqueueCurrentScene={handleEnqueueCurrentScene}
              />
              {!showTaskQueue && <OutputPanel />}
            </>
          ) : (
            <>
              <OutputPanel />
              <ReferenceMaterials inComposer>
                <CreativeBrief inComposer />
                <ControlBar
                  inComposer
                  showTaskQueue={false}
                  openDialog={controlDialog}
                  onDialogChange={setControlDialog}
                  scriptSceneHasTimeline={true}
                  canEnqueueCurrentScene={false}
                  onEnqueueCurrentScene={handleEnqueueCurrentScene}
                />
              </ReferenceMaterials>
            </>
          )}
          {plannerOpen && showTaskQueue && state.project && state.draft.selection.storyId && (
            <ScriptWorkSplitDialog
              projectId={state.project.projectId}
              storyId={state.draft.selection.storyId}
              workTitle={focused ?? ''}
              documents={scriptPicker.documents}
              currentDoc={scriptPicker.current}
              portfolio={scriptPicker.portfolio}
              smartSegmentation={state.draft.controls.smartSegmentation === true}
              defaultDirection={
                state.draft.input.kind === 'SCRIPT' ? (state.draft.input.direction ?? '') : ''
              }
              pendingKeys={pendingTaskKeys}
              onConfirm={handleSplitConfirm}
              onClose={() => setPlannerOpen(false)}
            />
          )}
        </div>
      )}
    </>
  );
}
