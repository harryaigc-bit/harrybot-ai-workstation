import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { isCliPlanning } from '../../shared/prompt-planning';
import type { PromptUiState } from './promptUiState';

export interface PromptAvailabilityOptions {
  readonly scriptSceneHasTimeline?: boolean;
}

export function promptGenerationBlockedReason(
  state: PromptUiState,
  draft: PromptWorkspaceDraft | null = state.draft,
  options?: PromptAvailabilityOptions,
): string | null {
  if (state.project?.readOnly === true) return '当前项目以只读方式打开，不能生成。';
  if (!draft) return '提示词工作区尚未载入。';
  if (draft.input.kind === 'SCRIPT') {
    if (!draft.selection.scriptId) return '请先选择剧本场次。';
    if (options?.scriptSceneHasTimeline === false && draft.controls.smartSegmentation !== true) {
      return '当前场次尚未创建作品集时间线。请先使用「AI 自动分段」或「一键自主创建」完成分段，或在设置中开启「智能分段」。';
    }
  } else if (!draft.input.text.trim()) return '请先填写创作需求。';
  const target = state.models?.targets.find(
    (item) => item.definition.id === draft.configuration.targetModel,
  );
  if (
    target?.compileAvailable !== true ||
    target.definition.version !== draft.configuration.modelVersion
  )
    return '所选视频模型当前不可用，请换一个模型。';
  if (
    isCliPlanning(state.planningModelId) &&
    !state.models?.planning.some((model) => model.id === state.planningModelId && model.available)
  )
    return '所选 CLI 未安装或不可用，请检查生成来源。';
  if (!state.planningModelId) return '请先配置并保存提示词 API。';
  return null;
}
