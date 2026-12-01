import { randomUUID } from 'node:crypto';
import { nativeImage } from 'electron';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CharacterAssetService, CharacterStateRepository } from '@hairuibo/character-core';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { generateLocalImage, listLocalImageModels } from '../comfyui/local-comfy-image';
import { localVideoOperations } from '../comfyui/local-comfy-video';
import { CHARACTER_SHEET_PROMPT } from '../../shared/character-sheet';
import { AgentError, identifier, safeAgentError } from './contracts';
import { agentProject, type createDesktopAgentServices } from './desktop-services';
import { trackImageWork } from './workflow-image-tasks';

export type OllamaAssetServices = Pick<ReturnType<typeof createDesktopAgentServices>,
  'readProjectImage' | 'saveGeneratedImage' | 'saveLocalCharacterSheet'
>;

const size = z.number().int().min(512).max(1536).multipleOf(64);
const generation = z.object({
  checkpoint: z.string().trim().min(1).max(255),
  prompt: z.string().trim().min(1).max(6000),
  negative: z.string().trim().max(2000).optional(),
  width: size.optional(),
  height: size.optional(),
  seed: z.number().int().min(0).max(2 ** 32 - 1).optional(),
  referenceAssetId: identifier.optional(),
  storyId: identifier.optional(),
  workEntryId: identifier.optional(),
  stateId: identifier.optional(),
  name: z.string().trim().min(1).max(120).optional(),
  replaceExisting: z.boolean().optional(),
}).strict();

const result = (value: unknown, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }], isError,
});

export function registerOllamaImageTools(
  server: McpServer,
  projectId: string,
  check: () => void,
  services: OllamaAssetServices,
): void {
  server.registerTool('local_submit_video', {
    description: '仅在用户明确批准后，把已核对的作品集提示词和参考素材交给现有本机视频工作流。先用 portfolio.SEGMENT_VIEW 核对并用 list_creative_actions 查询参数。使用已打开的本机 ComfyUI，返回真实 jobId，等状态成功后再绑定结果。',
    inputSchema: z.object({
      label: z.string().trim().min(1).max(200),
      prompt: z.string().trim().min(1).max(8000),
      durationSeconds: z.number().min(1).max(60),
      aspectRatio: z.string().max(10).optional(),
      firstFrameAssetId: identifier.optional(),
      firstFrameAssetVersionId: identifier.optional(),
      lastFrameAssetId: identifier.optional(),
      lastFrameAssetVersionId: identifier.optional(),
      referenceAssets: z.array(z.object({
        assetId: identifier, assetVersionId: identifier.optional(), label: z.string().min(1).max(200),
      }).strict()).max(15).optional(),
      preferTurbo: z.boolean().optional(),
      seed: z.number().optional(),
    }).strict(),
  }, async (input, { signal }) => {
    try {
      check();
      signal.throwIfAborted();
      return result(await localVideoOperations().submit({ ...input, projectId, jobId: randomUUID() }));
    } catch (error) { return result(safeAgentError(error), true); }
  });
  server.registerTool('local_video_status', {
    description: '查询当前本机 ComfyUI 的已有视频任务。只有实际返回成功和结果资产后，才能报告生成完成。',
    inputSchema: z.object({ jobId: identifier }).strict(),
  }, async ({ jobId }) => {
    try {
      check();
      return result(localVideoOperations().status(jobId));
    } catch (error) { return result(safeAgentError(error), true); }
  });
  server.registerTool('local_cancel_video', {
    description: '仅在用户要求取消时取消已确认的本机视频任务。jobId 必须从任务记录或本机提交结果取得。',
    inputSchema: z.object({ jobId: identifier }).strict(),
  }, async ({ jobId }) => {
    try {
      check();
      return result(await localVideoOperations().cancel(jobId));
    } catch (error) { return result(safeAgentError(error), true); }
  });

  server.registerTool('local_comfyui_models', {
    description: '列出本机 ComfyUI CheckpointLoaderSimple 能读取的已安装 SD/SDXL 图像 checkpoint。没有模型时不下载。先使用本工具选择真实 checkpoint 名称。',
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async (_args, { signal }) => {
    try {
      check();
      return result({ checkpoints: await listLocalImageModels(signal) });
    } catch (error) { return result(safeAgentError(error), true); }
  });
  server.registerTool('local_generate_image', {
    description: '仅在用户授权生成时，用本机 ComfyUI 已安装的 SD/SDXL checkpoint 生成, 并将实际 PNG 写入资产库。选填 storyId 为海报、workEntryId 为场景/道具/服装主图、stateId 为角色同张四视图总图及裁片。只能选一个绑定目标；有旧图时先询问用户，确认后传 replaceExisting。referenceAssetId 可选，用当前项目已有图片做图生图。先用 local_comfyui_models 读取真实模型名。',
    inputSchema: generation,
    annotations: { readOnlyHint: false, openWorldHint: false },
  }, async (input, { signal }) => {
    try {
      check();
      signal.throwIfAborted();
      const project = agentProject(projectId);
      if (project.readOnly)
        throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
      if (Number(Boolean(input.storyId)) + Number(Boolean(input.workEntryId)) + Number(Boolean(input.stateId)) > 1)
        throw new AgentError('LOCAL_IMAGE_TARGET_INVALID', '请选择一个图片绑定目标。');
      const references = new AssetReferenceService(project.db);
      let workId: string | undefined;
      const assertWritableTarget = (): void => {
        check();
        signal.throwIfAborted();
        if (input.storyId) {
          new WorkLinkService(project.db).get(projectId, input.storyId);
          if (!input.replaceExisting && references.list(projectId, undefined, 'STORY', input.storyId, 'POSTER').references.length)
            throw new AgentError('IMAGE_REPLACE_NEEDS_CONFIRMATION', '作品已有海报。替换前请确认。');
        }
        if (input.workEntryId) {
          const entry = project.db.prepare(
            'SELECT work_id AS workId FROM t_work_entry WHERE project_id = ? AND id = ?',
          ).get(projectId, input.workEntryId) as { workId: string } | undefined;
          if (!entry?.workId) throw new AgentError('WORK_ENTRY_NOT_FOUND', '找不到当前作品的目标条目。');
          workId = entry.workId;
          if (!input.replaceExisting && references.list(projectId, undefined, 'WORK_ENTRY', input.workEntryId, 'COVER').references.length)
            throw new AgentError('IMAGE_REPLACE_NEEDS_CONFIRMATION', '条目已有主图。替换前请确认。');
        }
        if (input.stateId) {
          const state = new CharacterStateRepository(project.db).findById(input.stateId);
          if (!state || state.projectId !== projectId)
            throw new AgentError('CHARACTER_STATE_MISSING', '找不到当前项目的角色状态。');
          if (!input.replaceExisting && new CharacterAssetService(project.db, references)
              .listStateReferences(projectId, input.stateId, 'TURNAROUND').references.length)
            throw new AgentError('IMAGE_REPLACE_NEEDS_CONFIRMATION', '角色已有四视图。替换前请确认。');
        }
      };
      assertWritableTarget();
      const reference = input.referenceAssetId
        ? await services.readProjectImage(projectId, input.referenceAssetId, signal)
        : undefined;
      const width = input.width ?? (input.stateId ? 1344 : 1024);
      const height = input.height ?? (input.stateId ? 768 : 1024);
      if (input.stateId && (width < 1024 || height < 768 || width <= height))
        throw new AgentError('SHEET_INVALID', '四视图需使用至少 1024×768 的横向画幅。');
      const asset = await trackImageWork(projectId, input.stateId ? '角色四视图' : '本机生成图片', '本机 ComfyUI', signal, async () => {
        const { promptId, bytes } = await generateLocalImage({
          checkpoint: input.checkpoint,
          prompt: input.stateId ? input.prompt + '\n' + CHARACTER_SHEET_PROMPT : input.prompt,
          width, height,
          ...(input.negative ? { negative: input.negative } : {}),
          ...(input.seed !== undefined ? { seed: input.seed } : {}),
          ...(reference ? { reference } : {}),
        }, signal);
        assertWritableTarget();
        if (nativeImage.createFromBuffer(bytes).isEmpty())
          throw new AgentError('LOCAL_IMAGE_OUTPUT_INVALID', '收到的本机生图无法解码。');
        if (input.stateId) {
          const saved = await services.saveLocalCharacterSheet({
            projectId, stateId: input.stateId, requestId: randomUUID(),
          }, bytes, signal);
          return { ...saved, saved: Boolean(saved.sheetAssetId), promptId };
        }
        const saved = await services.saveGeneratedImage(projectId, { bytes, extension: 'png' }, {
          ...(input.name ? { name: input.name } : {}),
          ...(input.storyId ? { storyId: input.storyId } : {}),
          ...(input.workEntryId ? { workEntryId: input.workEntryId } : {}),
        }, signal);
        return { ...saved, promptId, ...(workId ? { workId } : {}) };
      });
      return result(asset);
    } catch (error) { return result(safeAgentError(error), true); }
  });
}
