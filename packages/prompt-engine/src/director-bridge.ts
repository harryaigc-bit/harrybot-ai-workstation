import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptConfiguration, assertPromptSourceId } from '@hairuibo/prompt-domain';
import type {
  GenerateDirectorPlanRequest,
  PromptModelAdapter,
} from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';
import { projectPromptControls } from './control-projection';
import { loadDirectorCore } from './core-loader';
import { projectWorkspaceGenerationPlanning } from './generation-planning';
import { withSegmentationGuidance, type SmartSegmentation } from './smart-segmentation';
import { withDirectorDimensionsGuidance } from './director-dimensions-guidance';
import { withOutputLanguageGuidance } from './output-language-guidance';
import { keepOfferedKnowledgeSelections } from './knowledge-selection';
import { withCharacterLookReferences } from './character-look-guidance';
import { withCharacterBehaviorGuidance } from './character-behavior-guidance';
import { withGoldStyleAnchorGuidance } from './gold-style-guidance';
import { withDirectingTrack } from './dual-track-guidance';
import { withSceneDpLockGuidance } from './scene-dp-lock-guidance';

import type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
export type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
export interface WorkspaceDirectorOptions {
  signal?: globalThis.AbortSignal;
  planningModel?: GenerateDirectorPlanRequest['planningModel'];
  maxRepairAttempts?: number;
  /** 智能分段 ON: the stages that own segment boundaries are asked for Story-Beat-aligned ones. */
  segmentation?: SmartSegmentation;
  /** Skip raw character-sheet image attachments (keeping text looks & non-character reference images). */
  skipCharacterSheetImages?: boolean;
  /** The reply selected knowledge decisions the request did not offer; they were dropped (see knowledge-selection.ts). */
  onIgnoredKnowledgeSelections?: (count: number) => void;
}

/**
 * What the planning service itself said (key, model, address, balance, network, reply). The Core
 * wraps whatever its adapter throws in its own error, so the bridge keeps the first of these and
 * reports it instead of one generic transport failure.
 */
const providerFailureCodes = (): ReadonlySet<string> =>
  new Set<string>([
    PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_MODEL_UNAVAILABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_ENDPOINT_INVALID,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
  ]);

const SAFE_TOKEN = /^[A-Z0-9_-]{3,40}$/;
const token = (value: unknown): string =>
  typeof value === 'string' && SAFE_TOKEN.test(value) ? value : '';

/**
 * The Core's rejection of request understanding or completed planning: which check and rule failed.
 * Only fixed text, whitelisted rule tokens and schema field paths are used.
 */
function directorRejection(error: unknown): HairuiboError | null {
  const e = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    validation?: { errors?: unknown };
    knowledgeIntegration?: { integration?: { audit?: { safety?: { blockReason?: unknown } } } };
  } | null;
  if (e?.name === 'PromptModelOutputError')
    return new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
      '模型返回的导演方案不是完整、合法的 JSON（MODEL_JSON_INVALID），未进入方案校验。请重试。',
    );
  if (e?.name === 'DirectorPlanningValidationError') {
    const issues = Array.isArray(e.validation?.errors) ? e.validation.errors : [];
    const reasons = issues.slice(0, 8).flatMap((issue: unknown) => {
      if (!issue || typeof issue !== 'object') return [];
      const { code, path } = issue as { code?: unknown; path?: unknown };
      const rule = token(code);
      if (!rule) return [];
      // Field paths only, never the model's free-form error message or other exception text.
      const location =
        typeof path === 'string' &&
        path.length <= 180 &&
        /^(?:emotionArcs|segments|shots|storyBeats|facialPerformancePlans|context|subjects|referenceBindings|finalPrompt)(?:\.[A-Za-z0-9_-]+)*$/.test(
          path,
        ) &&
        path
          .split('.')
          .every((part) =>
            /^(?:\d+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|segment-\d+-shot-\d+|emotionArcs|segments|shots|storyBeats|facialPerformancePlans|context|subjects|referenceBindings|finalPrompt|characters|subjectId|subjectKey|stages|timeStart|timeEnd|intensity|duration|durationSeconds|startTime|endTime|startState|endState|materialIds|userConstraints|required|forbidden|targetDuration|overallSoundscape|nonNarrativeMusic)$/.test(
              part,
            ),
          )
          ? path
          : '';
      return [`${rule}${location ? `（${location}）` : ''}`];
    });
    return new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
      `导演方案校验没有通过：${reasons.join('；') || '规划结果不符合导演引擎规则'}。${issues.length > 8 ? `共 ${issues.length} 项错误，显示前 8 项。` : ''}请检查这些字段的时间、角色或约束后重试。`,
    );
  }
  // A bare Error whose message is one rule token (KNOWLEDGE_SELECTION_INVALID …): the Core refused the reply itself.
  const bare = e?.name === 'Error' ? token(e.message) : '';
  if (bare)
    return new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
      bare === 'KNOWLEDGE_SELECTION_INVALID'
        ? '模型在方案里选择了导演引擎没有提供的知识选项（KNOWLEDGE_SELECTION_INVALID），方案没有进入校验。可以重试一次，或换一个模型。'
        : `导演引擎没有接受模型返回的方案（${bare}）。可以重试一次，或换一个模型。`,
    );
  if (e?.name !== 'KnowledgeSafetyError') return null;
  const code = token(e.code);
  const detail = token(typeof e.message === 'string' ? e.message.split(': ')[1] : '');
  const rule = token(e.knowledgeIntegration?.integration?.audit?.safety?.blockReason);
  const retry = '可以重试一次，或换一个模型。';
  const text =
    code === 'SAFETY_BLOCK'
      ? `导演引擎的安全检查没有通过（SAFETY_BLOCK${rule ? `，规则 ${rule}` : ''}）。常见原因是模型对需求的理解结果不合规；${retry}若需求本身是在要求判断某个真人的内心、性格或健康，请改写需求。`
      : detail === 'SCHEMA_FAILURE'
        ? `模型对创作需求的理解结果不符合导演引擎要求的格式（SCHEMA_FAILURE）。${retry}`
        : detail === 'PARSE_REQUIRED'
          ? `模型没有返回导演引擎能解析的内容（PARSE_REQUIRED）。${retry}`
          : `导演引擎没有接受模型对创作需求的理解结果${code ? `（${code}）` : ''}。${retry}`;
  return new HairuiboError(PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED, text);
}

/** The one execution bridge: public model-neutral Core planning, without target compilation. */
export async function generateWorkspaceDirector(
  context: WorkspacePromptContext,
  adapter: PromptModelAdapter,
  options: WorkspaceDirectorOptions = {},
): Promise<WorkspaceDirectorResult> {
  const check = (): void => {
    if (options.signal?.aborted)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Director request was cancelled.',
      );
  };
  check();
  const repairs = options.maxRepairAttempts ?? 2;
  if (!Number.isInteger(repairs) || repairs < 0 || repairs > 2)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Repair attempts must be 0..2.',
    );
  assertPromptConfiguration(context.configuration);
  const projectId = context.coreContext.project?.id;
  if (!projectId)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
      'Director context requires a Project.',
    );
  assertPromptSourceId(projectId, 'projectId');
  if (context.gaps.some((gap) => gap.required))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
      'Required source gap prevents director planning.',
    );
  const snapshot = globalThis.structuredClone(context);
  const core = await loadDirectorCore();
  const controls = projectPromptControls(snapshot.configuration);
  const seen: { providerFailure: HairuiboError | null } = { providerFailure: null };
  const guarded: PromptModelAdapter = {
    capabilities: adapter.capabilities,
    generate: async (request) => {
      check();
      let response;
      try {
        response = await adapter.generate(
          withOutputLanguageGuidance(
            withGoldStyleAnchorGuidance(
              withCharacterBehaviorGuidance(
                withCharacterLookReferences(
                  withDirectorDimensionsGuidance(
                    withSceneDpLockGuidance(
                      withSegmentationGuidance(
                        withDirectingTrack(request, controls.planning.creativeProfile),
                        options.segmentation,
                      ),
                      snapshot,
                    ),
                  ),
                  snapshot,
                  (adapter.capabilities?.supportsImages ?? adapter.capabilities?.multimodal) === true,
                  {
                    ...(options.skipCharacterSheetImages ? { skipCharacterSheetImages: true } : {}),
                    generationMode: snapshot.configuration.generationMode,
                  },
                ),
                snapshot,
              ),
              snapshot,
            ),
            snapshot.configuration.outputLanguages,
            {
              targetModel: snapshot.configuration.targetModel,
              ...(snapshot.configuration.creativeProfile
                ? { creativeProfile: snapshot.configuration.creativeProfile }
                : {}),
            },
          ),
        );
      } catch (error) {
        if (
          seen.providerFailure === null &&
          error instanceof HairuiboError &&
          providerFailureCodes().has(error.code)
        )
          seen.providerFailure = error;
        throw error;
      }
      check();
      const selection = keepOfferedKnowledgeSelections(request, response, core.parseModelJson);
      if (selection.dropped > 0) options.onIgnoredKnowledgeSelections?.(selection.dropped);
      return selection.response;
    },
    ...(adapter.parsePlanningRequest
      ? {
          parsePlanningRequest: async (
            input: Parameters<NonNullable<PromptModelAdapter['parsePlanningRequest']>>[0],
          ): Promise<unknown> => {
            check();
            const result = await adapter.parsePlanningRequest?.(input);
            check();
            return result;
          },
        }
      : {}),
  };
  try {
    const planning = await core.generateDirectorPlan({
      context: snapshot.coreContext,
      skillId: controls.planning.skillId,
      ...(controls.planning.creativeProfile !== undefined
        ? { creativeProfile: controls.planning.creativeProfile }
        : {}),
      tokenMode: controls.planning.tokenMode,
      apiAdapter: guarded,
      ...(options.planningModel ? { planningModel: options.planningModel } : {}),
      options: {
        maxRepairAttempts: repairs,
        ...(snapshot.configuration.outputLanguages
          ? {
              outputLanguage: snapshot.configuration.outputLanguages.final,
              dimensionsOutputLanguage: snapshot.configuration.outputLanguages.dimensions,
              emotionOutputLanguage: snapshot.configuration.outputLanguages.emotion,
            }
          : {}),
      },
    });
    check();
    const generationPlanning = await projectWorkspaceGenerationPlanning(planning, snapshot);
    check();
    return {
      planning,
      sourceFingerprint: snapshot.sourceFingerprint,
      context: snapshot,
      generationPlanning,
    };
  } catch (error) {
    check();
    if (error instanceof HairuiboError) throw error;
    if (seen.providerFailure !== null) throw seen.providerFailure;
    const rejected = directorRejection(error);
    if (rejected !== null) throw rejected;
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
      'Director Core could not complete validated planning.',
    );
  }
}
