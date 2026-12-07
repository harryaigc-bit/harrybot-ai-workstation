/**
 * 控制栏 (no visible labels, to keep the row short; the selects keep their accessible names): 视频模型 (the five models of the design; the real registry decides which can be chosen, the
 * others stay visible with their reason), 专业程度, 设置, 调用 API (the single Prompt API
 * configuration) and 生成提示词. Generation is offered only when a brief, an available planning model
 * and a compilable target model exist; otherwise the button says what is missing.
 */
import { useState } from 'react';
import { useAvoidZoneRef } from '../codex/assistant-dock';
import { PlanningSourceDialog } from './PlanningSourceDialog';
import { AppSelect } from '../shell/AppSelect';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { LEVELS, modelChoices } from './prompt-model';
import { usePrompt } from './PromptProvider';
import { PromptSettingsDialog } from './PromptSettingsDialog';
import { CoverageSheetDialog } from './CoverageSheetDialog';
import { isCliPlanning } from '../../shared/prompt-planning';
import { promptGenerationBlockedReason } from './generation-availability';

export interface ControlBarProps {
  readonly inComposer?: boolean;
  readonly showTaskQueue?: boolean;
  readonly onEnqueueCurrentScene?: () => void;
  readonly canEnqueueCurrentScene?: boolean;
  readonly scriptSceneHasTimeline?: boolean;
  readonly openDialog?: 'settings' | 'api' | null;
  readonly onDialogChange?: (dialog: 'settings' | 'api' | null) => void;
}

export function ControlBar({
  inComposer = false,
  showTaskQueue = false,
  onEnqueueCurrentScene,
  canEnqueueCurrentScene = false,
  scriptSceneHasTimeline,
  openDialog,
  onDialogChange,
}: ControlBarProps = {}): React.ReactElement | null {
  const { store, state, generate, taskQueue } = usePrompt();
  const { toast } = useFeedback();
  const [localDialog, setLocalDialog] = useState<'settings' | 'api' | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const avoidRef = useAvoidZoneRef('prompt-control-bar');
  const dialog = openDialog !== undefined ? openDialog : localDialog;
  const setDialog = onDialogChange ?? setLocalDialog;
  const draft = state.draft;
  if (draft === null) return null;
  const choices = modelChoices(state.models);
  const config = draft.configuration;
  const apiReady =
    state.models?.planning.some((model) => model.available && !isCliPlanning(model.id)) === true;
  const readOnly = state.project?.readOnly === true;
  const busy = state.busy || taskQueue.state.running;
  const reason = promptGenerationBlockedReason(state, draft, {
    ...(scriptSceneHasTimeline !== undefined ? { scriptSceneHasTimeline } : {}),
  });

  const chooseModel = (id: string): void => {
    const selected = state.models?.targets.find((item) => item.definition.id === id);
    if (!selected) return;
    const shouldRecommendEn =
      (selected.definition.id === 'veo_3_1' || selected.definition.id === 'google_omni_flash_1_2') &&
      !config.outputLanguages;
    store.configure({
      targetModel: selected.definition.id,
      modelVersion: selected.definition.version,
      outputMode:
        selected.definition.defaultOutputMode ??
        selected.definition.supportedOutputModes[0]?.id ??
        '',
      ...(shouldRecommendEn
        ? { outputLanguages: { final: 'en', dimensions: 'zh', emotion: 'zh' } }
        : {}),
    });
  };
  const apiState = isCliPlanning(state.planningModelId)
    ? state.models?.planning.some((m) => m.id === state.planningModelId && m.available)
      ? 'ok'
      : 'none'
    : apiReady
      ? 'ok'
      : 'none';

  const generateLabel =
    draft.input.kind === 'SCRIPT'
      ? draft.input.portfolioSegmentIds && draft.input.portfolioSegmentIds.length > 1
        ? '重新生成所选区间'
        : draft.input.portfolioSegmentId
          ? '重新生成所选段'
          : draft.controls.resumeFromBreakpoint
            ? '从断点继续生成'
            : '生成整场提示词'
      : '生成提示词';

  return (
    <section
      ref={avoidRef}
      className={`ctrl${inComposer ? ' is-in-composer' : ''}`}
      data-od-id="control-bar"
      aria-label="控制栏"
    >
      <div className="field" style={{ width: 144 }}>
        <AppSelect
          id="model"
          ariaLabel="视频模型"
          value={config.targetModel}
          disabled={busy || readOnly}
          preferSide={showTaskQueue || inComposer ? 'above' : 'auto'}
          maxMenuWidth={280}
          options={choices.map((choice) => ({
            value: choice.id,
            label: choice.label,
            ...(choice.enabled
              ? {}
              : {
                  hint: `不可用：${choice.reason ?? ''}`,
                  nativeLabel: `${choice.label}（不可用：${choice.reason ?? ''}）`,
                }),
            disabled: !choice.enabled,
            ...(choice.reason ? { title: choice.reason } : {}),
          }))}
          onChange={chooseModel}
        />
      </div>
      <div className="field" style={{ width: 112 }}>
        <AppSelect
          id="skill"
          ariaLabel="专业程度"
          value={config.professionalLevel}
          disabled={busy || readOnly}
          preferSide={showTaskQueue || inComposer ? 'above' : 'auto'}
          maxMenuWidth={200}
          options={LEVELS.map((level) => ({
            value: level.id,
            label: level.label,
          }))}
          onChange={(value) =>
            store.configure({
              professionalLevel: value as typeof config.professionalLevel,
            })
          }
        />
      </div>
      {config.creativeProfile !== 'SHORT_DRAMA' && (
        <div className="field" style={{ width: 108 }}>
          <AppSelect
            id="planning-mode"
            ariaLabel="规划模式"
            value={config.planningMode ?? 'LINEAR'}
            disabled={busy || readOnly}
            preferSide={showTaskQueue || inComposer ? 'above' : 'auto'}
            maxMenuWidth={180}
            options={[
              { value: 'LINEAR', label: '线性分段' },
              { value: 'COVERAGE', label: '多机位实拍' },
            ]}
            onChange={(value) =>
              store.configure({
                planningMode: value as 'LINEAR' | 'COVERAGE',
              })
            }
          />
        </div>
      )}
      {config.creativeProfile !== 'SHORT_DRAMA' && config.planningMode === 'COVERAGE' && (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || readOnly}
          onClick={() => setCoverageOpen(true)}
        >
          拆机位表
        </button>
      )}
      <span className="grow" />
      <button
        type="button"
        className={`btn btn-secondary${dialog === 'settings' ? ' on' : ''}`}
        data-od-id="btn-params"
        id="btn-params"
        onClick={() => setDialog('settings')}
      >
        <Icon name="sliders" size={15} />
        设置
      </button>
      <button
        type="button"
        className="btn btn-secondary"
        id="btn-papi"
        data-od-id="btn-prompt-api"
        onClick={() => setDialog('api')}
      >
        <Icon name="lock" size={15} />
        生成来源
        <i className={`api-dot ${apiState}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-primary gen"
        id="gen"
        data-od-id="btn-generate"
        disabled={
          showTaskQueue && busy ? readOnly || !canEnqueueCurrentScene : busy || reason !== null
        }
        title={showTaskQueue && busy ? '将所选场次追加到「待生成」排队队列' : (reason ?? undefined)}
        onClick={() => {
          if (showTaskQueue && busy) {
            onEnqueueCurrentScene?.();
            return;
          }
          generate().catch((error: unknown) => toast(describeIpcError(error)));
        }}
      >
        {showTaskQueue && busy ? (
          <>
            <Icon name="plus" size={15} />
            加入待生成
          </>
        ) : busy ? (
          <>
            <span className="spin" />
            生成中…
          </>
        ) : (
          <>
            <Icon name="prompt" size={16} />
            {generateLabel}
          </>
        )}
      </button>
      {dialog === 'settings' && <PromptSettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'api' && (
        <PlanningSourceDialog
          onClose={() => {
            setDialog(null);
            void store.refreshModels();
          }}
        />
      )}
      {coverageOpen && <CoverageSheetDialog onClose={() => setCoverageOpen(false)} />}
    </section>
  );
}
