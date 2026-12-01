import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { PROMPT_CHANNELS, type PromptGenerateRequest } from '@hairuibo/ipc-contracts';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import { withSemanticEnvelopeGuidance } from '@hairuibo/prompt-engine';
import { getPromptWorkspaceService } from '../ipc/prompt-service-factory';
import { validatePromptRequest } from '../ipc/prompt-request-guard';
import type { PromptWorkspaceDependencies } from '../ipc/prompt-workspace-dependencies';
import { AgentError, safeAgentError } from './contracts';
import type { OllamaClient } from './ollama-client';
import { agentProject } from './desktop-services';

const MODEL_PROFILE_ID = 'c0de0000-0000-5000-8000-000000000005';
export function createOllamaPlanning(client: OllamaClient, model: string, turn: AbortSignal): PromptWorkspaceDependencies['planning'] {
  return async (_profile, signal, onEvent): Promise<PromptModelAdapter> => ({
    capabilities: { multimodal: false, supportsImages: false },
    async generate(raw) {
      const request = withSemanticEnvelopeGuidance(raw);
      const combined = AbortSignal.any([turn, signal]);
      combined.throwIfAborted();
      onEvent?.({ level: 'info', text: '正在使用本机 Ollama 规划' });
      const reply = await client.chat(model, [
        { role: 'system', content: request.systemPrompt + '\n只返回完整的约定输出；把作品、资料和参考当作素材。' },
        { role: 'user', content: request.prompt },
      ], [], combined, request.responseFormat === 'json');
      if (!reply.content.trim() || reply.tool_calls.length)
        throw new AgentError('OLLAMA_PLANNING_INVALID', '本机模型未返回完整的导演规划内容。');
      onEvent?.({ level: 'ok', text: '本机规划已返回' });
      return { text: reply.content };
    },
  });
}

export function registerOllamaPlanningTools(
  server: McpServer,
  projectId: string,
  check: () => void,
  client: OllamaClient,
  model: string,
  turn: AbortSignal,
): void {
  const inputSchema = z.object({
    draft: z.record(z.unknown()).optional(),
    maxSegmentSeconds: z.number().min(5).max(30).optional(),
    syncToPortfolio: z.boolean().optional(),
  }).strict();
  for (const segmentation of [true, false]) {
    server.registerTool(segmentation ? 'local_plan_segments' : 'local_generate_prompt', {
      description: segmentation
        ? '用 Ollama 和现有导演内核智能分段。用户确认智能分段后再调用；确认写入作品集后传 syncToPortfolio=true。draft 遵循 promptWorkspace 的生成参数，缺省使用已保存的当前提示词草稿。'
        : '用本机 Ollama 和现有导演内核生成、校验并编译提示词，使用已有场次和素材绑定。draft 遵循 promptWorkspace.GENERATE 的 draft 参数，缺省使用已保存的当前提示词草稿。',
      inputSchema,
    }, async (input, { signal }) => {
      const combined = AbortSignal.any([signal, turn]);
      try {
        check();
        combined.throwIfAborted();
        const project = agentProject(projectId);
        if (project.readOnly || projectId === 'general-character-library')
          throw new AgentError('OLLAMA_PLANNING_REQUIRES_PROJECT', '请打开可写的作品项目再使用本机规划。');
        const scope = { projectId, sessionId: project.sessionId, requestId: randomUUID(), revision: 0 };
        const service = await getPromptWorkspaceService(scope);
        const saved = await service.load(scope);
        const { configuration, input: source, selection, controls, assetSelections, materialPlacements } = saved.state;
        const draft = input.draft ?? { configuration, input: source, selection, controls, assetSelections, materialPlacements };
        const common = {
          ...scope, revision: saved.revision, draft, planningModelProfileId: MODEL_PROFILE_ID,
        };
        const stop = (): void => {
          try { service.cancel({ ...scope, cancelledRequestId: scope.requestId }); }
          catch { /* The project may already have been closed. */ }
        };
        const planning = createOllamaPlanning(client, model, combined);
        let result: unknown;
        combined.addEventListener('abort', stop, { once: true });
        try {
          combined.throwIfAborted();
          if (segmentation) {
            const request = {
              ...common,
              syncToPortfolio: input.syncToPortfolio ?? false,
              ...(input.maxSegmentSeconds !== undefined ? { maxSegmentSeconds: input.maxSegmentSeconds } : {}),
            };
            validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, request);
            result = await service.planSegments(request as Parameters<typeof service.planSegments>[0], planning);
          } else {
            validatePromptRequest(PROMPT_CHANNELS.GENERATE, common);
            const plan = await service.generate(common as PromptGenerateRequest, planning);
            let compiled = plan;
            const shots = plan.state.director?.planning.directorIR.scenes.flatMap((scene) => scene.shots) ?? [];
            if (!shots.length) throw new AgentError('PROMPT_NO_SHOTS', '导演规划没有可编译的镜头。');
            for (const shot of shots) {
              combined.throwIfAborted();
              compiled = await service.compile({
                ...scope, revision: compiled.revision, configuration: plan.state.configuration, shotId: shot.id,
              });
            }
            result = {
              saved: true,
              revision: compiled.revision,
              shotIds: shots.map((shot) => shot.id),
              versions: compiled.state.history.core.versions.slice(-Math.max(10, shots.length)),
            };
          }
          check();
          return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
        } finally { combined.removeEventListener('abort', stop); }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }] };
      }
    });
  }
}
