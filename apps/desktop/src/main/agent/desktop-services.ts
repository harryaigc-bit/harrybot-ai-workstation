import { BrowserWindow, nativeImage, net } from 'electron';
import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AssetImportService,
  AssetReferenceRepository,
  AssetReferenceService,
  AssetService,
  AssetVersionContentService,
} from '@hairuibo/asset-core';
import {
  CharacterAssetService,
  CharacterService,
  CharacterStateRepository,
} from '@hairuibo/character-core';
import { GENERAL_LIBRARY_PROJECT_ID, PROMPT_CHANNELS } from '@hairuibo/ipc-contracts';
import { HairuiboError } from '@hairuibo/error-codes';
import { WorkEntryService, WorkLinkService } from '@hairuibo/portfolio-production';
import {
  collectCharacterBehaviors,
  resolveEffectiveBehaviorsForState,
} from '@hairuibo/shared-types';
import { CHARACTER_BEHAVIOR_GUIDE } from '../../shared/character-behaviors-guide';
import { CHARACTER_WARDROBE_GUIDE } from '../../shared/character-wardrobe-guide';
import { StoryRepository } from '@hairuibo/story-engine';
import { getActiveProjectRef, getSharedProjectSession } from '../ipc/project-session-access';
import { getGeneralLibrary, runInGeneralScope } from '../ipc/general-library';
import type { ReferenceWorkScope } from '@hairuibo/ipc-contracts';
import { trackForProfile, trackForWork } from '../reference-library/format-track';
import { getReferenceLibraryHost } from '../ipc/reference-library-handlers';
import { getPromptWorkspaceService } from '../ipc/prompt-service-factory';
import { validatePromptRequest } from '../ipc/prompt-request-guard';
import { readPromptSourceOptions } from '../ipc/prompt-source-options';
import {
  AgentError,
  exportVoiceSampleSchema,
  workReferenceSchema,
  productionRefineSchema,
  voiceDesignPreviewSchema,
  voiceLockCharacterSeedSchema,
  voiceprintSchema,
} from './contracts';
import { generateImageView, generateProductionReference } from './image-provider';
import { ThreeViewService, type ThreeViewJob } from './three-view';
import { trackImageWork } from './workflow-image-tasks';
import {
  deriveVoiceAcousticProfile,
  renderVoiceprintPngFromAudio,
  synthesizeVoiceSampleWav,
} from './voiceprint-generator';
import { resolveVoiceprintTtsRoot } from './voiceprint-tts-manager';
import { convertAudioBufferToWavIfNeeded } from './voice-design-provider';
import { VoiceProviderRegistry, sharedVoicePreviewCache } from '../voice-engine/registry';
import type { CharacterVoiceIdentity, VoiceEngineCredentials } from '../voice-engine/types';
import {
  applySpeedAndPitchWav,
  isValidRiffWave,
  trimSilenceAndNormalizeWav,
} from '../voice-engine/wav-dsp';
import type { AgentSettings } from './settings';
import type { AgentInvoke } from './server';
import type {
  ExportVoiceSampleInput,
  ExportVoiceSampleResult,
  RefineSheetInput,
  RefineSheetResult,
  RevertSheetResult,
  ThreeViewInput,
  ThreeViewResult,
  VoiceDesignPreviewInput,
  VoiceDesignPreviewResult,
  VoiceLockCharacterSeedInput,
  VoiceLockCharacterSeedResult,
  VoiceprintAudioSource,
  VoiceprintInput,
  VoiceprintResult,
} from '../../shared/agent';
import { readAgentCharacter, characterVisualDescription, safeSceneLooks } from './character-context';
import { prepareCharacterSheet, type SheetImage } from './character-sheet';
import {
  isNanoCliAvailable,
  refineCharacterSheetBytes,
  refineImageWithAntigravity,
} from './antigravity-image-refiner';
import { pixelSheetRegions, type SheetRegions } from '../../shared/character-sheet';
import { invokeWriting, writingDefinitions } from './writing-tools';
import { offlineAction } from './ollama-offline-tools';
import { localSheetUpscaler } from '../comfyui/local-comfy-image';
import { invokeCreative } from './creative-tools';
import { creativeDefinitions } from './creative-contracts';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { creativeWorkDefinitions, invokeCreativeWork } from './creative-work';
import { geminiCreativeAction } from './creative-action-scope';
import type { GeneratedImage } from './codex-images';
export function agentProject(projectId: string): {
  projectId: string;
  sessionId: string;
  projectRoot: string;
  readOnly: boolean;
  db: Database.Database;
  check(): void;
} {
  if (projectId === GENERAL_LIBRARY_PROJECT_ID) {
    const general = getGeneralLibrary();
    return { ...general.context, db: general.db, check: () => undefined };
  }
  const active = getActiveProjectRef();
  if (!active || active.projectId !== projectId)
    throw new AgentError('PROJECT_NOT_OPEN', '请先在应用中打开令牌授权的项目。');
  return {
    ...active,
    db: getSharedProjectSession().getDb(),
    check: () => {
      if (getActiveProjectRef()?.sessionId !== active.sessionId)
        throw new AgentError('PROJECT_CHANGED', '项目已切换，本次任务已停止。');
    },
  };
}
const SHEET_ROLE_MAP = {
  sheet: 'TURNAROUND',
  closeup: 'FACE_CLOSEUP',
  front: 'PORTRAIT',
  side: 'SIDE_VIEW',
  back: 'BACK_VIEW',
} as const;
const SHEET_ROLES = ['TURNAROUND', 'FACE_CLOSEUP', 'PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW'] as const;
async function importSheetImages(
  projectId: string,
  stateName: string,
  nameSuffix: string,
  images: SheetImage[],
  importer: AssetImportService,
  check: () => void,
  reuseSheetAssetId?: string,
): Promise<{
  saved: { view: SheetImage['view']; assetId: string; role: string }[];
  imported: string[];
}> {
  const saved: { view: SheetImage['view']; assetId: string; role: string }[] = [];
  const imported: string[] = [];
  for (const view of images) {
    if (view.view === 'sheet' && reuseSheetAssetId) {
      saved.push({ view: 'sheet', assetId: reuseSheetAssetId, role: 'TURNAROUND' });
      continue;
    }
    check();
    const decoded = nativeImage.createFromBuffer(view.bytes);
    if (decoded.isEmpty()) throw new AgentError('IMAGE_INVALID_RESPONSE', '生成图片无法解码。');
    const staged = await importer.stageBytes(view.bytes, `${view.view}.png`, {
      sizeBytes: view.bytes.length,
      sha256: createHash('sha256').update(view.bytes).digest('hex'),
    });
    try {
      check();
      const result = await importer.importStaged(projectId, staged, {
        name: `${stateName} · ${view.view}${nameSuffix}`,
        duplicateDecision: 'KEEP_BOTH',
      });
      if (result.status !== 'IMPORTED')
        throw new AgentError('IMAGE_IMPORT_FAILED', '生成图片未能入库。');
      imported.push(result.assetId);
      saved.push({ view: view.view, assetId: result.assetId, role: SHEET_ROLE_MAP[view.view] });
    } finally {
      await importer.discardStaged(staged);
    }
  }
  return { saved, imported };
}
function recycleImportedAssets(assets: AssetService, projectId: string, imported: string[]): void {
  for (const assetId of imported) {
    try {
      assets.recycle(projectId, assetId);
    } catch {
      /* project may have closed */
    }
  }
}
export function createDesktopAgentServices(
  settings: AgentSettings,
  options?: {
    nanoWorkRoot?: () => string;
    voiceprintTtsRoot?: () => string | null;
    userDataPath?: () => string | null;
    chooseSaveAudioFile?: (suggestedName: string) => Promise<string | null>;
  },
): {
  invoke: AgentInvoke;
  readProjectImage(projectId: string, assetId: string, signal: AbortSignal): Promise<Buffer>;
  saveGeneratedImage(
    projectId: string,
    image: GeneratedImage,
    target: { name?: string; storyId?: string; workEntryId?: string },
    signal: AbortSignal,
  ): Promise<{ saved: true; assetId: string; storyId?: string; workEntryId?: string }>;
  generate(input: ThreeViewInput, signal: AbortSignal): Promise<ThreeViewResult>;
  voiceDesignPreview(
    input: VoiceDesignPreviewInput,
    signal: AbortSignal,
  ): Promise<VoiceDesignPreviewResult>;
  voiceLockCharacterSeed(
    input: VoiceLockCharacterSeedInput,
    signal: AbortSignal,
  ): Promise<VoiceLockCharacterSeedResult>;
  exportVoiceSample(
    input: ExportVoiceSampleInput,
    signal: AbortSignal,
  ): Promise<ExportVoiceSampleResult>;
  generateVoiceprint(input: VoiceprintInput, signal: AbortSignal): Promise<VoiceprintResult>;
  saveGeneratedSheet(
    input: ThreeViewInput,
    bytes: Buffer,
    signal: AbortSignal,
    regions?: SheetRegions,
  ): Promise<ThreeViewResult>;
  saveLocalCharacterSheet(input: ThreeViewInput, bytes: Buffer, signal: AbortSignal): Promise<ThreeViewResult>;
  refineSheet(input: RefineSheetInput, signal: AbortSignal): Promise<RefineSheetResult>;
  revertRefinedSheet(projectId: string, stateId: string): Promise<RevertSheetResult>;
  processExistingSheet(
    input: ThreeViewInput,
    sheetAssetId: string,
    signal: AbortSignal,
    regions?: SheetRegions,
  ): Promise<ThreeViewResult>;
  readReference(
    projectId: string,
    stateId: string,
    assetId: string,
    signal: AbortSignal,
  ): Promise<Buffer>;
} {
  const three = new ThreeViewService();
  const generatingReferences = new Set<string>();
  async function generateWorkReference(input: Record<string, unknown>, signal: AbortSignal) {
    const { projectId, workId, workEntryId, description } = workReferenceSchema.parse(input);
    const project = agentProject(projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    const existingImage = project.db.prepare(
      `SELECT a.id FROM t_asset_reference r
       JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
       JOIN t_asset_version v ON v.id = a.current_version_id AND v.asset_id = a.id
       WHERE r.project_id = ? AND r.target_type = 'WORK_ENTRY' AND r.target_id = ?
         AND r.role IN ('COVER', 'REFERENCE') AND a.deleted_at IS NULL AND a.type = 'IMAGE'
         AND a.lifecycle_state = 'ACTIVE' AND a.health_state IN ('HEALTHY', 'UNKNOWN')
       ORDER BY CASE r.role WHEN 'COVER' THEN 0 ELSE 1 END, r.created_at, a.id LIMIT 1`,
    );
    const getEntry = () => {
      signal.throwIfAborted();
      project.check();
      const row = project.db.prepare(
        `SELECT w.name, w.library_key AS kind FROM t_work_entry w
         JOIN t_story s ON s.id = w.work_id AND s.project_id = w.project_id
         WHERE w.project_id = ? AND w.work_id = ? AND w.id = ? AND s.deleted_at IS NULL
           AND w.library_key IN ('SCENE', 'PROP')`,
      ).get(projectId, workId, workEntryId) as { name: string; kind: 'SCENE' | 'PROP' } | undefined;
      if (!row) throw new AgentError('WORK_ENTRY_NOT_FOUND', '指定作品下找不到这个场景或道具。');
      return row;
    };
    const entry = getEntry();
    const prior = () => (existingImage.get(projectId, workEntryId) as { id: string } | undefined)?.id;
    const reused = (assetId: string) => ({ saved: true as const, reused: true, workEntryId, assetId });
    const existing = prior();
    if (existing) return reused(existing);
    const connection = settings.imageConnection();
    if (!connection) throw new AgentError('IMAGE_NOT_CONFIGURED', '请在助手设置中配置用于生成作品素材的生图接口。');
    const key = `${projectId}:${workEntryId}`;
    if (generatingReferences.has(key))
      throw new AgentError('WORK_REFERENCE_RUNNING', '此作品条目正在生成参考图。');
    generatingReferences.add(key);
    try {
      return await trackImageWork(
        projectId, `参考图 · ${entry.name}`.slice(0, 100), connection.model, signal,
        async () => {
          const bytes = await generateProductionReference(connection, {
            kind: entry.kind,
            description: `${entry.name}
${description}`,
            signal,
          }, (url, init) => net.fetch(url instanceof URL ? url.href : url, init));
          if (nativeImage.createFromBuffer(bytes).isEmpty())
            throw new AgentError('IMAGE_INVALID_RESPONSE', '生成的作品参考图无法解码。');
          getEntry();
          const nowAvailable = prior();
          if (nowAvailable) return reused(nowAvailable);
          return saveGeneratedImage(projectId, { bytes, extension: 'png' }, { workEntryId }, signal, workId);
        },
      );
    } finally {
      generatingReferences.delete(key);
    }
  }
  const readAssetBytes = async (
    project: ReturnType<typeof agentProject>,
    assetId: string,
    signal: AbortSignal,
  ): Promise<Buffer> => {
    const asset = new AssetService(project.db).get(project.projectId, assetId);
    if (asset.type !== 'IMAGE' || !asset.currentVersionId)
      throw new AgentError('REFERENCE_INVALID', '参考图没有可读取的图片版本。');
    const result = await new AssetVersionContentService(project.db, {
      projectRoot: project.projectRoot,
    }).readExactVersion(
      { projectId: project.projectId, assetId, assetVersionId: asset.currentVersionId },
      { signal },
    );
    signal.throwIfAborted();
    project.check();
    return Buffer.from(result.bytes);
  };
  const readProjectImage = async (
    projectId: string,
    assetId: string,
    signal: AbortSignal,
  ): Promise<Buffer> => {
    const project = agentProject(projectId);
    signal.throwIfAborted();
    const raw = await readAssetBytes(project, assetId, signal);
    const image = nativeImage.createFromBuffer(raw);
    if (image.isEmpty()) throw new AgentError('REFERENCE_INVALID', '参考图无法读取。');
    return image.toPNG();
  };
  const generate = async (
    input: ThreeViewInput,
    signal: AbortSignal,
    supplied?: { bytes: Buffer; regions?: SheetRegions; masterAssetId?: string; localOnly?: boolean },
  ): Promise<ThreeViewResult> => {
    const project = agentProject(input.projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    const state = new CharacterStateRepository(project.db).findById(input.stateId);
    if (!state || state.projectId !== input.projectId)
      throw new AgentError('CHARACTER_STATE_MISSING', '角色状态不属于此项目。');
    const connection = supplied ? null : settings.imageConnection();
    const check = (): void => {
      signal.throwIfAborted();
      project.check();
      if (!new CharacterStateRepository(project.db).findById(input.stateId))
        throw new AgentError('CHARACTER_STATE_MISSING', '角色状态已被移除。');
    };
    const jobDirectory = join(project.projectRoot, '.agent-three-view');
    const importer = new AssetImportService(project.db, { projectRoot: project.projectRoot });
    const assets = new AssetService(project.db);
    return three.generate(input, {
      suppliedSheet: Boolean(supplied),
      check,
      context: () => {
        if (supplied) return {};
        const context = readAgentCharacter(project.db, input.projectId, { stateId: input.stateId });
        if (!context) return {};
        const images = context.assets.filter((asset) => asset.type === 'IMAGE');
        const portrait =
          ['FACE_CLOSEUP', 'TURNAROUND']
            .map((role) => images.find((asset) => asset.role === role))
            .find(Boolean) ??
          context.identityAssets.find((asset) => asset.type === 'IMAGE') ??
          images.find((asset) => ['PORTRAIT', 'FULL_BODY', 'HALF_BODY'].includes(asset.role)) ??
          images[0];
        return {
          description:
            characterVisualDescription(context) +
            (context.identityAssets.some(
              (asset) => asset.assetId === (input.referenceAssetId ?? portrait?.assetId),
            )
              ? '\n身份参考只用于锁定同一张脸和体型；服装、发型、年龄、妆容严格采用当前状态资料，不能沿用身份参考中的旧服装。'
              : ''),
          ...(portrait ? { referenceAssetId: portrait.assetId } : {}),
        };
      },
      readJob: (id) => {
        const file = join(jobDirectory, `${id}.json`);
        return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as ThreeViewJob) : null;
      },
      writeJob: (id, job) => {
        mkdirSync(jobDirectory, { recursive: true });
        const file = join(jobDirectory, `${id}.json`);
        writeFileSync(`${file}.tmp`, JSON.stringify(job));
        renameSync(`${file}.tmp`, file);
      },
      reference: async (id) => {
        const asset = assets.get(input.projectId, id);
        if (asset.type !== 'IMAGE' || !asset.currentVersionId)
          throw new AgentError('REFERENCE_NOT_IMAGE', '参考资产必须是图片。');
        const result = await new AssetVersionContentService(project.db, {
          projectRoot: project.projectRoot,
        }).readExactVersion(
          { projectId: input.projectId, assetId: id, assetVersionId: asset.currentVersionId },
          { signal },
        );
        check();
        const image = nativeImage.createFromBuffer(Buffer.from(result.bytes));
        if (image.isEmpty()) throw new AgentError('REFERENCE_INVALID', '参考图无法读取。');
        return image.toPNG();
      },
      generate: async (description, references) => {
        if (supplied) return supplied.bytes;
        if (!connection) throw new AgentError('IMAGE_NOT_CONFIGURED', '请配置生图接口。');
        return generateImageView(
          connection,
          { view: 'sheet', description, references, signal },
          (url, init) => net.fetch(url instanceof URL ? url.href : url, init),
        );
      },
      prepare: (bytes) => prepareCharacterSheet(bytes, signal, supplied?.regions,
        supplied?.localOnly ? localSheetUpscaler : undefined),
      save: async (_request, prepared) => {
        const imported: string[] = [];
        let saved: { view: SheetImage['view']; assetId: string; role: string }[] = [];
        try {
          const batch = await importSheetImages(
            input.projectId,
            state.name,
            '',
            prepared.images,
            importer,
            check,
            supplied?.masterAssetId,
          );
          saved = batch.saved;
          imported.push(...batch.imported);
          check();
          project.db.transaction(() => {
            const bindings = new CharacterAssetService(
              project.db,
              new AssetReferenceService(project.db),
            );
            for (const view of saved) {
              const prior = bindings.listStateReferences(
                input.projectId,
                input.stateId,
                view.role,
              ).references;
              bindings.bindAssetToState(input.projectId, view.assetId, input.stateId, view.role, {
                agentRequestId: input.requestId,
                source: 'single-generated-sheet',
                sheetAssetId: saved.find((image) => image.view === 'sheet')?.assetId,
                crop: prepared.images.find((image) => image.view === view.view)?.rect,
                upscale: prepared.upscale,
              });
              for (const ref of prior)
                bindings.unbindAssetFromState(input.projectId, ref.referenceId);
            }
          })();
        } catch (error) {
          recycleImportedAssets(assets, input.projectId, imported);
          throw error;
        }
        for (const window of BrowserWindow.getAllWindows())
          if (!window.isDestroyed()) window.webContents.send('hairuibo:agent:assets-changed');
        return {
          requestId: input.requestId,
          stateId: input.stateId,
          sheetAssetId: saved.find((image) => image.view === 'sheet')?.assetId,
          upscale: prepared.upscale,
          views: saved.flatMap((image) =>
            image.view === 'sheet' ? [] : [{ ...image, view: image.view }],
          ),
        };
      },
    });
  };
  async function refineProductionImage(input: Record<string, unknown>, signal: AbortSignal) {
    const request = productionRefineSchema.parse(input);
    const project = agentProject(request.projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    signal.throwIfAborted();
    project.check();
    if ('stateId' in request) {
      const prior = project.db.prepare(
        `SELECT r.asset_id AS assetId FROM t_asset_reference r
         JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
         WHERE r.project_id = ? AND r.target_type = 'CHARACTER_STATE' AND r.target_id = ?
           AND r.role = 'TURNAROUND' AND a.lifecycle_state = 'ACTIVE' AND a.deleted_at IS NULL
           AND a.current_version_id IS NOT NULL AND a.health_state IN ('HEALTHY', 'UNKNOWN')
           AND CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.source') END = 'nano-refined-sheet'`,
      ).get(request.projectId, request.stateId) as { assetId: string } | undefined;
      if (prior) return { saved: true, reused: true, sheetAssetId: prior.assetId, stateId: request.stateId };
      if (!isNanoCliAvailable()) throw new AgentError('NANO_REFINE_UNAVAILABLE', '请先登录本机 Antigravity CLI。');
      return { ...await refineTracked(request, signal), saved: true };
    }
    const { projectId, workId, workEntryId } = request;
    const source = project.db.prepare(
      `SELECT w.name, r.asset_id AS assetId,
              CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.source') END AS source
       FROM t_work_entry w JOIN t_story s ON s.id = w.work_id AND s.project_id = w.project_id
       JOIN t_asset_reference r ON r.project_id = w.project_id AND r.target_type = 'WORK_ENTRY'
         AND r.target_id = w.id AND r.role IN ('COVER', 'REFERENCE')
       JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
       WHERE w.project_id = ? AND w.work_id = ? AND w.id = ? AND w.library_key IN ('SCENE', 'PROP')
         AND s.deleted_at IS NULL AND a.type = 'IMAGE' AND a.lifecycle_state = 'ACTIVE'
         AND a.deleted_at IS NULL AND a.current_version_id IS NOT NULL AND a.health_state IN ('HEALTHY', 'UNKNOWN')
       ORDER BY CASE r.role WHEN 'COVER' THEN 0 ELSE 1 END, r.created_at DESC, r.id LIMIT 1`,
    ).get(projectId, workId, workEntryId) as { name: string; assetId: string; source: string | null } | undefined;
    if (!source) throw new AgentError('WORK_REFERENCE_MISSING', '场景或道具没有可精修的主图，请先入库。');
    if (source.source === 'nano-refined-reference')
      return { saved: true, reused: true, workEntryId, assetId: source.assetId };
    if (!isNanoCliAvailable()) throw new AgentError('NANO_REFINE_UNAVAILABLE', '请先登录本机 Antigravity CLI。');
    const key = `${projectId}:${workEntryId}`;
    if (generatingReferences.has(key))
      throw new AgentError('WORK_REFERENCE_RUNNING', '此场景或道具素材已有任务在运行。');
    generatingReferences.add(key);
    try {
      return await trackImageWork(projectId, `Nano 去噪 · ${source.name}`.slice(0, 100), 'Nano', signal, async () => {
        const original = await readProjectImage(projectId, source.assetId, signal);
        const bytes = await refineImageWithAntigravity(original, {
          view: 'reference', workRoot: options?.nanoWorkRoot?.() ?? join(tmpdir(), 'hairuibo-nano-refine'), signal,
        });
        if (bytes.equals(original))
          throw new AgentError('NANO_REFINE_UNCHANGED', 'Nano 返回了相同图片，原图仍可使用。');
        const before = nativeImage.createFromBuffer(original).getSize();
        const after = nativeImage.createFromBuffer(bytes).getSize();
        if (Math.abs((after.width * before.height) / (after.height * before.width) - 1) > 0.02)
          throw new AgentError('NANO_REFINE_GEOMETRY', 'Nano 返回的参考图改变了宽高比例，原图仍可使用。');
        return saveGeneratedImage(projectId, { bytes, extension: 'png' },
          { workEntryId, name: `${source.name} · Nano 去噪`.slice(0, 100) }, signal, workId, source.assetId);
      });
    } finally {
      generatingReferences.delete(key);
    }
  }
  const invoke: AgentInvoke = async (principal, tool, input, signal) => {
    if (!principal.tools.includes(tool as never))
      throw new AgentError('TOOL_FORBIDDEN', '令牌无权调用此工具。');
    if (Object.hasOwn(creativeDefinitions, tool))
      return invokeCreative(
        tool, input, principal.projectId, signal, agentProject,
        principal.id === 'embedded-ollama' ? offlineAction :
          principal.id === 'embedded-antigravity' || principal.creativeScope === 'gemini' ? geminiCreativeAction : undefined,
        principal.creativeScope === 'gemini',
      );
    if (tool === 'query_reference_db') {
      const library = getReferenceLibraryHost().library();
      if (!library) throw new AgentError('REFERENCE_DB_MISSING', '请先在应用内配置参考资料库。');
      const query = input as unknown as ReferenceWorkScope & {
        query?: string; keywords?: string[]; page?: number; pageSize?: number;
      };
      if (!query.query && !query.keywords?.length)
        throw new AgentError('REFERENCE_QUERY_REQUIRED', '请提供搜索词。');
      const project = query.storyId ? agentProject(principal.projectId) : null;
      project?.check();
      const track = project
        ? trackForWork(project.db, principal.projectId, query)
        : trackForProfile(query.creativeProfile);
      return library.search({ ...query, query: query.query ?? '', ...(track ? { track } : {}) });
    }
    const project = agentProject(principal.projectId);
    signal.throwIfAborted();
    project.check();
    if (Object.hasOwn(creativeWorkDefinitions, tool)) {
      if (principal.projectId === GENERAL_LIBRARY_PROJECT_ID)
        throw new AgentError('WRITING_REQUIRES_PROJECT', '请先打开当前授权的作品项目。');
      const rawPatches = input['patches'] as Record<string, unknown> | undefined;
      const hasSegments =
        tool === 'save_creative_work' &&
        Array.isArray(rawPatches?.['segmentAndPromptPatches']) &&
        rawPatches['segmentAndPromptPatches'].length > 0;
      const directorCore = hasSegments ? await loadDirectorCore() : undefined;
      const result = invokeCreativeWork(
        project.db,
        principal.projectId,
        principal.id,
        project.readOnly,
        tool,
        input,
        getReferenceLibraryHost().library(),
        directorCore ? { directorCore } : undefined,
      );
      if (tool === 'save_creative_work') {
        const written = result as {
          saved: boolean;
          reused: boolean;
          pendingReview?: boolean;
          storyId: string;
          documentId?: string | null;
          savedPatchIds?: string[];
          portfolioSegmentsApplied?: unknown;
        };
        if (written.saved && !written.reused) {
          const segmentsChanged =
            Boolean(written.portfolioSegmentsApplied) ||
            Boolean(written.savedPatchIds?.includes('segments'));
          for (const window of BrowserWindow.getAllWindows()) {
            if (window.isDestroyed()) continue;
            window.webContents.send('hairuibo:agent:writing-changed', {
              projectId: principal.projectId,
              storyId: written.storyId,
              documentId: written.documentId ?? undefined,
            });
            window.webContents.send('hairuibo:agent:creative-changed', {
              projectId: principal.projectId,
              module: 'writing',
              action: 'saveCreativeWork',
              storyId: written.storyId,
            });
            if (segmentsChanged) {
              window.webContents.send('hairuibo:agent:creative-changed', {
                projectId: principal.projectId,
                module: 'portfolio',
                action: 'saveCreativeWork',
                storyId: written.storyId,
              });
              window.webContents.send('hairuibo:agent:creative-changed', {
                projectId: principal.projectId,
                module: 'promptWorkspace',
                action: 'saveCreativeWork',
                storyId: written.storyId,
              });
            }
          }
        }
        if (written.pendingReview && !written.reused) {
          for (const window of BrowserWindow.getAllWindows()) {
            if (window.isDestroyed()) continue;
            window.webContents.send('hairuibo:agent:creative-changed', {
              projectId: principal.projectId,
              module: 'writing',
              action: 'saveCreativeCandidate',
              storyId: written.storyId,
            });
          }
        }
      }
      return result;
    }
    if (Object.hasOwn(writingDefinitions, tool)) {
      if (principal.projectId === GENERAL_LIBRARY_PROJECT_ID)
        throw new AgentError(
          'WRITING_REQUIRES_PROJECT',
          '写剧本需要先打开作品项目，并选择当前项目授权范围。',
        );
      const result = invokeWriting(project.db, principal.projectId, tool, input, project.readOnly);
      if (tool !== 'read_writing') {
        const saved = result as { storyId?: string; documentId?: string; story?: { id: string } };
        for (const window of BrowserWindow.getAllWindows())
          if (!window.isDestroyed())
            window.webContents.send('hairuibo:agent:writing-changed', {
              projectId: principal.projectId,
              storyId: saved.storyId ?? saved.story?.id,
              documentId: saved.documentId,
            });
      }
      return result;
    }
    if (tool === 'agent_context') {
      const characterService = new CharacterService(project.db);
      const characters = characterService.listCharacters(principal.projectId, {
        limit: 100,
      });
      const states = new CharacterStateRepository(project.db);
      const charAssets = new CharacterAssetService(
        project.db,
        new AssetReferenceService(project.db),
      );
      const refRepo = new AssetReferenceRepository(project.db);
      const result = {
        projectId: principal.projectId,
        readOnly: project.readOnly,
        image: settings.view().image,
        characterWardrobeGuide: CHARACTER_WARDROBE_GUIDE,
        characterBehaviorGuide: CHARACTER_BEHAVIOR_GUIDE,
        selectedCharacter: readAgentCharacter(project.db, principal.projectId, {
          ...(typeof input['characterId'] === 'string'
            ? { characterId: input['characterId'] }
            : {}),
          ...(typeof input['stateId'] === 'string' ? { stateId: input['stateId'] } : {}),
        }),
        characters: characters.map((c) => {
          const allStates = states.findByCharacterId(c.id);
          const allBehaviors = collectCharacterBehaviors(allStates, c.defaultStateId);
          const timelineEvents = characterService.listTimelineEvents(principal.projectId, {
            characterId: c.id,
            limit: 100,
          });
          const timelineCtx = {
            defaultStateId: c.defaultStateId,
            states: allStates,
            timelineEvents,
          };
          return {
            id: c.id,
            name: c.name,
            roleLabel: c.roleLabel ?? null,
            identity: c.identity ?? null,
            tagMeta: c.tagMeta ?? null,
            defaultStateId: c.defaultStateId,
            states: allStates.map((s) => {
              const list = resolveEffectiveBehaviorsForState(allBehaviors, timelineCtx, {
                stateId: s.id,
              });
              const turnRef = charAssets.listStateReferences(
                principal.projectId,
                s.id,
                'TURNAROUND',
              ).references[0];
              let nanoRefined = false;
              if (turnRef) {
                const full = refRepo.findById(turnRef.referenceId);
                if (full?.context) {
                  try {
                    nanoRefined =
                      (JSON.parse(full.context) as { source?: unknown }).source ===
                      'nano-refined-sheet';
                  } catch {
                    nanoRefined = false;
                  }
                }
              }
              return {
                id: s.id,
                name: s.name,
                hasTurnaround: Boolean(turnRef),
                nanoRefined,
                sceneLookCount: safeSceneLooks(s.metadata).length,
                behaviorCount: list.length,
                behaviorNames: list.slice(0, 8).map((item) => item.name),
              };
            }),
          };
        }),
      };
      if (principal.projectId === GENERAL_LIBRARY_PROJECT_ID) return result;
      const scope = {
        projectId: project.projectId,
        sessionId: project.sessionId,
        revision: 0,
        requestId: randomUUID(),
      };
      const service = await getPromptWorkspaceService(scope);
      const view = await service.load(scope);
      const {
        configuration,
        selection,
        input: draftInput,
        controls,
        assetSelections,
        materialPlacements,
      } = view.state;
      let autoStoryId = typeof input['storyId'] === 'string' ? input['storyId'] : undefined;
      if (!autoStoryId && typeof input['documentId'] !== 'string') {
        const worksList = new WorkLinkService(project.db).list(principal.projectId);
        const selectedCollectionId = result.selectedCharacter?.collection.id ?? null;
        autoStoryId =
          (selectedCollectionId
            ? worksList.find((item) => item.collectionId === selectedCollectionId)?.storyId
            : undefined) ?? (worksList.length === 1 ? worksList[0]?.storyId : undefined);
      }
      return {
        ...result,
        writing: invokeWriting(
          project.db,
          principal.projectId,
          'read_writing',
          {
            projectId: principal.projectId,
            ...(autoStoryId ? { storyId: autoStoryId } : {}),
            ...(input['documentId'] ? { documentId: input['documentId'] } : {}),
          },
          project.readOnly,
        ),
        prompt: {
          draft: {
            configuration,
            selection,
            input: draftInput,
            controls,
            assetSelections: assetSelections ?? [],
            materialPlacements: materialPlacements ?? [],
          },
          models: await service.models(scope),
          sources: await readPromptSourceOptions(scope),
        },
      };
    }
    if (input['projectId'] !== principal.projectId)
      throw new AgentError('PROJECT_FORBIDDEN', '请求项目不在令牌授权范围内。');
    if (tool === 'generate_three_view') return generateTracked(input as unknown as ThreeViewInput, signal);
    if (tool === 'generate_character_voiceprint')
      return generateCharacterVoiceprint(input as unknown as VoiceprintInput, signal);
    if (tool === 'generate_work_reference') return generateWorkReference(input, signal);
    if (tool === 'refine_production_image') return refineProductionImage(input, signal);
    if (tool === 'generate_prompt') {
      if (principal.projectId === GENERAL_LIBRARY_PROJECT_ID)
        throw new AgentError('PROMPT_REQUIRES_PROJECT', '导演提示词需要在作品项目中生成。');
      const scope = {
        projectId: project.projectId,
        sessionId: project.sessionId,
        revision: 0,
        requestId: randomUUID(),
      };
      const service = await getPromptWorkspaceService(scope);
      const current = await service.load(scope);
      const rawDraft =
        input['draft'] && typeof input['draft'] === 'object' && !Array.isArray(input['draft'])
          ? (structuredClone(input['draft']) as Record<string, unknown>)
          : input['draft'];
      if (rawDraft && typeof rawDraft === 'object' && !Array.isArray(rawDraft)) {
        const clonedDraft = rawDraft as Record<string, unknown>;
        if (input['planningMode'] !== undefined) {
          const cfg =
            clonedDraft['configuration'] &&
            typeof clonedDraft['configuration'] === 'object' &&
            !Array.isArray(clonedDraft['configuration'])
              ? (clonedDraft['configuration'] as Record<string, unknown>)
              : {};
          clonedDraft['configuration'] = {
            ...cfg,
            planningMode: input['planningMode'],
          };
        }
        if (
          input['portfolioShotId'] !== undefined &&
          clonedDraft['input'] &&
          typeof clonedDraft['input'] === 'object' &&
          !Array.isArray(clonedDraft['input']) &&
          (clonedDraft['input'] as Record<string, unknown>)['kind'] === 'SCRIPT'
        ) {
          clonedDraft['input'] = {
            ...(clonedDraft['input'] as Record<string, unknown>),
            portfolioShotId: input['portfolioShotId'],
          };
        }
      }
      const request = {
        ...scope,
        revision: current.revision,
        draft: rawDraft,
        planningModelProfileId: input['planningModelProfileId'],
      };
      validatePromptRequest(PROMPT_CHANNELS.GENERATE, request);
      const cancel = (): void => {
        try {
          service.cancel({ ...scope, cancelledRequestId: scope.requestId });
        } catch {
          // A closed/replaced project already invalidated the operation's session.
        }
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        signal.throwIfAborted();
        const planned = await service.generate(request);
        signal.throwIfAborted();
        const shots =
          planned.state.director?.planning.directorIR.scenes.flatMap((scene) => scene.shots) ?? [];
        if (!shots.length) throw new AgentError('PROMPT_NO_SHOTS', '导演规划没有可编译的镜头。');
        let compiled = planned;
        for (const shot of shots) {
          signal.throwIfAborted();
          const compileRequest = {
            ...scope,
            revision: compiled.revision,
            configuration: planned.state.configuration,
            shotId: shot.id,
          };
          validatePromptRequest(PROMPT_CHANNELS.COMPILE, compileRequest);
          compiled = await service.compile(compileRequest);
        }
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isDestroyed()) continue;
          window.webContents.send('hairuibo:agent:creative-changed', {
            projectId: request.projectId,
            module: 'promptWorkspace',
            action: 'generatePrompt',
          });
        }
        return compiled;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    }
    throw new AgentError('TOOL_FORBIDDEN', '未知工具。');
  };
  const extractNormalizedRegions = (
    db: Database.Database,
    stateRefs: { referenceId: string; role: string }[],
    masterWidth: number,
    masterHeight: number,
  ): SheetRegions | undefined => {
    if (masterWidth <= 0 || masterHeight <= 0) return undefined;
    const roleMap = {
      closeup: 'FACE_CLOSEUP',
      front: 'PORTRAIT',
      side: 'SIDE_VIEW',
      back: 'BACK_VIEW',
    } as const;
    const repo = new AssetReferenceRepository(db);
    const regions = {} as SheetRegions;
    for (const [view, role] of Object.entries(roleMap) as [
      keyof SheetRegions,
      (typeof roleMap)[keyof SheetRegions],
    ][]) {
      const ref = stateRefs.find((item) => item.role === role);
      if (!ref) return undefined;
      const fullRef = repo.findById(ref.referenceId);
      if (!fullRef?.context) return undefined;
      let crop: unknown;
      try {
        crop = (JSON.parse(fullRef.context) as { crop?: unknown }).crop;
      } catch {
        return undefined;
      }
      if (!crop || typeof crop !== 'object') return undefined;
      const rect = crop as { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
      if (
        typeof rect.x !== 'number' ||
        typeof rect.y !== 'number' ||
        typeof rect.width !== 'number' ||
        typeof rect.height !== 'number' ||
        !Number.isFinite(rect.x) ||
        !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height) ||
        rect.width <= 0 ||
        rect.height <= 0
      )
        return undefined;
      regions[view] = {
        x: rect.x / masterWidth,
        y: rect.y / masterHeight,
        width: rect.width / masterWidth,
        height: rect.height / masterHeight,
      };
    }
    try {
      pixelSheetRegions(masterWidth, masterHeight, regions);
      return regions;
    } catch {
      return undefined;
    }
  };
  const refiningStates = new Set<string>();
  const executeRefineSheet = async (
    input: RefineSheetInput,
    signal: AbortSignal,
  ): Promise<RefineSheetResult> => {
    const project = agentProject(input.projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    const state = new CharacterStateRepository(project.db).findById(input.stateId);
    if (!state || state.projectId !== input.projectId)
      throw new AgentError('CHARACTER_STATE_MISSING', '角色状态不属于此项目。');
    const refineKey = `${input.projectId}:${input.stateId}`;
    if (refiningStates.has(refineKey))
      throw new AgentError('SHEET_REFINE_RUNNING', '该角色造型正在执行 Nano 精修。');
    refiningStates.add(refineKey);
    try {
    const check = (): void => {
      signal.throwIfAborted();
      project.check();
      if (!new CharacterStateRepository(project.db).findById(input.stateId))
        throw new AgentError('CHARACTER_STATE_MISSING', '角色状态已被移除。');
    };
    check();
    const bindings = new CharacterAssetService(project.db, new AssetReferenceService(project.db));
    const stateRefs = bindings.listStateReferences(input.projectId, input.stateId).references;
    const turnaroundRef = stateRefs.find((ref) => ref.role === 'TURNAROUND');
    if (!turnaroundRef)
      throw new AgentError('SHEET_MISSING', '当前造型还没有四视图总图，请先生成或导入。');
    const closeupRef = stateRefs.find((ref) => ref.role === 'FACE_CLOSEUP');
    const masterBytes = await readAssetBytes(project, turnaroundRef.assetId, signal);
    const closeupBytes = closeupRef
      ? await readAssetBytes(project, closeupRef.assetId, signal).catch(() => null)
      : null;
    const character = new CharacterService(project.db).getCharacter(
      input.projectId,
      state.characterId,
    );
    const identityFaceRef =
      character.defaultStateId && character.defaultStateId !== state.id
        ? bindings.listStateReferences(input.projectId, character.defaultStateId, 'FACE_CLOSEUP')
            .references[0]
        : undefined;
    const identityFaceBytes = identityFaceRef
      ? await readAssetBytes(project, identityFaceRef.assetId, signal).catch(() => null)
      : null;
    const previousBindings = SHEET_ROLES.flatMap((role) => {
      const ref = stateRefs.find((item) => item.role === role);
      return ref ? [{ role, assetId: ref.assetId }] : [];
    });
    const mode = input.mode ?? settings.nanoRefine?.()?.mode ?? 'sheet_and_closeup';
    const masterSize = nativeImage.createFromBuffer(masterBytes).getSize();
    const existingRegions = extractNormalizedRegions(
      project.db,
      stateRefs,
      masterSize.width,
      masterSize.height,
    );
    const workRoot = options?.nanoWorkRoot?.() ?? join(tmpdir(), 'hairuibo-nano-refine');
    const refined = await refineCharacterSheetBytes(masterBytes, closeupBytes, {
      mode,
      workRoot,
      signal,
      ...(existingRegions ? { regions: existingRegions } : {}),
      ...(identityFaceBytes ? { identityFaceBytes } : {}),
      ...(input.guidance ? { guidance: input.guidance } : {}),
    });
    check();
    const importer = new AssetImportService(project.db, { projectRoot: project.projectRoot });
    const assets = new AssetService(project.db);
    const imported: string[] = [];
    let saved: { view: SheetImage['view']; assetId: string; role: string }[] = [];
    try {
      const batch = await importSheetImages(
        input.projectId,
        state.name,
        ' (Nano精修)',
        refined.images,
        importer,
        check,
      );
      saved = batch.saved;
      imported.push(...batch.imported);
      check();
      const sheetAssetId = saved.find((image) => image.view === 'sheet')?.assetId;
      if (!sheetAssetId)
        throw new AgentError('IMAGE_IMPORT_FAILED', 'Nano 精修未返回总图资产。');
      project.db.transaction(() => {
        const txBindings = new CharacterAssetService(
          project.db,
          new AssetReferenceService(project.db),
        );
        for (const view of saved) {
          const prior = txBindings.listStateReferences(
            input.projectId,
            input.stateId,
            view.role,
          ).references;
          txBindings.bindAssetToState(input.projectId, view.assetId, input.stateId, view.role, {
            source: 'nano-refined-sheet',
            refiner: 'antigravity-nano-cli',
            sheetAssetId,
            crop: refined.images.find((image) => image.view === view.view)?.rect,
            upscale: { status: 'complete', model: refined.model },
            ...(view.view === 'sheet'
              ? {
                  mode,
                  previousSheetAssetId: turnaroundRef.assetId,
                  previousBindings,
                }
              : {}),
          });
          for (const ref of prior)
            txBindings.unbindAssetFromState(input.projectId, ref.referenceId);
        }
      })();
      for (const window of BrowserWindow.getAllWindows())
        if (!window.isDestroyed()) window.webContents.send('hairuibo:agent:assets-changed');
      return {
        stateId: input.stateId,
        sheetAssetId,
        previousSheetAssetId: turnaroundRef.assetId,
        mode,
        model: refined.model,
        views: saved.flatMap((image) =>
          image.view === 'sheet' ? [] : [{ ...image, view: image.view }],
        ),
      };
    } catch (error) {
      recycleImportedAssets(assets, input.projectId, imported);
      throw error;
    }
    } finally {
      refiningStates.delete(refineKey);
    }
  };
  const executeRevertRefinedSheet = (
    projectId: string,
    stateId: string,
  ): RevertSheetResult => {
    const project = agentProject(projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    const state = new CharacterStateRepository(project.db).findById(stateId);
    if (!state || state.projectId !== projectId)
      throw new AgentError('CHARACTER_STATE_MISSING', '角色状态不属于此项目。');
    const bindings = new CharacterAssetService(project.db, new AssetReferenceService(project.db));
    const turnaroundRef = bindings.listStateReferences(projectId, stateId, 'TURNAROUND')
      .references[0];
    if (!turnaroundRef)
      throw new AgentError('REVERT_UNAVAILABLE', '当前四视图没有可还原的精修前原图。');
    const fullRef = new AssetReferenceRepository(project.db).findById(turnaroundRef.referenceId);
    let previousBindings: { role: string; assetId: string }[] = [];
    if (fullRef?.context) {
      try {
        const parsed = JSON.parse(fullRef.context) as { previousBindings?: unknown };
        if (Array.isArray(parsed.previousBindings)) {
          previousBindings = parsed.previousBindings.filter(
            (entry): entry is { role: string; assetId: string } =>
              Boolean(entry) &&
              typeof entry === 'object' &&
              typeof (entry as { role?: unknown }).role === 'string' &&
              typeof (entry as { assetId?: unknown }).assetId === 'string',
          );
        }
      } catch {
        previousBindings = [];
      }
    }
    if (!previousBindings.length)
      throw new AgentError('REVERT_UNAVAILABLE', '当前四视图没有可还原的精修前原图。');
    const assets = new AssetService(project.db);
    for (const item of previousBindings) {
      const asset = assets.get(projectId, item.assetId);
      if (asset.deletedAt || asset.lifecycleState !== 'ACTIVE')
        throw new AgentError('REVERT_UNAVAILABLE', '精修前的原图资产已被移除，无法还原。');
    }
    project.db.transaction(() => {
      const txBindings = new CharacterAssetService(
        project.db,
        new AssetReferenceService(project.db),
      );
      for (const item of previousBindings) {
        const prior = txBindings.listStateReferences(projectId, stateId, item.role).references;
        txBindings.bindAssetToState(projectId, item.assetId, stateId, item.role, {
          source: 'reverted-from-nano-refine',
        });
        for (const ref of prior)
          txBindings.unbindAssetFromState(projectId, ref.referenceId);
      }
    })();
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed()) window.webContents.send('hairuibo:agent:assets-changed');
    return {
      stateId,
      reverted: true,
      sheetAssetId: previousBindings.find((item) => item.role === 'TURNAROUND')?.assetId,
    };
  };
  const generateTracked = (input: ThreeViewInput, signal: AbortSignal): Promise<ThreeViewResult> =>
    trackImageWork(input.projectId, '生成角色四视图', '角色库', signal, () =>
      generate(input, signal),
    );
  const refineTracked = (input: RefineSheetInput, signal: AbortSignal): Promise<RefineSheetResult> =>
    trackImageWork(input.projectId, '角色图片精修', 'Antigravity Nano', signal, () =>
      executeRefineSheet(input, signal),
    );
  async function saveGeneratedImage(
    projectId: string,
    image: GeneratedImage,
    { name, storyId, workEntryId }: { name?: string; storyId?: string; workEntryId?: string },
    signal: AbortSignal,
    expectedWorkId?: string,
    nanoSourceAssetId?: string,
  ): Promise<{ saved: true; assetId: string; storyId?: string; workEntryId?: string }> {
    const project = agentProject(projectId);
    if (project.readOnly) throw new AgentError('PROJECT_READ_ONLY', '当前项目只读。');
    let entryRow: { id: string; workId: string; libraryKey: string; name: string } | undefined;
    const check = (): void => {
      signal.throwIfAborted();
      project.check();
      if (storyId && !new StoryRepository(project.db).findByIdAndProject(storyId, projectId))
        throw new AgentError('STORY_NOT_FOUND', '当前项目内找不到要设置海报的作品。');
      if (workEntryId) {
        entryRow = project.db
          .prepare(
            `SELECT id, work_id AS workId, library_key AS libraryKey, name
             FROM t_work_entry WHERE id = ? AND project_id = ? LIMIT 1`,
          )
          .get(workEntryId, projectId) as
          | { id: string; workId: string; libraryKey: string; name: string }
          | undefined;
        if (!entryRow || (expectedWorkId && entryRow.workId !== expectedWorkId))
          throw new AgentError('WORK_ENTRY_NOT_FOUND', '当前项目内找不到目标场景/道具/服装条目。');
      }
    };
    check();
    const importer = new AssetImportService(project.db, { projectRoot: project.projectRoot });
    const filename = `generated-image.${image.extension}`;
    const staged = await importer.stageBytes(image.bytes, filename, {
      sizeBytes: image.bytes.length,
      sha256: createHash('sha256').update(image.bytes).digest('hex'),
    });
    try {
      check();
      const defaultName = storyId ? '作品海报' : entryRow?.name ?? filename;
      const entryTag =
        entryRow?.libraryKey === 'SCENE'
          ? 'scene'
          : entryRow?.libraryKey === 'PROP'
            ? 'prop'
            : entryRow?.libraryKey === 'COSTUME'
              ? 'costume'
              : undefined;
      const imported = await importer.importStaged(projectId, staged, {
        name: name ?? defaultName,
        duplicateDecision: 'SKIP',
        ...(storyId
          ? { tags: ['kind:poster'] }
          : entryTag
            ? { tags: [`${entryTag}:${entryRow!.name}`] }
            : {}),
      });
      check();
      if (imported.status !== 'IMPORTED' && imported.status !== 'SKIPPED_DUPLICATE')
        throw new AgentError('IMAGE_IMPORT_FAILED', '生成图片未能入库。');
      const refs = new AssetReferenceService(project.db);
      if (storyId) {
        project.db.transaction(() => {
          const prior = refs.list(projectId, undefined, 'STORY', storyId, 'POSTER').references;
          if (!prior.some((ref) => ref.assetId === imported.assetId))
            refs.attach(projectId, imported.assetId, 'STORY', 'STORY', storyId, 'POSTER');
          for (const ref of prior)
            if (ref.assetId !== imported.assetId) refs.detach(projectId, ref.referenceId);
        })();
      }
      if (workEntryId) {
        project.db.transaction(() => {
          const priorCovers = refs.list(
            projectId,
            undefined,
            'WORK_ENTRY',
            workEntryId,
            'COVER',
          ).references;
          if (nanoSourceAssetId) {
            const fromCover = priorCovers.length === 1 && priorCovers[0]?.assetId === nanoSourceAssetId;
            const fromReference = !priorCovers.length && refs.list(
              projectId, nanoSourceAssetId, 'WORK_ENTRY', workEntryId, 'REFERENCE',
            ).references.length > 0;
            if (!fromCover && !fromReference)
              throw new AgentError('WORK_REFERENCE_CHANGED', '主图已变化，原有绑定未被替换。');
            if (imported.assetId === nanoSourceAssetId)
              throw new AgentError('NANO_REFINE_UNCHANGED', '精修后图片和原图相同。');
            refs.attach(projectId, imported.assetId, 'DATABASE', 'WORK_ENTRY', workEntryId, 'COVER', {
              source: 'nano-refined-reference', originalAssetId: nanoSourceAssetId,
            });
          } else if (!priorCovers.some((ref) => ref.assetId === imported.assetId)) {
            const role = expectedWorkId && priorCovers.length ? 'REFERENCE' : 'COVER';
            const isAlreadyAttached = expectedWorkId && refs.list(
              projectId, imported.assetId, 'WORK_ENTRY', workEntryId, role,
            ).references.length > 0;
            if (!isAlreadyAttached)
              refs.attach(projectId, imported.assetId, 'DATABASE', 'WORK_ENTRY', workEntryId, role);
          }
          if (expectedWorkId && !nanoSourceAssetId) return;
          for (const ref of priorCovers) {
            if (ref.assetId !== imported.assetId) {
              refs.detach(projectId, ref.referenceId);
              const allForAsset = refs.list(
                projectId,
                ref.assetId,
                'WORK_ENTRY',
                workEntryId,
              ).references;
              if (!allForAsset.some((existing) => existing.role === 'REFERENCE')) {
                refs.attach(projectId, ref.assetId, 'DATABASE', 'WORK_ENTRY', workEntryId, 'REFERENCE');
              }
            }
          }
        })();
      }
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isDestroyed()) continue;
        window.webContents.send('hairuibo:agent:assets-changed');
        if (storyId)
          window.webContents.send('hairuibo:agent:creative-changed', {
            projectId,
            module: 'assets',
            action: 'save_work_poster',
            storyId,
          });
        if (workEntryId)
          window.webContents.send('hairuibo:agent:creative-changed', {
            projectId,
            module: 'database',
            action: 'save_work_entry_image',
            workEntryId,
          });
      }
      return {
        saved: true,
        assetId: imported.assetId,
        ...(storyId ? { storyId } : {}),
        ...(workEntryId ? { workEntryId } : {}),
      };
    } finally {
      await importer.discardStaged(staged);
    }
  }
  const readVoiceCredentials = (): VoiceEngineCredentials =>
    typeof (settings as Partial<AgentSettings>).voiceEngineCredentials === 'function'
      ? settings.voiceEngineCredentials()
      : {
          preferredProvider: 'auto',
          volcengine: {
            enabled: false,
            appId: '',
            accessToken: null,
            cluster: 'volcano_tts',
            resourceId: 'volc.service_type.10029',
            endpoint: 'https://openspeech.bytedance.com/api/v1/tts',
          },
          openSource: {
            enabled: false,
            engine: 'cosyvoice2',
            baseUrl: 'http://127.0.0.1:9880',
            apiMode: 'cosyvoice',
          },
        };
  async function persistCharacterVoiceAssets(params: {
    readonly projectId: string;
    readonly characterId: string;
    readonly stateId: string;
    readonly workId?: string;
    readonly wavBytes: Buffer;
    readonly uploadedAudioAssetId?: string;
    readonly uploadedMimeType?: string | null;
    readonly audioSource: VoiceprintAudioSource;
    readonly voiceGender: 'male' | 'female';
    readonly speakerId?: string;
    readonly speakerLabel: string;
    readonly warning?: string;
    readonly designPrompt: string;
    readonly sampleLine: string;
    readonly provider: CharacterVoiceIdentity['provider'];
    readonly externalVoiceId?: string;
    readonly defaultEmotion?: string;
    readonly ageGroup?: string;
    readonly designSeed?: number;
    readonly isPlaceholder?: boolean;
    readonly speedRatio: number;
    readonly pitchShiftSemitones: number;
    readonly profile: ReturnType<typeof deriveVoiceAcousticProfile>;
    readonly signal: AbortSignal;
  }): Promise<VoiceLockCharacterSeedResult> {
    const project = agentProject(params.projectId);
    const charService = new CharacterService(project.db);
    const stateRepo = new CharacterStateRepository(project.db);
    const character = charService.getCharacter(params.projectId, params.characterId);
    const state = stateRepo.findById(params.stateId);
    if (!state || state.characterId !== character.id) {
      throw new AgentError('CHARACTER_STATE_NOT_FOUND', '找不到目标角色或角色状态。');
    }
    params.signal.throwIfAborted();
    const rendered = renderVoiceprintPngFromAudio({
      characterName: character.name,
      stateName: state.name,
      profile: params.profile,
      audioBytes: params.wavBytes,
      mimeType: params.uploadedMimeType ?? null,
    });
    const pngBytes = rendered.pngBytes;
    const measuredBaseFreqHz = rendered.measuredF0Hz;
    const effectiveTimbreLabel = params.designPrompt
      ? `${params.voiceGender === 'male' ? '男声' : '女声'} · ${params.designPrompt.slice(0, 48)}`
      : params.profile.timbreLabel.replace(/F0 \d+Hz/, `F0 ${measuredBaseFreqHz}Hz`);
    project.check();
    const importer = new AssetImportService(project.db, { projectRoot: project.projectRoot });
    const importBinary = async (
      bytes: Buffer,
      filename: string,
      assetName: string,
      tags: string[],
    ): Promise<string> => {
      const staged = await importer.stageBytes(bytes, filename, {
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
      try {
        project.check();
        params.signal.throwIfAborted();
        const imported = await importer.importStaged(params.projectId, staged, {
          name: assetName,
          duplicateDecision: 'SKIP',
          tags,
        });
        if (imported.status !== 'IMPORTED' && imported.status !== 'SKIPPED_DUPLICATE') {
          throw new AgentError('VOICEPRINT_IMPORT_FAILED', '声纹或语音资产入库失败。');
        }
        return imported.assetId;
      } finally {
        await importer.discardStaged(staged);
      }
    };
    const charTag = [...`character:${character.name}`].slice(0, 24).join('');
    const charSlug = character.id.slice(0, 8);
    const voiceprintAssetId = await importBinary(
      pngBytes,
      `voiceprint-${charSlug}.png`,
      `${character.name}·${state.name}声纹图`,
      ['kind:voiceprint', charTag],
    );
    const audioAssetId = params.uploadedAudioAssetId
      ? params.uploadedAudioAssetId
      : await importBinary(
          params.wavBytes,
          `voice-sample-${charSlug}.wav`,
          `${character.name}·${state.name}黄金声纹种子`,
          ['kind:voice-sample', charTag],
        );
    project.check();
    params.signal.throwIfAborted();
    const charAssets = new CharacterAssetService(project.db, new AssetReferenceService(project.db));
    const refs = new AssetReferenceService(project.db);
    let voiceprintReferenceId = '';
    let audioReferenceId = '';
    let soundWorkEntryId: string | null = null;
    let soundEntryName: string | null = null;
    const voiceIdentity: CharacterVoiceIdentity = {
      provider: params.provider,
      designPrompt: params.designPrompt,
      seedAudioAssetId: audioAssetId,
      voiceprintImageAssetId: voiceprintAssetId,
      ...(params.externalVoiceId ? { externalVoiceId: params.externalVoiceId } : {}),
      ...(params.defaultEmotion ? { defaultEmotion: params.defaultEmotion } : {}),
      speedRatio: Math.max(0.7, Math.min(1.4, params.speedRatio)),
      pitchShiftSemitones: Math.max(-4, Math.min(4, params.pitchShiftSemitones)),
      sampleLine: params.sampleLine,
      baseFreqHz: measuredBaseFreqHz,
      speakerLabel: params.speakerLabel,
      voiceGender: params.voiceGender,
      ...(params.ageGroup ? { ageGroup: params.ageGroup } : {}),
      ...(params.designSeed !== undefined ? { designSeed: params.designSeed } : {}),
      ...(params.isPlaceholder !== undefined ? { isPlaceholder: params.isPlaceholder } : {}),
      lockedAt: new Date().toISOString(),
    };
    project.db.transaction(() => {
      const replaceStateRole = (
        role: 'VOICEPRINT' | 'VOICE_SAMPLE',
        assetId: string,
      ): string => {
        const existing = charAssets.listStateReferences(params.projectId, state.id, role).references;
        for (const item of existing) {
          if (item.assetId !== assetId) {
            charAssets.unbindAssetFromState(params.projectId, item.referenceId);
          }
        }
        const kept = existing.find((item) => item.assetId === assetId);
        if (kept) return kept.referenceId;
        return charAssets.bindAssetToState(params.projectId, assetId, state.id, role, {
          source: 'voiceprint-generator',
          characterId: character.id,
          stateId: state.id,
          baseFreqHz: measuredBaseFreqHz,
          timbreLabel: effectiveTimbreLabel,
          audioSource: params.audioSource,
          voiceGender: params.voiceGender,
          ...(params.speakerId ? { speakerId: params.speakerId } : {}),
          speakerLabel: params.speakerLabel,
          provider: params.provider,
        }).referenceId;
      };
      voiceprintReferenceId = replaceStateRole('VOICEPRINT', voiceprintAssetId);
      audioReferenceId = replaceStateRole('VOICE_SAMPLE', audioAssetId);
      let metaObj: Record<string, unknown> = {};
      if (state.metadata) {
        try {
          const decoded = JSON.parse(state.metadata);
          if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
            metaObj = decoded as Record<string, unknown>;
          }
        } catch {
          metaObj = {};
        }
      }
      const existingCards = Array.isArray(metaObj['relatedAssetCards'])
        ? [...(metaObj['relatedAssetCards'] as Record<string, unknown>[])]
        : [
            { id: 'clothing', role: 'OUTFIT_DETAIL', referenceId: null },
            { id: 'item', role: 'PROP', referenceId: null },
          ];
      const upsertCard = (card: {
        id: string;
        role: string;
        referenceId: string;
        label: string;
        notes: string;
      }): void => {
        const idx = existingCards.findIndex(
          (item) =>
            item['id'] === card.id ||
            item['referenceId'] === card.referenceId ||
            item['role'] === card.role,
        );
        if (idx >= 0) existingCards[idx] = { ...existingCards[idx], ...card };
        else existingCards.push(card);
      };
      upsertCard({
        id: 'voiceprint',
        role: 'VOICEPRINT',
        referenceId: voiceprintReferenceId,
        label: `${character.name}声纹图`,
        notes: `${params.speakerLabel} · ${effectiveTimbreLabel} · 示例台词：「${params.sampleLine}」`,
      });
      upsertCard({
        id: 'voice-sample',
        role: 'VOICE_SAMPLE',
        referenceId: audioReferenceId,
        label: `${character.name}黄金声纹种子`,
        notes: `${params.speakerLabel} · 基频 ${measuredBaseFreqHz}Hz`,
      });
      charService.updateState(params.projectId, state.id, {
        metadata: JSON.stringify({
          ...metaObj,
          voiceIdentity,
          relatedAssetCards: existingCards,
        }),
      });
      if (params.projectId !== GENERAL_LIBRARY_PROJECT_ID) {
        const resolvedWorkId =
          params.workId ??
          (
            project.db
              .prepare(
                `SELECT story_id AS workId FROM t_work_link
                 WHERE project_id = ? AND collection_id = ? LIMIT 1`,
              )
              .get(params.projectId, character.collectionId) as { workId?: string } | undefined
          )?.workId ??
          (
            project.db
              .prepare(
                `SELECT id AS workId FROM t_story
                 WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1`,
              )
              .get(params.projectId) as { workId?: string } | undefined
          )?.workId ??
          null;
        if (resolvedWorkId) {
          const entries = new WorkEntryService(project.db);
          const list = entries.list({
            projectId: params.projectId,
            workId: resolvedWorkId,
            libraryKey: 'SOUND',
            limit: 100,
          });
          const candidates =
            list.total > list.entries.length
              ? entries.list({
                  projectId: params.projectId,
                  workId: resolvedWorkId,
                  libraryKey: 'SOUND',
                  query: character.name,
                  limit: 100,
                }).entries
              : list.entries;
          const targetName = `${character.name}（声纹）`;
          const existingEntry =
            candidates.find((item) => item.fields['characterId'] === character.id) ??
            candidates.find(
              (item) => item.name === targetName || item.name === `${character.name}声纹`,
            );
          const nextFields: Record<string, string> = {
            ...(existingEntry?.fields ?? {}),
            usageNotes: `使用声线：${params.speakerLabel}；基频 F0 ${measuredBaseFreqHz}Hz（参考音域 ${params.profile.pitchRangeHz[0]}-${params.profile.pitchRangeHz[1]}Hz），音色特征：${effectiveTimbreLabel}。`,
            promptDescription: `音色特征：${effectiveTimbreLabel}；声线来源：${params.speakerLabel}；示例台词：「${params.sampleLine}」`,
            characterId: character.id,
            stateId: state.id,
            voiceprintAssetId,
            audioAssetId,
            baseFreqHz: String(measuredBaseFreqHz),
            timbreLabel: effectiveTimbreLabel,
            audioSource: params.audioSource,
            voiceGender: params.voiceGender,
            speakerLabel: params.speakerLabel,
            voiceProvider: params.provider,
            designPrompt: params.designPrompt,
            ...(params.externalVoiceId ? { externalVoiceId: params.externalVoiceId } : {}),
            ...(params.speakerId ? { speakerId: params.speakerId } : {}),
          };
          const payload = {
            categoryPath:
              existingEntry?.categoryPath.length ? existingEntry.categoryPath : ['角色声纹'],
            name: targetName,
            description: `角色「${character.name}」专属声纹种子与频谱卡（${params.speakerLabel} · ${effectiveTimbreLabel}）。`,
            fields: nextFields,
            tags: ['voiceprint', [...`character:${character.name}`].slice(0, 24).join('')],
          };
          const savedEntry = existingEntry
            ? entries.update(params.projectId, existingEntry.id, payload)
            : entries.create(params.projectId, resolvedWorkId, 'SOUND', payload);
          soundWorkEntryId = savedEntry.id;
          soundEntryName = savedEntry.name;
          const existingRefs = refs.list(
            params.projectId,
            undefined,
            'WORK_ENTRY',
            savedEntry.id,
          ).references;
          for (const ref of existingRefs) {
            if (ref.assetId !== voiceprintAssetId && ref.assetId !== audioAssetId) {
              refs.detach(params.projectId, ref.referenceId);
            }
          }
          if (
            !existingRefs.some(
              (ref) => ref.assetId === voiceprintAssetId && ref.role === 'COVER',
            )
          ) {
            refs.attach(
              params.projectId,
              voiceprintAssetId,
              'DATABASE',
              'WORK_ENTRY',
              savedEntry.id,
              'COVER',
              {
                source: 'voiceprint-generator',
                stateLabel: `${state.name}声纹图`,
                note: `${params.speakerLabel} · ${effectiveTimbreLabel}`,
              },
            );
          }
          if (
            !existingRefs.some(
              (ref) => ref.assetId === audioAssetId && ref.role === 'REFERENCE',
            )
          ) {
            refs.attach(
              params.projectId,
              audioAssetId,
              'DATABASE',
              'WORK_ENTRY',
              savedEntry.id,
              'REFERENCE',
              {
                source: 'voiceprint-generator',
                stateLabel: `${state.name}黄金声纹种子`,
                note: `${params.speakerLabel} · 「${params.sampleLine}」`,
              },
            );
          }
        }
      }
    })();
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('hairuibo:agent:assets-changed', {
          projectId: params.projectId,
        });
        window.webContents.send('hairuibo:agent:creative-changed', {
          projectId: params.projectId,
          module: 'characters',
          action: 'generateCharacterVoiceprint',
        });
      }
    }
    return {
      saved: true,
      characterId: character.id,
      stateId: state.id,
      voiceprintAssetId,
      voiceprintReferenceId,
      audioAssetId,
      audioReferenceId,
      soundWorkEntryId,
      soundEntryName,
      timbreLabel: effectiveTimbreLabel,
      baseFreqHz: measuredBaseFreqHz,
      audioSource: params.audioSource,
      voiceGender: params.voiceGender,
      ...(params.speakerId ? { speakerId: params.speakerId } : {}),
      speakerLabel: params.speakerLabel,
      ...(params.warning ? { warning: params.warning } : {}),
      voiceIdentity,
    };
  }
  async function voiceDesignPreview(
    rawInput: VoiceDesignPreviewInput,
    signal: AbortSignal,
  ): Promise<VoiceDesignPreviewResult> {
    try {
      const parsed = voiceDesignPreviewSchema.parse(rawInput);
      const project = agentProject(parsed.projectId);
      const charService = new CharacterService(project.db);
      const stateRepo = new CharacterStateRepository(project.db);
      const character = charService.getCharacter(parsed.projectId, parsed.characterId);
      const targetStateId = parsed.stateId ?? character.defaultStateId;
      const state = targetStateId ? stateRepo.findById(targetStateId) : null;
      if (!state || state.characterId !== character.id) {
        throw new AgentError('CHARACTER_STATE_NOT_FOUND', '找不到目标角色或角色状态。');
      }
      const effectiveProfile = charService.getEffectiveProfile(parsed.projectId, character.id, state.id);
      const acoustic = deriveVoiceAcousticProfile({
        name: character.name,
        roleLabel: character.roleLabel,
        gender: parsed.gender ?? effectiveProfile.profileFields?.['gender'] ?? null,
        ageLabel: effectiveProfile.ageLabel ?? state.ageLabel ?? null,
        ...(parsed.ageGroup ? { ageGroup: parsed.ageGroup } : {}),
        voiceTimbre: parsed.designPrompt,
        customPrompt: parsed.sampleLine,
      });
      const registry = new VoiceProviderRegistry(readVoiceCredentials(), {
        ttsRoot: options?.voiceprintTtsRoot?.() ?? resolveVoiceprintTtsRoot(),
        userDataPath: options?.userDataPath?.() ?? null,
      });
      const candidates = await registry.designVoiceCandidates({
        projectId: parsed.projectId,
        characterId: character.id,
        stateId: state.id,
        name: character.name,
        gender: acoustic.gender,
        ageGroup: parsed.ageGroup ?? acoustic.ageGroup,
        designPrompt: parsed.designPrompt,
        sampleLine: parsed.sampleLine,
        ...(parsed.defaultEmotion ? { defaultEmotion: parsed.defaultEmotion } : {}),
        ...(parsed.speedRatio !== undefined ? { speedRatio: parsed.speedRatio } : {}),
        ...(parsed.pitchShiftSemitones !== undefined
          ? { pitchShiftSemitones: parsed.pitchShiftSemitones }
          : {}),
        ...(parsed.providerOverride ? { providerOverride: parsed.providerOverride } : {}),
        ...(parsed.externalVoiceId ? { externalVoiceId: parsed.externalVoiceId } : {}),
        signal,
      });
      const previewToken = randomUUID();
      sharedVoicePreviewCache.put({
        previewToken,
        projectId: parsed.projectId,
        characterId: character.id,
        stateId: state.id,
        designPrompt: parsed.designPrompt,
        sampleLine: parsed.sampleLine,
        ...(parsed.defaultEmotion ? { defaultEmotion: parsed.defaultEmotion } : {}),
        gender: acoustic.gender,
        candidates,
      });
      return {
        previewToken,
        designPrompt: parsed.designPrompt,
        sampleLine: parsed.sampleLine,
        voiceGender: acoustic.gender,
        candidates: candidates.map((c) => ({
          candidateId: c.candidateId,
          label: c.label,
          directionHint: c.directionHint,
          provider: c.provider,
          audioSource: c.audioSource,
          audioBase64: c.wavBytes.toString('base64'),
          mimeType: 'audio/wav',
          durationMs: c.durationMs,
          baseFreqHz: c.baseFreqHz,
          ...(c.speakerId ? { speakerId: c.speakerId } : {}),
          speakerLabel: c.speakerLabel,
          ...(c.externalVoiceId ? { externalVoiceId: c.externalVoiceId } : {}),
          ...(c.designSeed !== undefined ? { designSeed: c.designSeed } : {}),
          ...(c.isPlaceholder !== undefined ? { isPlaceholder: c.isPlaceholder } : {}),
          speedRatio: c.speedRatio,
          pitchShiftSemitones: c.pitchShiftSemitones,
          voiceGender: c.voiceGender,
          ...(c.warning ? { warning: c.warning } : {}),
        })),
      };
    } catch (error) {
      if (error instanceof HairuiboError) {
        throw new AgentError(error.code, error.message);
      }
      throw error;
    }
  }
  async function voiceLockCharacterSeed(
    rawInput: VoiceLockCharacterSeedInput,
    signal: AbortSignal,
  ): Promise<VoiceLockCharacterSeedResult> {
    try {
      const parsed = voiceLockCharacterSeedSchema.parse(rawInput);
      const project = agentProject(parsed.projectId);
      if (project.readOnly) {
        throw new AgentError('PROJECT_READ_ONLY', '当前项目处于只读模式，不能锁定角色声纹。');
      }
      const charService = new CharacterService(project.db);
      const stateRepo = new CharacterStateRepository(project.db);
      const character = charService.getCharacter(parsed.projectId, parsed.characterId);
      const targetStateId = parsed.stateId ?? character.defaultStateId;
      const state = targetStateId ? stateRepo.findById(targetStateId) : null;
      if (!state || state.characterId !== character.id) {
        throw new AgentError('CHARACTER_STATE_NOT_FOUND', '找不到目标角色或角色状态。');
      }
      const effectiveProfile = charService.getEffectiveProfile(parsed.projectId, character.id, state.id);
      if (parsed.uploadedAudioAssetId) {
        signal.throwIfAborted();
        const existingAudio = new AssetService(project.db).get(
          parsed.projectId,
          parsed.uploadedAudioAssetId,
        );
        if (
          existingAudio.type !== 'AUDIO' ||
          existingAudio.deletedAt ||
          existingAudio.lifecycleState !== 'ACTIVE' ||
          !existingAudio.currentVersionId ||
          (existingAudio.sizeBytes ?? 0) > 32 * 1024 * 1024
        ) {
          throw new AgentError('AUDIO_ASSET_INVALID', '指定的语音资产不存在或不是有效的音频文件。');
        }
        const audioContent = await new AssetVersionContentService(project.db, {
          projectRoot: project.projectRoot,
        }).readExactVersion(
          {
            projectId: parsed.projectId,
            assetId: existingAudio.assetId,
            assetVersionId: existingAudio.currentVersionId,
          },
          { signal },
        );
        const rawAudioBytes = Buffer.from(audioContent.bytes);
        const convertedWav = await convertAudioBufferToWavIfNeeded(rawAudioBytes, {
          mimeType: existingAudio.mimeType ?? null,
          userDataPath: options?.userDataPath?.() ?? null,
          signal,
        });
        const processedWav = trimSilenceAndNormalizeWav(convertedWav);
        const reencodedWav = isValidRiffWave(processedWav) && !processedWav.equals(rawAudioBytes);
        const wavBytes = processedWav;
        const designPrompt =
          parsed.designPrompt?.trim() ||
          effectiveProfile.profileFields?.['voiceTimbre']?.trim() ||
          '参考干音零样本声纹克隆';
        const sampleLine =
          parsed.sampleLine?.trim() ||
          effectiveProfile.profileFields?.['catchphrase']?.trim() ||
          `我是${character.name}。`;
        const profile = deriveVoiceAcousticProfile({
          name: character.name,
          roleLabel: character.roleLabel,
          gender: parsed.gender ?? effectiveProfile.profileFields?.['gender'] ?? null,
          ageLabel: effectiveProfile.ageLabel ?? state.ageLabel ?? null,
          ...(parsed.ageGroup ? { ageGroup: parsed.ageGroup } : {}),
          voiceTimbre: designPrompt,
          customPrompt: sampleLine,
        });
        return persistCharacterVoiceAssets({
          projectId: parsed.projectId,
          characterId: character.id,
          stateId: state.id,
          ...(parsed.workId ? { workId: parsed.workId } : {}),
          wavBytes,
          ...(reencodedWav ? {} : { uploadedAudioAssetId: existingAudio.assetId }),
          uploadedMimeType: reencodedWav ? 'audio/wav' : (existingAudio.mimeType ?? null),
          audioSource: 'uploaded-audio',
          voiceGender: parsed.gender ?? profile.gender,
          speakerLabel: `参考干声 (${existingAudio.name})`,
          designPrompt,
          sampleLine,
          provider: parsed.externalVoiceId?.trim() ? 'volcengine_seed_tts' : 'uploaded_seed',
          ...(parsed.externalVoiceId?.trim() ? { externalVoiceId: parsed.externalVoiceId.trim() } : {}),
          ...(parsed.defaultEmotion?.trim() ? { defaultEmotion: parsed.defaultEmotion.trim() } : {}),
          ...(parsed.ageGroup ? { ageGroup: parsed.ageGroup } : {}),
          isPlaceholder: false,
          speedRatio: parsed.speedRatio ?? 1.0,
          pitchShiftSemitones: parsed.pitchShiftSemitones ?? 0,
          profile,
          signal,
        });
      }
      if (!parsed.previewToken || !parsed.candidateId) {
        throw new AgentError('VOICE_CANDIDATE_REQUIRED', '请先试听并选择候选音色，或上传参考干音。');
      }
      const hit = sharedVoicePreviewCache.getCandidate(
        parsed.previewToken,
        parsed.candidateId,
        parsed.projectId,
        character.id,
      );
      if (!hit) {
        throw new AgentError('VOICE_PREVIEW_EXPIRED', '试听候选已过期，请重新点击生成 3 款候选音色。');
      }
      const finalSpeed = parsed.speedRatio ?? hit.candidate.speedRatio;
      const finalPitch = parsed.pitchShiftSemitones ?? hit.candidate.pitchShiftSemitones;
      const tunedBytes =
        (parsed.speedRatio !== undefined && Math.abs(parsed.speedRatio - hit.candidate.speedRatio) > 0.01) ||
        (parsed.pitchShiftSemitones !== undefined &&
          Math.abs(parsed.pitchShiftSemitones - hit.candidate.pitchShiftSemitones) > 0.05)
          ? applySpeedAndPitchWav(hit.candidate.wavBytes, {
              speedRatio: finalSpeed / Math.max(0.7, hit.candidate.speedRatio),
              pitchShiftSemitones: finalPitch - hit.candidate.pitchShiftSemitones,
              allowRelativeRange: true,
            })
          : hit.candidate.wavBytes;
      const designPrompt = parsed.designPrompt?.trim() || hit.entry.designPrompt;
      const sampleLine = parsed.sampleLine?.trim() || hit.entry.sampleLine;
      const profile = deriveVoiceAcousticProfile({
        name: character.name,
        roleLabel: character.roleLabel,
        gender: parsed.gender ?? hit.candidate.voiceGender,
        ageLabel: effectiveProfile.ageLabel ?? state.ageLabel ?? null,
        voiceTimbre: designPrompt,
        customPrompt: sampleLine,
      });
      return persistCharacterVoiceAssets({
        projectId: parsed.projectId,
        characterId: character.id,
        stateId: state.id,
        ...(parsed.workId ? { workId: parsed.workId } : {}),
        wavBytes: isValidRiffWave(tunedBytes) ? tunedBytes : hit.candidate.wavBytes,
        audioSource: hit.candidate.audioSource,
        voiceGender: hit.candidate.voiceGender,
        ...(hit.candidate.speakerId ? { speakerId: hit.candidate.speakerId } : {}),
        speakerLabel: hit.candidate.speakerLabel,
        ...(hit.candidate.warning ? { warning: hit.candidate.warning } : {}),
        designPrompt,
        sampleLine,
        provider: hit.candidate.provider,
        ...(hit.candidate.externalVoiceId ? { externalVoiceId: hit.candidate.externalVoiceId } : {}),
        ...(parsed.defaultEmotion?.trim() || hit.entry.defaultEmotion
          ? { defaultEmotion: parsed.defaultEmotion?.trim() || hit.entry.defaultEmotion }
          : {}),
        ...(parsed.ageGroup ? { ageGroup: parsed.ageGroup } : {}),
        ...(hit.candidate.designSeed !== undefined ? { designSeed: hit.candidate.designSeed } : {}),
        ...(hit.candidate.isPlaceholder !== undefined
          ? { isPlaceholder: hit.candidate.isPlaceholder }
          : {}),
        speedRatio: finalSpeed,
        pitchShiftSemitones: finalPitch,
        profile,
        signal,
      });
    } catch (error) {
      if (error instanceof HairuiboError) {
        throw new AgentError(error.code, error.message);
      }
      throw error;
    }
  }
  async function generateCharacterVoiceprint(
    rawInput: VoiceprintInput,
    signal: AbortSignal,
  ): Promise<VoiceprintResult> {
    try {
      const parsed = voiceprintSchema.parse(rawInput);
      const project = agentProject(parsed.projectId);
      if (project.readOnly) {
        throw new AgentError('PROJECT_READ_ONLY', '当前项目处于只读模式，不能生成角色声纹。');
      }
      const charService = new CharacterService(project.db);
      const stateRepo = new CharacterStateRepository(project.db);
      const character = charService.getCharacter(parsed.projectId, parsed.characterId);
      const targetStateId = parsed.stateId ?? character.defaultStateId;
      const state = targetStateId ? stateRepo.findById(targetStateId) : null;
      if (!state || state.characterId !== character.id) {
        throw new AgentError('CHARACTER_STATE_NOT_FOUND', '找不到目标角色或角色状态。');
      }
      const effectiveProfile = charService.getEffectiveProfile(parsed.projectId, character.id, state.id);
      const designPrompt =
        parsed.voiceDesignPrompt?.trim() ||
        [
          effectiveProfile.profileFields?.['voiceTimbre'] ??
            effectiveProfile.baseVoiceReference ??
            '',
          effectiveProfile.corePersonality ?? '',
          effectiveProfile.baseSpeechStyle ?? '',
        ]
          .filter(Boolean)
          .join('；') ||
        `${character.name}角色声线`;
      const profile = deriveVoiceAcousticProfile({
        name: character.name,
        roleLabel: character.roleLabel,
        gender: parsed.gender ?? effectiveProfile.profileFields?.['gender'] ?? null,
        ageLabel: effectiveProfile.ageLabel ?? state.ageLabel ?? null,
        ageGroup: parsed.ageGroup ?? null,
        identity: effectiveProfile.profileFields?.['identity'] ?? character.identity ?? null,
        biography: effectiveProfile.coreBiography ?? null,
        voiceTimbre:
          effectiveProfile.profileFields?.['voiceTimbre'] ??
          effectiveProfile.baseVoiceReference ??
          null,
        speechPace: effectiveProfile.profileFields?.['speechPace'] ?? null,
        personality: effectiveProfile.corePersonality ?? null,
        speechStyle: effectiveProfile.baseSpeechStyle ?? null,
        customPrompt:
          parsed.sampleText ?? effectiveProfile.profileFields?.['catchphrase'] ?? null,
        speakerId: parsed.speakerId ?? null,
      });
      let wavBytes: Buffer;
      let audioSource: VoiceprintAudioSource;
      let voiceGender: 'male' | 'female' = profile.gender;
      let speakerId: string | undefined;
      let speakerLabel: string;
      let warning: string | undefined;
      let uploadedMimeType: string | null = null;
      let provider: CharacterVoiceIdentity['provider'] = 'kokoro_local';
      let externalVoiceId: string | undefined;
      let designSeed: number | undefined;
      let isPlaceholder: boolean | undefined;
      if (parsed.audioAssetId) {
        signal.throwIfAborted();
        const existingAudio = new AssetService(project.db).get(
          parsed.projectId,
          parsed.audioAssetId,
        );
        if (
          existingAudio.type !== 'AUDIO' ||
          existingAudio.deletedAt ||
          existingAudio.lifecycleState !== 'ACTIVE' ||
          !existingAudio.currentVersionId ||
          (existingAudio.sizeBytes ?? 0) > 32 * 1024 * 1024
        ) {
          throw new AgentError('AUDIO_ASSET_INVALID', '指定的语音资产不存在或不是有效的音频文件。');
        }
        uploadedMimeType = existingAudio.mimeType ?? null;
        const audioContent = await new AssetVersionContentService(project.db, {
          projectRoot: project.projectRoot,
        }).readExactVersion(
          {
            projectId: parsed.projectId,
            assetId: existingAudio.assetId,
            assetVersionId: existingAudio.currentVersionId,
          },
          { signal },
        );
        wavBytes = Buffer.from(audioContent.bytes);
        audioSource = 'uploaded-audio';
        provider = 'uploaded_seed';
        isPlaceholder = false;
        speakerLabel = `用户上传真人音频 (${existingAudio.name})`;
      } else {
        signal.throwIfAborted();
        const creds = readVoiceCredentials();
        const hasDesignChannel = Boolean(
          (creds.cloudVoiceDesign?.enabled && creds.cloudVoiceDesign.apiKey?.trim()) ||
            (creds.volcengine.enabled && creds.volcengine.appId.trim() && creds.volcengine.accessToken?.trim()) ||
            (creds.openSource.enabled && creds.openSource.baseUrl.trim()),
        );
        if (parsed.voiceDesignPrompt || hasDesignChannel) {
          const registry = new VoiceProviderRegistry(creds, {
            ttsRoot: options?.voiceprintTtsRoot?.() ?? resolveVoiceprintTtsRoot(),
            userDataPath: options?.userDataPath?.() ?? null,
          });
          const candidates = await registry.designVoiceCandidates({
            projectId: parsed.projectId,
            characterId: character.id,
            stateId: state.id,
            name: character.name,
            gender: profile.gender,
            ageGroup: parsed.ageGroup ?? profile.ageGroup,
            designPrompt,
            sampleLine: profile.sampleText,
            speedRatio:
              profile.speechRate === 'slow' ? 0.9 : profile.speechRate === 'fast' ? 1.12 : 1.0,
            pitchShiftSemitones: 0,
            seed: profile.seed,
            signal,
          });
          const picked = candidates[0];
          if (!picked) {
            throw new AgentError('VOICEPRINT_SYNTH_FAILED', '角色音色设计未返回可用候选音频。');
          }
          wavBytes = picked.wavBytes;
          audioSource = picked.audioSource;
          voiceGender = picked.voiceGender;
          speakerId = picked.speakerId;
          speakerLabel = picked.speakerLabel;
          warning = picked.warning;
          provider = picked.provider;
          externalVoiceId = picked.externalVoiceId;
          designSeed = picked.designSeed;
          isPlaceholder = picked.isPlaceholder;
        } else {
          let synthResult;
          try {
            synthResult = await synthesizeVoiceSampleWav(profile, {
              ttsRoot: options?.voiceprintTtsRoot?.() ?? resolveVoiceprintTtsRoot(),
              allowFormantFallback: Boolean(process.env['VITEST']),
              signal,
            });
          } catch (error) {
            if (signal.aborted) throw error;
            throw new AgentError(
              'VOICEPRINT_SYNTH_FAILED',
              '角色语音合成失败。请配置云端音色设计引擎（MiniMax / 火山 / CosyVoice 2）、安装本地 Kokoro 语音包或上传参考音频。',
            );
          }
          wavBytes = synthResult.wavBytes;
          audioSource = synthResult.source;
          voiceGender = synthResult.voiceGender;
          speakerId = synthResult.speakerId;
          speakerLabel = synthResult.speakerLabel;
          warning = synthResult.warning;
          isPlaceholder = true;
        }
        if (profile.genderSource === 'default') {
          const hint = `角色资料未填写性别，已按默认推演为${voiceGender === 'male' ? '男声' : '女声'}；若不符请在角色基础资料补充性别后重新生成。`;
          warning = warning ? `${warning} ${hint}` : hint;
        }
      }
      const speedRatio =
        profile.speechRate === 'slow' ? 0.9 : profile.speechRate === 'fast' ? 1.12 : 1.0;
      return await persistCharacterVoiceAssets({
        projectId: parsed.projectId,
        characterId: character.id,
        stateId: state.id,
        ...(parsed.workId ? { workId: parsed.workId } : {}),
        wavBytes,
        ...(parsed.audioAssetId ? { uploadedAudioAssetId: parsed.audioAssetId } : {}),
        uploadedMimeType,
        audioSource,
        voiceGender,
        ...(speakerId ? { speakerId } : {}),
        speakerLabel,
        ...(warning ? { warning } : {}),
        designPrompt,
        sampleLine: profile.sampleText,
        provider,
        ...(externalVoiceId ? { externalVoiceId } : {}),
        ...(parsed.ageGroup || profile.ageGroup
          ? { ageGroup: parsed.ageGroup ?? profile.ageGroup }
          : {}),
        ...(designSeed !== undefined ? { designSeed } : {}),
        ...(isPlaceholder !== undefined ? { isPlaceholder } : {}),
        speedRatio,
        pitchShiftSemitones: 0,
        profile,
        signal,
      });
    } catch (error) {
      if (error instanceof HairuiboError) {
        throw new AgentError(error.code, error.message);
      }
      throw error;
    }
  }
  async function exportVoiceSample(
    rawInput: ExportVoiceSampleInput,
    signal: AbortSignal,
  ): Promise<ExportVoiceSampleResult> {
    try {
      const parsed = exportVoiceSampleSchema.parse(rawInput);
      const project = agentProject(parsed.projectId);
      const asset = new AssetService(project.db).get(parsed.projectId, parsed.assetId);
      if (asset.type !== 'AUDIO' || asset.deletedAt || !asset.currentVersionId) {
        throw new AgentError('AUDIO_ASSET_INVALID', '目标角色音色参考音频不存在或已失效。');
      }
      if (typeof asset.sizeBytes !== 'number' || !Number.isFinite(asset.sizeBytes) ||
        asset.sizeBytes < 0 || asset.sizeBytes > 32 * 1024 * 1024) {
        throw new AgentError('AUDIO_ASSET_TOO_LARGE', '参考音频大小未知或超过 32MB 上限，无法导出。');
      }
      const content = await new AssetVersionContentService(project.db, {
        projectRoot: project.projectRoot,
      }).readExactVersion(
        {
          projectId: parsed.projectId,
          assetId: asset.assetId,
          assetVersionId: asset.currentVersionId,
        },
        { signal },
      );
      const wavBytes = await convertAudioBufferToWavIfNeeded(Buffer.from(content.bytes), {
        mimeType: asset.mimeType ?? null,
        userDataPath: options?.userDataPath?.() ?? null,
        signal,
      });
      const safeBase = (parsed.suggestedFileName || asset.name || 'voice-sample')
        .replace(/[<>:"/\\|?*]+/g, '_')
        .replace(/\.wav$/i, '')
        .trim() || 'voice-sample';
      const suggested = `${safeBase}.wav`;
      const choosePath =
        options?.chooseSaveAudioFile ??
        (async (name: string) => {
          const { app, dialog } = await import('electron');
          const res = await dialog.showSaveDialog({
            title: '导出角色音色参考音频 (.wav)',
            defaultPath: join(app.getPath('documents'), name),
            filters: [{ name: 'WAV 音频', extensions: ['wav'] }],
          });
          return res.canceled || !res.filePath ? null : res.filePath;
        });
      const targetPath = await choosePath(suggested);
      if (!targetPath) {
        return { cancelled: true };
      }
      writeFileSync(targetPath, wavBytes);
      return {
        cancelled: false,
        fileName: targetPath.split(/[\\/]/).at(-1) ?? suggested,
      };
    } catch (error) {
      if (error instanceof HairuiboError) {
        throw new AgentError(error.code, error.message);
      }
      throw error;
    }
  }
  return {
    invoke,
    voiceDesignPreview: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => voiceDesignPreview(input, signal))
        : voiceDesignPreview(input, signal),
    voiceLockCharacterSeed: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => voiceLockCharacterSeed(input, signal))
        : voiceLockCharacterSeed(input, signal),
    exportVoiceSample: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => exportVoiceSample(input, signal))
        : exportVoiceSample(input, signal),
    generateVoiceprint: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => generateCharacterVoiceprint(input, signal))
        : generateCharacterVoiceprint(input, signal),
    saveGeneratedSheet: async (input, bytes, signal, regions) => {
      const exec = async (): Promise<ThreeViewResult> => {
        const baseResult = await generate(input, signal, { bytes, regions });
        const nanoConfig = settings.nanoRefine?.();
        if (
          nanoConfig?.autoAfterSheet &&
          baseResult.upscale?.status === 'pending' &&
          isNanoCliAvailable()
        ) {
          try {
            const refined = await refineTracked(
              { projectId: input.projectId, stateId: input.stateId, mode: nanoConfig.mode },
              signal,
            );
            return {
              requestId: input.requestId,
              stateId: input.stateId,
              sheetAssetId: refined.sheetAssetId,
              upscale: { status: 'complete', model: refined.model },
              views: refined.views,
            };
          } catch (error) {
            if (signal.aborted) throw error;
            return {
              ...baseResult,
              upscale: {
                status: 'pending',
                reason:
                  '已保存 Codex 原图；Nano 自动精修未完成，可稍后在角色库点击「Nano 真人精修」重试。',
              },
            };
          }
        }
        return baseResult;
      };
      return input.projectId === GENERAL_LIBRARY_PROJECT_ID ? runInGeneralScope(exec) : exec();
    },
    saveLocalCharacterSheet: (input, bytes, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => generate(input, signal, { bytes, localOnly: true }))
        : generate(input, signal, { bytes, localOnly: true }),
    refineSheet: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => refineTracked(input, signal))
        : refineTracked(input, signal),
    revertRefinedSheet: async (projectId, stateId) =>
      projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => executeRevertRefinedSheet(projectId, stateId))
        : executeRevertRefinedSheet(projectId, stateId),
    saveGeneratedImage,
    processExistingSheet: async (input, sheetAssetId, signal, regions) => {
      const project = agentProject(input.projectId);
      const context = readAgentCharacter(project.db, input.projectId, { stateId: input.stateId });
      if (
        !context?.assets.some(
          (asset) => asset.assetId === sheetAssetId && asset.role === 'TURNAROUND',
        )
      )
        throw new AgentError('REFERENCE_FORBIDDEN', '只能处理此角色已有的四视图总图。');
      const asset = new AssetService(project.db).get(input.projectId, sheetAssetId);
      if (!asset.currentVersionId) throw new AgentError('REFERENCE_INVALID', '总图版本不可用。');
      const content = await new AssetVersionContentService(project.db, {
        projectRoot: project.projectRoot,
      }).readExactVersion(
        {
          projectId: input.projectId,
          assetId: sheetAssetId,
          assetVersionId: asset.currentVersionId,
        },
        { signal },
      );
      const supplied = { bytes: Buffer.from(content.bytes), regions, masterAssetId: sheetAssetId };
      return input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => generate(input, signal, supplied))
        : generate(input, signal, supplied);
    },
    readProjectImage,
    readReference: async (projectId, stateId, assetId, signal) => {
      const project = agentProject(projectId);
      const context = readAgentCharacter(project.db, projectId, { stateId });
      if (
        !context ||
        ![...context.assets, ...context.identityAssets].some(
          (asset) => asset.assetId === assetId && asset.type === 'IMAGE',
        )
      )
        throw new AgentError('REFERENCE_FORBIDDEN', '参考图未关联到此角色状态。');
      return readProjectImage(projectId, assetId, signal);
    },
    generate: (input, signal) =>
      input.projectId === GENERAL_LIBRARY_PROJECT_ID
        ? runInGeneralScope(() => generateTracked(input, signal))
        : generateTracked(input, signal),
  };
}
