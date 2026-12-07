import { useState } from 'react';
import type { CoverageAxisSide, CoverageSetupRole } from '@hairuibo/portfolio-domain';
import type {
  PortfolioApi,
  PromptCoveragePlanBeat,
  PromptCoveragePlanSetup,
  PromptWorkspaceApi,
} from '@hairuibo/ipc-contracts';
import { ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import { readAntigravityPlanningModel } from '../settings/settings-preferences';
import { Dialog } from '../shell/Dialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { usePrompt } from './PromptProvider';

export interface CoverageSheetDialogProps {
  readonly onClose: () => void;
}

function resolveApis(store: unknown): {
  promptWorkspace?: PromptWorkspaceApi;
  portfolio?: PortfolioApi;
} {
  const storeApi = (
    store as { api?: { promptWorkspace?: PromptWorkspaceApi; portfolio?: PortfolioApi } } | undefined
  )?.api;
  const globalApi = (
    globalThis as unknown as {
      hairuiboAPI?: { promptWorkspace?: PromptWorkspaceApi; portfolio?: PortfolioApi };
    }
  ).hairuiboAPI;
  return {
    promptWorkspace: storeApi?.promptWorkspace ?? globalApi?.promptWorkspace,
    portfolio: storeApi?.portfolio ?? globalApi?.portfolio,
  };
}

const ROLE_OPTIONS: readonly { value: CoverageSetupRole; label: string }[] = [
  { value: 'MASTER', label: 'Master 主全景' },
  { value: 'WIDE', label: 'Wide 广角全景' },
  { value: 'OTS', label: 'OTS 过肩反打' },
  { value: 'MCU', label: 'MCU 中近景' },
  { value: 'CU', label: 'CU 特写' },
  { value: 'INSERT', label: 'Insert 细节插入' },
  { value: 'REACTION', label: 'Reaction 反应镜头' },
  { value: 'CUSTOM', label: 'Custom 自定义' },
];

const AXIS_OPTIONS: readonly { value: '' | CoverageAxisSide; label: string }[] = [
  { value: '', label: '未指定' },
  { value: 'LEFT', label: '轴线左侧 (LEFT)' },
  { value: 'RIGHT', label: '轴线右侧 (RIGHT)' },
  { value: 'NEUTRAL', label: '中性骑轴 (NEUTRAL)' },
];

function createBlankSetup(durationSeconds: number, index: number): PromptCoveragePlanSetup {
  return {
    label: index === 0 ? 'A机 主全景 Master' : `B机 机位 ${index + 1}`,
    coverageRole: index === 0 ? 'MASTER' : 'OTS',
    cameraSlot: String.fromCharCode(65 + Math.min(index, 25)) + '机',
    lensMm: index === 0 ? 35 : 50,
    axisSide: 'LEFT',
    coverageStartOffsetSec: 0,
    coverageDurationSec: durationSeconds,
  };
}

function createBlankBeat(): PromptCoveragePlanBeat {
  return {
    durationSeconds: 8,
    reason: '戏剧节拍 1',
    setups: [createBlankSetup(8, 0), createBlankSetup(8, 1)],
  };
}

export function CoverageSheetDialog({ onClose }: CoverageSheetDialogProps): React.ReactElement {
  const { store, state } = usePrompt();
  const feedback = useOptionalFeedback();
  const toast = (msg: string) => {
    feedback?.toast(msg);
  };

  const draft = state.draft;
  const project = state.project;
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [maxSetupSeconds, setMaxSetupSeconds] = useState<number>(10);
  const [beats, setBeats] = useState<PromptCoveragePlanBeat[]>(() => [createBlankBeat()]);

  const busy = planning || applying || project?.readOnly === true;

  const updateSetup = (
    beatIndex: number,
    setupIndex: number,
    patch: Partial<PromptCoveragePlanSetup>,
  ): void => {
    setBeats((prev) =>
      prev.map((beat, bi) =>
        bi !== beatIndex
          ? beat
          : {
              ...beat,
              setups: beat.setups.map((setup, si) =>
                si !== setupIndex ? setup : { ...setup, ...patch },
              ),
            },
      ),
    );
  };

  const addSetup = (beatIndex: number): void => {
    setBeats((prev) =>
      prev.map((beat, bi) =>
        bi !== beatIndex
          ? beat
          : {
              ...beat,
              setups: [...beat.setups, createBlankSetup(beat.durationSeconds, beat.setups.length)],
            },
      ),
    );
  };

  const removeSetup = (beatIndex: number, setupIndex: number): void => {
    setBeats((prev) =>
      prev.map((beat, bi) =>
        bi !== beatIndex || beat.setups.length <= 1
          ? beat
          : {
              ...beat,
              setups: beat.setups.filter((_, si) => si !== setupIndex),
            },
      ),
    );
  };

  const handlePlanCoverage = async (): Promise<void> => {
    if (!project || !draft || planning) return;
    const { promptWorkspace: promptApi } = resolveApis(store);
    if (!promptApi?.PLAN_COVERAGE) {
      toast('当前版本未接入多机位拆表接口');
      return;
    }
    setPlanning(true);
    try {
      const antigravityModelId =
        state.planningModelId === ANTIGRAVITY_PLANNING_MODEL_ID
          ? readAntigravityPlanningModel()
          : undefined;
      const plan = await promptApi.PLAN_COVERAGE({
        projectId: project.projectId,
        sessionId: project.sessionId,
        requestId: crypto.randomUUID(),
        revision: state.view?.revision ?? 0,
        draft,
        planningModelProfileId: state.planningModelId,
        ...(antigravityModelId ? { antigravityModelId } : {}),
        ...(draft.controls.maxSegmentSeconds !== undefined
          ? { maxSegmentSeconds: draft.controls.maxSegmentSeconds }
          : {}),
        applyToPortfolio: false,
      });
      setMaxSetupSeconds(plan.maxSetupSeconds);
      if (plan.beats.length > 0) {
        setBeats(plan.beats.map((b) => ({ ...b, setups: [...b.setups] })));
      }
      toast(`已规划 ${plan.beats.length} 个节拍，共 ${plan.beats.reduce((n, b) => n + b.setups.length, 0)} 个机位`);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setPlanning(false);
    }
  };

  const handleApplyToPortfolio = async (): Promise<void> => {
    if (!project || !draft || applying || project.readOnly) return;
    const workId = draft.selection.storyId;
    const actOrEpisodeId =
      draft.input.kind === 'SCRIPT'
        ? (draft.input.portfolioUnit?.id ?? draft.selection.sceneId)
        : draft.selection.sceneId;
    if (!workId || !actOrEpisodeId) {
      toast('请先在剧本模式选定目标作品与场次后再写入多机位表');
      return;
    }
    const { portfolio: portfolioApi } = resolveApis(store);
    if (!portfolioApi) {
      toast('作品集接口暂不可用');
      return;
    }
    setApplying(true);
    try {
      const loaded = await portfolioApi.LOAD({
        projectId: project.projectId,
        sessionId: project.sessionId,
        requestId: crypto.randomUUID(),
        revision: 0,
      });
      const rev = loaded.production?.revision ?? 0;
      await portfolioApi.MUTATE({
        projectId: project.projectId,
        sessionId: project.sessionId,
        requestId: crypto.randomUUID(),
        revision: rev,
        command: {
          action: 'apply-coverage-sheet',
          workId,
          actOrEpisodeId,
          reason: '多机位拆表（Coverage Sheet）写入',
          maxSegmentSeconds: maxSetupSeconds,
          beats: beats.map((beat) => ({
            ...(beat.sourceBeatId ? { sourceBeatId: beat.sourceBeatId } : {}),
            durationSeconds: beat.durationSeconds,
            ...(beat.characters ? { plannedCharacters: [...beat.characters] } : {}),
            ...(beat.scenes ? { plannedScenes: [...beat.scenes] } : {}),
            ...(beat.props ? { plannedProps: [...beat.props] } : {}),
            setups: beat.setups.map((setup) => ({
              label: setup.label.trim() || '机位',
              coverageRole: setup.coverageRole,
              ...(setup.cameraSlot?.trim() ? { cameraSlot: setup.cameraSlot.trim() } : {}),
              ...(setup.blockingCameraSetupId
                ? { blockingCameraSetupId: setup.blockingCameraSetupId }
                : {}),
              ...(setup.lensMm !== undefined ? { lensMm: setup.lensMm } : {}),
              ...(setup.axisSide ? { axisSide: setup.axisSide } : {}),
              coverageStartOffsetSec: setup.coverageStartOffsetSec,
              coverageDurationSec: setup.coverageDurationSec,
              ...(setup.notes?.trim() ? { notes: setup.notes.trim() } : {}),
            })),
          })),
        },
      });
      toast('已将多机位拆表写入作品集分场');
      onClose();
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog
      title="多机位实拍拆表（Coverage Sheet）"
      lead="为电影台分场规划 Beat 节拍与多机位机位设置（遵守模型单段时长上限：Veo 3.1 ≤ 8s、Omni fl2v ≤ 10s、Kling 3.0 ≤ 10s）。"
      wide
      busy={planning || applying}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={planning || applying}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !draft}
            onClick={() => void handlePlanCoverage()}
          >
            {planning ? 'AI 规划中…' : 'AI 规划多机位表'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !draft || beats.length === 0}
            onClick={() => void handleApplyToPortfolio()}
          >
            {applying ? '写入中…' : '写入作品集多机位表'}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12, maxHeight: '60vh', overflowY: 'auto' }}>
        {beats.map((beat, beatIdx) => (
          <div
            key={`beat-${beatIdx}`}
            style={{
              border: '1px solid var(--line, #d8d4cb)',
              borderRadius: 8,
              padding: 10,
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong>Beat #{beatIdx + 1}</strong>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                <span>时长(s)</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={60}
                  style={{ width: 68 }}
                  value={beat.durationSeconds}
                  disabled={busy}
                  onChange={(e) => {
                    const val = Math.max(1, Number(e.target.value) || 8);
                    setBeats((prev) =>
                      prev.map((item, idx) =>
                        idx !== beatIdx ? item : { ...item, durationSeconds: val },
                      ),
                    );
                  }}
                />
              </label>
              <span style={{ fontSize: 12, color: 'var(--muted, #6f6a61)', flex: 1 }}>
                {beat.reason}
              </span>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={busy}
                onClick={() => addSetup(beatIdx)}
              >
                + 添加机位
              </button>
            </div>

            {beat.setups.map((setup, setupIdx) => (
              <div
                key={`setup-${beatIdx}-${setupIdx}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.3fr 1fr 0.7fr 0.7fr 1fr 0.7fr 0.7fr auto',
                  gap: 6,
                  alignItems: 'center',
                }}
              >
                <input
                  className="input"
                  aria-label={`Beat ${beatIdx + 1} 机位 ${setupIdx + 1} 名称`}
                  value={setup.label}
                  disabled={busy}
                  onChange={(e) => updateSetup(beatIdx, setupIdx, { label: e.target.value })}
                />
                <select
                  className="input"
                  aria-label="机位功能"
                  value={setup.coverageRole}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetup(beatIdx, setupIdx, {
                      coverageRole: e.target.value as CoverageSetupRole,
                    })
                  }
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  aria-label="机位槽位"
                  placeholder="A机"
                  value={setup.cameraSlot ?? ''}
                  disabled={busy}
                  onChange={(e) => updateSetup(beatIdx, setupIdx, { cameraSlot: e.target.value })}
                />
                <input
                  className="input"
                  type="number"
                  min={12}
                  max={300}
                  aria-label="焦段mm"
                  value={setup.lensMm ?? 35}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetup(beatIdx, setupIdx, {
                      lensMm: Math.min(300, Math.max(12, Number(e.target.value) || 35)),
                    })
                  }
                />
                <select
                  className="input"
                  aria-label="轴线侧"
                  value={setup.axisSide ?? ''}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetup(beatIdx, setupIdx, {
                      axisSide: (e.target.value || undefined) as CoverageAxisSide | undefined,
                    })
                  }
                >
                  {AXIS_OPTIONS.map((opt) => (
                    <option key={opt.value || 'unset'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step={0.5}
                  aria-label="起点偏移s"
                  title="起点偏移 (s)"
                  value={setup.coverageStartOffsetSec}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetup(beatIdx, setupIdx, {
                      coverageStartOffsetSec: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
                <input
                  className="input"
                  type="number"
                  min={1}
                  step={0.5}
                  aria-label="覆盖时长s"
                  title="覆盖时长 (s)"
                  value={setup.coverageDurationSec}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetup(beatIdx, setupIdx, {
                      coverageDurationSec: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={busy || beat.setups.length <= 1}
                  onClick={() => removeSetup(beatIdx, setupIdx)}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
