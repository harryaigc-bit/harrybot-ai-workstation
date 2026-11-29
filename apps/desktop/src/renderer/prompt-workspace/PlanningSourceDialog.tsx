import { useEffect, useState } from 'react';
import { PromptApiDialog } from '../api-settings/PromptApiDialog';
import { AntigravityModelPicker } from '../codex/AntigravityModelPicker';
import {
  readAntigravityPlanningModel,
  subscribeAntigravityPlanningModel,
  writeAntigravityPlanningModel,
} from '../settings/settings-preferences';
import { usePrompt } from './PromptProvider';
import {
  CODEX_PLANNING_MODEL_ID,
  ANTIGRAVITY_PLANNING_MODEL_ID,
  DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID,
  FALLBACK_ANTIGRAVITY_PLANNING_MODELS,
  isCliPlanning,
} from '../../shared/prompt-planning';

export function PlanningSourceDialog({ onClose }: { onClose(): void }): React.ReactElement {
  const { store, state } = usePrompt();
  const id = state.planningModelId;
  const cli = isCliPlanning(id);
  const [antigravityModel, setAntigravityModel] = useState(readAntigravityPlanningModel);
  useEffect(() => subscribeAntigravityPlanningModel(setAntigravityModel), []);
  useEffect(() => {
    if (id === ANTIGRAVITY_PLANNING_MODEL_ID) void store.refreshModels(true);
  }, [id, store]);
  const agModels = state.models?.antigravityModels?.length
    ? state.models.antigravityModels
    : [...FALLBACK_ANTIGRAVITY_PLANNING_MODELS];
  const selectApi = (): void =>
    store.choosePlanning(
      state.models?.planning.find((m) => !isCliPlanning(m.id) && m.available)?.id ?? '',
    );
  return (
    <PromptApiDialog
      onClose={onClose}
      cli={cli}
      sourceControls={
        <>
          <div className="row2" role="group" aria-label="生成来源">
            <button
              type="button"
              className={`btn ${!cli ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={!cli}
              disabled={state.busy}
              onClick={selectApi}
            >
              API
            </button>
            <button
              type="button"
              className={`btn ${cli ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={cli}
              disabled={state.busy}
              onClick={() =>
                store.choosePlanning(
                  state.models?.planning.find((m) => isCliPlanning(m.id) && m.available)?.id ??
                    CODEX_PLANNING_MODEL_ID,
                )
              }
            >
              CLI
            </button>
          </div>
          {cli && (
            <div
              className="row2"
              role="group"
              aria-label="CLI 助手"
              data-od-id="planning-cli-providers"
            >
              {[
                { id: CODEX_PLANNING_MODEL_ID, label: 'Codex' },
                { id: ANTIGRAVITY_PLANNING_MODEL_ID, label: 'Antigravity' },
              ].map((option) => {
                const model = state.models?.planning.find((m) => m.id === option.id);
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`btn ${id === option.id ? 'btn-primary' : 'btn-secondary'}`}
                    aria-pressed={id === option.id}
                    disabled={state.busy || !model?.available}
                    title={model?.reason ?? (!model ? '未安装本机 CLI' : undefined)}
                    onClick={() => store.choosePlanning(option.id)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}
          {cli && id === ANTIGRAVITY_PLANNING_MODEL_ID && (
            <div
              className="planning-antigravity-picker"
              data-od-id="planning-antigravity-model-picker"
            >
              <AntigravityModelPicker
                models={agModels}
                selectedId={antigravityModel}
                currentId={DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID}
                disabled={state.busy}
                onChange={(next) => {
                  setAntigravityModel(next);
                  writeAntigravityPlanningModel(next);
                }}
              />
              <span className="hint">
                默认使用 Gemini 4 Neon（中思考强度），兼顾生成质量、速度与 token
                消耗；也可按需切换其他模型或思考强度。
              </span>
            </div>
          )}
        </>
      }
    />
  );
}
