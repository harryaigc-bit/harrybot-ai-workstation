import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PortfolioLoadView,
  PromptModelOptions,
  PromptWorkspaceDraft,
  PromptWorkspaceView,
  ScriptDocumentFullResponse,
} from '@hairuibo/ipc-contracts';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { promptScriptScenes, type PromptScriptScene } from '@hairuibo/prompt-domain';
import {
  ANTIGRAVITY_PLANNING_MODEL_ID,
} from '../../shared/prompt-planning';
import { readAntigravityPlanningModel } from '../settings/settings-preferences';
import { Dialog } from '../shell/Dialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { emitStructureChanged } from '../shell/structure-events';
import { defaultMaxSegmentSecondsForModel, modelDisplayLabel } from './prompt-model';
import { restorePromptPlanningModelId } from './scene-auto-segment';
import { matchScriptSceneToPortfolioUnit } from './script-scene-match';

export interface WorkSegmentPlannerDialogProps {
  projectId: string;
  storyId: string;
  workTitle?: string;
  sessionId?: string;
  onClose: () => void;
  onSynced?: () => void;
}

interface EditableSegRow {
  key: string;
  seconds: string;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatSec(seconds: number): string {
  const rounded = round1(seconds);
  if (rounded >= 60) {
    const mins = Math.floor(rounded / 60);
    const rem = round1(rounded - mins * 60);
    return rem > 0 ? `${mins}分${rem}秒（${rounded}秒）` : `${mins}分钟（${rounded}秒）`;
  }
  return `${rounded}秒`;
}

/** Pre-plans an entire work's uneven Story-Beat segments & total duration before generating prompts. */
export function WorkSegmentPlannerDialog({
  projectId,
  storyId,
  workTitle,
  sessionId: sessionIdProp,
  onClose,
  onSynced,
}: WorkSegmentPlannerDialogProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const [sessionId, setSessionId] = useState(sessionIdProp ?? '');
  const [scriptDoc, setScriptDoc] = useState<ScriptDocumentFullResponse | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioLoadView | null>(null);
  const [workspaceView, setWorkspaceView] = useState<PromptWorkspaceView | null>(null);
  const [models, setModels] = useState<PromptModelOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [maxSegmentSecondsText, setMaxSegmentSecondsText] = useState('15');
  const [durationDrafts, setDurationDrafts] = useState<Record<string, string>>({});
  const [planningSceneId, setPlanningSceneId] = useState<string | null>(null);
  const [savingSceneId, setSavingSceneId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    activeTitle: string;
  } | null>(null);
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [editingRows, setEditingRows] = useState<EditableSegRow[]>([]);
  const cancelBatchRef = useRef(false);

  const loadPortfolio = useCallback(
    async (sid: string): Promise<PortfolioLoadView | null> => {
      if (typeof window.hairuiboAPI.portfolio?.LOAD !== 'function') return null;
      const loaded = await window.hairuiboAPI.portfolio.LOAD({
        projectId,
        sessionId: sid,
        revision: 0,
        requestId: crypto.randomUUID(),
      });
      setPortfolio(loaded);
      return loaded;
    },
    [projectId],
  );

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        let activeSid = sessionIdProp ?? '';
        if (!activeSid && typeof window.hairuiboAPI.getCurrentProjectContext === 'function') {
          const ctx = await window.hairuiboAPI.getCurrentProjectContext();
          if (ctx?.sessionId) activeSid = ctx.sessionId;
        }
        if (alive && activeSid) setSessionId(activeSid);

        const [docsRes, portRes, viewRes, modelsRes] = await Promise.all([
          window.hairuiboAPI.listScriptDocuments({ projectId, storyId }),
          activeSid && typeof window.hairuiboAPI.portfolio?.LOAD === 'function'
            ? window.hairuiboAPI.portfolio.LOAD({
                projectId,
                sessionId: activeSid,
                revision: 0,
                requestId: crypto.randomUUID(),
              })
            : Promise.resolve(null),
          activeSid && typeof window.hairuiboAPI.promptWorkspace?.LOAD === 'function'
            ? window.hairuiboAPI.promptWorkspace.LOAD({
                projectId,
                sessionId: activeSid,
                revision: 0,
                requestId: crypto.randomUUID(),
              })
            : Promise.resolve(null),
          activeSid && typeof window.hairuiboAPI.promptWorkspace?.MODEL_OPTIONS === 'function'
            ? window.hairuiboAPI.promptWorkspace.MODEL_OPTIONS({
                projectId,
                sessionId: activeSid,
                revision: 0,
                requestId: crypto.randomUUID(),
              })
            : Promise.resolve(null),
        ]);
        if (!alive) return;
        setPortfolio(portRes);
        setWorkspaceView(viewRes);
        setModels(modelsRes);

        const targetModel = viewRes?.state.configuration.targetModel ?? 'minimax_h3';
        setMaxSegmentSecondsText(
          String(defaultMaxSegmentSecondsForModel(targetModel, modelsRes)),
        );

        const records = docsRes.records.filter(
          (item) =>
            item.projectId === projectId && item.storyId === storyId && item.status === 'ACTIVE',
        );
        const chosenDoc = records.find((item) => item.documentType === 'MAIN') ?? records[0];
        if (chosenDoc) {
          const fullDoc = await window.hairuiboAPI.getScriptDocument({
            projectId,
            documentId: chosenDoc.id,
          });
          if (!alive) return;
          setScriptDoc(fullDoc);
          const parsedScenes = promptScriptScenes(fullDoc.blocks);
          const initialDrafts: Record<string, string> = {};
          for (const sc of parsedScenes) {
            const unit = matchScriptSceneToPortfolioUnit(sc, storyId, portRes);
            const fallbackEst = unit
              ? portRes?.sources.divisions.find((d) => d.id === unit.id)?.scene
                  ?.estimatedDurationSeconds
              : null;
            const est = sc.estimatedDurationSeconds ?? fallbackEst ?? null;
            if (typeof est === 'number' && Number.isFinite(est) && est > 0) {
              initialDrafts[sc.headingBlockId] = String(est);
            }
          }
          setDurationDrafts(initialDrafts);
        }
      } catch (err: unknown) {
        if (alive) setError(describeIpcError(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      cancelBatchRef.current = true;
    };
  }, [projectId, storyId, sessionIdProp]);

  const targetModel = workspaceView?.state.configuration.targetModel ?? 'minimax_h3';
  const modelDefaultCap = defaultMaxSegmentSecondsForModel(targetModel, models);
  const modelLabel = modelDisplayLabel(targetModel);
  const planningModelId = useMemo(
    () => restorePromptPlanningModelId(projectId, models),
    [projectId, models],
  );

  const parsedMaxCap = useMemo(() => {
    const parsed = Number(maxSegmentSecondsText);
    if (!Number.isFinite(parsed) || parsed < 5 || parsed > 30) {
      return { value: modelDefaultCap, error: '单段上限需在 5～30 秒之间' as string | null };
    }
    return { value: Math.round(parsed), error: null as string | null };
  }, [maxSegmentSecondsText, modelDefaultCap]);

  const scenes: readonly PromptScriptScene[] = useMemo(
    () => (scriptDoc ? promptScriptScenes(scriptDoc.blocks) : []),
    [scriptDoc],
  );

  const sceneRows = useMemo(() => {
    const prod = portfolio?.production?.state;
    return scenes.map((scene) => {
      const matchedUnit = matchScriptSceneToPortfolioUnit(scene, storyId, portfolio);
      const unitSegments =
        prod && matchedUnit
          ? prod.segments
              .filter((seg) => seg.actOrEpisodeId === matchedUnit.id && seg.state === 'ACTIVE')
              .sort((a, b) => a.order - b.order)
          : [];
      const isProtected = Boolean(
        prod &&
          unitSegments.some(
            (seg) =>
              Boolean(seg.adoptedPromptBindingId) ||
              portfolioSegmentAssetIds(prod, seg.id).length > 0,
          ),
      );
      const unitTotalSeconds = round1(
        unitSegments.reduce((sum, seg) => sum + seg.durationSeconds, 0),
      );
      const rawDraft = durationDrafts[scene.headingBlockId] ?? '';
      const numDraft = Number(rawDraft);
      const targetSec =
        rawDraft.trim() !== '' && Number.isFinite(numDraft) && numDraft >= 5
          ? round1(numDraft)
          : null;
      const needsPlan = Boolean(
        !isProtected &&
          matchedUnit &&
          (unitSegments.length === 0 ||
            (targetSec !== null && Math.abs(unitTotalSeconds - targetSec) >= 0.5)),
      );
      return {
        scene,
        matchedUnit,
        unitSegments,
        isProtected,
        unitTotalSeconds,
        targetSec,
        needsPlan,
      };
    });
  }, [scenes, portfolio, storyId, durationDrafts]);

  const workTotals = useMemo(() => {
    const prod = portfolio?.production?.state;
    const activeDivIds = new Set(
      (prod?.divisions ?? [])
        .filter((d) => d.workId === storyId && !d.detachedAt && (d.kind === 'SCENE' || d.kind === 'EPISODE'))
        .map((d) => d.id),
    );
    const activeSegs = (prod?.segments ?? []).filter(
      (seg) => seg.state === 'ACTIVE' && activeDivIds.has(seg.actOrEpisodeId),
    );
    const totalSegments = activeSegs.length;
    const totalDuration = round1(activeSegs.reduce((sum, seg) => sum + seg.durationSeconds, 0));
    const segmentedScenes = sceneRows.filter((row) => row.unitSegments.length > 0).length;
    const estimatedTotal = round1(
      sceneRows.reduce((sum, row) => sum + (row.targetSec ?? 0), 0),
    );
    return { totalSegments, totalDuration, segmentedScenes, estimatedTotal };
  }, [portfolio?.production?.state, storyId, sceneRows]);

  const buildScenePlanDraft = (row: (typeof sceneRows)[number]): PromptWorkspaceDraft | null => {
    if (!workspaceView || !scriptDoc) return null;
    const base = workspaceView.state;
    const selection = {
      ...base.selection,
      storyId,
      scriptId: scriptDoc.document.id,
    };
    delete selection.sceneId;
    delete selection.locationId;
    delete selection.anchorIds;
    delete selection.blockingPresetIds;
    if (row.matchedUnit?.kind === 'SCENE') {
      selection.sceneId = row.matchedUnit.id;
    } else if (row.scene.sceneId) {
      selection.sceneId = row.scene.sceneId;
    }
    const controls = {
      ...base.controls,
      maxSegmentSeconds: parsedMaxCap.value,
    };
    delete controls.segmentPlan;
    delete controls.smartSegmentation;
    if (row.targetSec !== null) {
      controls.targetDuration = row.targetSec;
    } else {
      delete controls.targetDuration;
    }
    return {
      configuration: base.configuration,
      selection,
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: row.scene.headingBlockId,
        ...(row.matchedUnit &&
        (row.matchedUnit.kind === 'SCENE' || row.matchedUnit.kind === 'EPISODE')
          ? { portfolioUnit: { id: row.matchedUnit.id, kind: row.matchedUnit.kind } }
          : {}),
        direction: '',
      },
      controls,
      assetSelections: base.assetSelections ?? [],
      materialPlacements: base.materialPlacements ?? [],
    };
  };

  const runPlanForScene = async (row: (typeof sceneRows)[number]): Promise<void> => {
    if (!sessionId || !planningModelId || parsedMaxCap.error) return;
    const draft = buildScenePlanDraft(row);
    if (!draft) return;
    const response = await window.hairuiboAPI.promptWorkspace.PLAN_SEGMENTS({
      projectId,
      sessionId,
      revision: workspaceView?.revision ?? 0,
      requestId: crypto.randomUUID(),
      draft,
      planningModelProfileId: planningModelId,
      ...(planningModelId === ANTIGRAVITY_PLANNING_MODEL_ID
        ? { antigravityModelId: readAntigravityPlanningModel() }
        : {}),
      maxSegmentSeconds: parsedMaxCap.value,
      syncToPortfolio: true,
    });
    if (response.syncedPortfolio?.skippedReason) {
      feedback?.toast(`${row.scene.title}：${response.syncedPortfolio.skippedReason}`);
    }
    await loadPortfolio(sessionId);
    emitStructureChanged({ projectId, storyId, source: 'prompts' });
    onSynced?.();
  };

  const handlePlanOne = async (row: (typeof sceneRows)[number]): Promise<void> => {
    if (planningSceneId || batchProgress || savingSceneId) return;
    setPlanningSceneId(row.scene.headingBlockId);
    setError(null);
    try {
      await runPlanForScene(row);
    } catch (err: unknown) {
      const msg = describeIpcError(err);
      setError(msg);
      feedback?.toast(msg);
    } finally {
      setPlanningSceneId(null);
    }
  };

  const handlePlanAll = async (): Promise<void> => {
    if (planningSceneId || batchProgress || savingSceneId || parsedMaxCap.error || !planningModelId) {
      return;
    }
    const queue = sceneRows.filter((row) => row.needsPlan);
    if (queue.length === 0) {
      feedback?.toast('所有可规划场次已完成分段。');
      return;
    }
    cancelBatchRef.current = false;
    setError(null);
    try {
      for (const [idx, row] of queue.entries()) {
        if (cancelBatchRef.current) break;
        setBatchProgress({
          current: idx + 1,
          total: queue.length,
          activeTitle: row.scene.title,
        });
        await runPlanForScene(row);
      }
      if (!cancelBatchRef.current) {
        feedback?.toast(`已完成 ${queue.length} 个场次的剧情分段并写入作品集。`);
      }
    } catch (err: unknown) {
      const msg = describeIpcError(err);
      setError(msg);
      feedback?.toast(msg);
    } finally {
      setBatchProgress(null);
    }
  };

  const openInlineEditor = (row: (typeof sceneRows)[number]): void => {
    if (editingSceneId === row.scene.headingBlockId) {
      setEditingSceneId(null);
      return;
    }
    setEditingSceneId(row.scene.headingBlockId);
    setEditingRows(
      row.unitSegments.length > 0
        ? row.unitSegments.map((seg) => ({
            key: seg.id,
            seconds: String(round1(seg.durationSeconds)),
          }))
        : [{ key: crypto.randomUUID(), seconds: String(row.targetSec ?? 12) }],
    );
  };

  const validEditingDurations = useMemo(() => {
    if (!editingSceneId || editingRows.length === 0) return null;
    const out: number[] = [];
    for (const item of editingRows) {
      const sec = Number(item.seconds);
      if (!Number.isFinite(sec) || sec < 5 || sec > 30) return null;
      out.push(round1(sec));
    }
    return out;
  }, [editingSceneId, editingRows]);

  const handleSaveManualRows = async (row: (typeof sceneRows)[number]): Promise<void> => {
    if (
      !row.matchedUnit ||
      !portfolio?.production ||
      !sessionId ||
      !validEditingDurations ||
      savingSceneId
    ) {
      return;
    }
    setSavingSceneId(row.scene.headingBlockId);
    setError(null);
    try {
      const total = round1(validEditingDurations.reduce((sum, s) => sum + s, 0));
      const maxSeg = Math.min(
        30,
        Math.max(parsedMaxCap.value, ...validEditingDurations.map((s) => Math.ceil(s))),
      );
      await window.hairuiboAPI.portfolio.MUTATE({
        projectId,
        sessionId,
        revision: portfolio.production.revision,
        requestId: crypto.randomUUID(),
        command: {
          action: 'align-scene-duration',
          workId: storyId,
          actOrEpisodeId: row.matchedUnit.id,
          targetDurationSeconds: total,
          maxSegmentSeconds: maxSeg,
          replaceEmptySegments: true,
          segmentDurations: validEditingDurations,
        },
      });
      await loadPortfolio(sessionId);
      emitStructureChanged({ projectId, storyId, source: 'prompts' });
      onSynced?.();
      setEditingSceneId(null);
      feedback?.toast(`已更新「${row.scene.title}」分段（${validEditingDurations.length} 段 · ${total} 秒）。`);
    } catch (err: unknown) {
      const msg = describeIpcError(err);
      setError(msg);
      feedback?.toast(msg);
    } finally {
      setSavingSceneId(null);
    }
  };

  const pendingCount = sceneRows.filter((row) => row.needsPlan).length;
  const busy = Boolean(planningSceneId || batchProgress || savingSceneId);

  return (
    <Dialog
      title={workTitle ? `规划作品分段 · ${workTitle}` : '规划作品分段'}
      wide
      dataOdId="work-segment-planner-dialog"
      boxClass="work-seg-dialog"
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ fontSize: 12, marginRight: 'auto' }}>
            分段结果将直接写入作品集各场时间线，后续在「剧本转提示词」选场即可直接复用
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            完成并关闭
          </button>
        </>
      }
    >
      <div className="work-seg-summary" data-od-id="work-segment-summary">
        <div className="work-seg-stats">
          <span className="tag" data-od-id="work-total-scenes">
            共 {scenes.length} 场 · 已分段 {workTotals.segmentedScenes}/{scenes.length} 场
          </span>
          <span className="tag" data-od-id="work-total-segments">
            全作品总段数：{workTotals.totalSegments} 段
          </span>
          <span className="tag" data-od-id="work-total-duration">
            全作品总时长：{formatSec(workTotals.totalDuration)}
            {workTotals.estimatedTotal > 0 ? ` / 剧本预计 ${formatSec(workTotals.estimatedTotal)}` : ''}
          </span>
        </div>

        <div className="work-seg-toolbar">
          <label className="script-duration-input" htmlFor="work-seg-max-cap">
            <span>单段上限（秒）</span>
            <input
              id="work-seg-max-cap"
              type="number"
              className="input"
              aria-label="全作品单段上限（秒）"
              min={5}
              max={30}
              step={1}
              disabled={busy}
              value={maxSegmentSecondsText}
              onChange={(event) => setMaxSegmentSecondsText(event.target.value)}
            />
          </label>
          <span className="tag">
            当前模型：{modelLabel}（默认 {modelDefaultCap}s）
          </span>
          {batchProgress ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-od-id="work-plan-stop-btn"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
            >
              停止（第 {batchProgress.current}/{batchProgress.total} 场：{batchProgress.activeTitle}）
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-od-id="work-plan-all-btn"
              disabled={
                loading ||
                busy ||
                pendingCount === 0 ||
                !planningModelId ||
                parsedMaxCap.error !== null
              }
              title={!planningModelId ? '请先在提示词工作区或总设置中配置可用规划模型' : undefined}
              onClick={() => void handlePlanAll()}
            >
              按剧情规划全部未分段场次（{pendingCount} 场）
            </button>
          )}
        </div>
        {parsedMaxCap.error && (
          <p className="muted" style={{ margin: 0, color: 'var(--danger)', fontSize: 12 }}>
            {parsedMaxCap.error}
          </p>
        )}
        {!loading && !planningModelId && (
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            尚未检测到可用的规划模型，请先配置提示词 API 后再使用「按剧情分段」（也可先手动点击「微调分段」设置时长）。
          </p>
        )}
      </div>

      {error && (
        <p role="alert" style={{ margin: 0, fontSize: 12.5 }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="muted" role="status">
          正在读取全作品场次与时间线状态…
        </p>
      ) : scenes.length === 0 ? (
        <p className="muted" role="status">
          当前剧本暂无可用场次。
        </p>
      ) : (
        <div className="work-seg-list" data-od-id="work-segment-scene-list">
          {sceneRows.map((row) => {
            const isPlanningThis =
              planningSceneId === row.scene.headingBlockId ||
              batchProgress?.activeTitle === row.scene.title;
            const isEditingThis = editingSceneId === row.scene.headingBlockId;
            const durationsPreview =
              row.unitSegments.length > 0
                ? row.unitSegments
                    .slice(0, 6)
                    .map((s) => `${round1(s.durationSeconds)}s`)
                    .join(' / ') + (row.unitSegments.length > 6 ? ' …' : '')
                : '';
            return (
              <div
                key={row.scene.headingBlockId}
                className="work-seg-row-card"
                data-od-id="work-plan-scene-row"
              >
                <div className="work-seg-row-main">
                  <div className="work-seg-scene-title">
                    <strong>{row.scene.title}</strong>
                    <span
                      className={`work-seg-pill ${
                        row.isProtected || (row.unitSegments.length > 0 && !row.needsPlan)
                          ? 'is-ok'
                          : 'is-warn'
                      }`}
                    >
                      {row.isProtected
                        ? `已制作 · ${row.unitSegments.length}段 · ${row.unitTotalSeconds}s（保护中）`
                        : row.unitSegments.length > 0
                          ? `已建 ${row.unitSegments.length}段 · ${row.unitTotalSeconds}s（${durationsPreview}）`
                          : !row.matchedUnit
                            ? '作品集未同步此场'
                            : '待分段'}
                    </span>
                  </div>
                  <div className="work-seg-row-controls">
                    <label className="work-seg-dur-input">
                      <span>预计</span>
                      <input
                        type="number"
                        className="input"
                        aria-label={`${row.scene.title}预计时长（秒）`}
                        min={5}
                        step={0.5}
                        disabled={row.isProtected || busy}
                        value={durationDrafts[row.scene.headingBlockId] ?? ''}
                        onChange={(event) => {
                          const val = event.target.value;
                          setDurationDrafts((prev) => ({
                            ...prev,
                            [row.scene.headingBlockId]: val,
                          }));
                        }}
                      />
                      <span>秒</span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      data-od-id="work-plan-scene-btn"
                      disabled={
                        row.isProtected ||
                        !row.matchedUnit ||
                        busy ||
                        !planningModelId ||
                        parsedMaxCap.error !== null
                      }
                      onClick={() => void handlePlanOne(row)}
                    >
                      {isPlanningThis
                        ? '规划中…'
                        : row.unitSegments.length > 0
                          ? '重新按剧情分段'
                          : '按剧情分段'}
                    </button>
                    {row.matchedUnit && !row.isProtected && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        data-od-id="work-edit-scene-btn"
                        disabled={busy}
                        onClick={() => openInlineEditor(row)}
                      >
                        {isEditingThis ? '收起微调' : '微调分段'}
                      </button>
                    )}
                  </div>
                </div>

                {isEditingThis && (
                  <div className="work-seg-editor" data-od-id="work-seg-inline-editor">
                    <div className="work-seg-editor-rows">
                      {editingRows.map((seg, sIdx) => {
                        const secNum = Number(seg.seconds);
                        const canSplit = Number.isFinite(secNum) && secNum >= 10;
                        return (
                          <div key={seg.key} className="work-seg-editor-row">
                            <span className="script-seg-idx">第 {sIdx + 1} 段</span>
                            <input
                              type="number"
                              className="input script-seg-sec"
                              aria-label={`编辑第${sIdx + 1}段时长（秒）`}
                              min={5}
                              max={30}
                              step={0.5}
                              value={seg.seconds}
                              onChange={(event) => {
                                const val = event.target.value;
                                setEditingRows((prev) =>
                                  prev.map((r, idx) => (idx === sIdx ? { ...r, seconds: val } : r)),
                                );
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={!canSplit}
                              onClick={() => {
                                const first = Math.max(5, Math.floor(secNum / 2));
                                const second = round1(secNum - first);
                                if (second < 5) return;
                                setEditingRows((prev) => [
                                  ...prev.slice(0, sIdx),
                                  { key: crypto.randomUUID(), seconds: String(first) },
                                  { key: crypto.randomUUID(), seconds: String(second) },
                                  ...prev.slice(sIdx + 1),
                                ]);
                              }}
                            >
                              拆分
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={editingRows.length <= 1}
                              onClick={() =>
                                setEditingRows((prev) => prev.filter((_, idx) => idx !== sIdx))
                              }
                            >
                              删除
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="work-seg-editor-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setEditingRows((prev) => [
                            ...prev,
                            { key: crypto.randomUUID(), seconds: '10' },
                          ])
                        }
                      >
                        + 新增一段
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        data-od-id="work-save-scene-btn"
                        disabled={!validEditingDurations || savingSceneId !== null}
                        onClick={() => void handleSaveManualRows(row)}
                      >
                        {savingSceneId === row.scene.headingBlockId ? '保存中…' : '保存本场分段'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
