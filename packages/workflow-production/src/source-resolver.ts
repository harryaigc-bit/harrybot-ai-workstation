import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import {
  PortfolioProductionService,
  PortfolioGenerationService,
  PortfolioExecutionService,
} from '@hairuibo/portfolio-production';
import type {
  PortfolioProductionState,
  PortfolioSegment,
  SegmentShotBinding,
  GenerationSegmentBinding,
} from '@hairuibo/portfolio-domain';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { StoryService } from '@hairuibo/story-engine';
import {
  assertWorkflowSelection,
  freezeWorkflowSnapshot,
  classifyWorkflowPlan,
  WorkflowContractError,
} from '@hairuibo/workflow-domain';
import type {
  WorkflowExportSelection,
  ImmutableWorkflowExportSnapshot,
  WorkflowGenerationSnapshot,
  WorkflowSegmentSnapshot,
  WorkflowSegmentCheck,
  CanonicalExecutionPackage,
  WorkflowAssetSnapshot,
  WorkflowSourceCatalog,
} from '@hairuibo/workflow-domain';
import { readWorkflowAsset, checkedWorkflowAsset } from './asset-materialization';
function blocked(message: string): never {
  throw new WorkflowContractError('SOURCE_BLOCKED', message);
}
function unfinished(): never {
  throw new WorkflowContractError('SOURCE_UNFINISHED', '尚未采纳完整的生成内容和执行包。');
}
export interface ResolvedWorkflowSource {
  snapshot: ImmutableWorkflowExportSnapshot;
  media: ReadonlyMap<string, Buffer>;
  assertCurrent(): void;
  revalidate(): Promise<void>;
}
export class WorkflowSourceResolver {
  private readonly production: PortfolioProductionService;
  private readonly prompts: PromptWorkspaceRepository;
  constructor(
    private readonly db: Database.Database,
    private readonly projectRoot: string,
    private readonly guard: () => void,
  ) {
    this.production = new PortfolioProductionService(db);
    this.prompts = new PromptWorkspaceRepository(db);
  }
  list(projectId: string): WorkflowSourceCatalog {
    this.guard();
    const saved = this.production.repository.loadReadOnly(projectId);
    const state = saved?.state ?? this.production.state(projectId);
    const stories = new StoryService(this.db);
    return {
      revision: saved?.revision ?? 0,
      works: state.works.map((work) => ({
        id: work.id,
        kind: work.kind,
        title: stories.getStory(work.id, projectId).title,
        divisions: state.divisions
          // an archived (detached) unit is production history, not a live unit to export from
          .filter((division) => division.workId === work.id && division.detachedAt === undefined)
          .map((division) => ({
            id: division.id,
            kind: division.kind,
            title:
              division.kind === 'SCENE'
                ? stories.getScene(division.id, projectId).title
                : stories.getAct(division.id, projectId).title,
            segments: state.segments
              .filter(
                (segment) => segment.actOrEpisodeId === division.id && segment.state === 'ACTIVE',
              )
              .sort((a, b) => a.order - b.order)
              .map((segment) => ({
                id: segment.id,
                order: segment.order,
                durationSeconds: segment.durationSeconds,
                readiness: state.generationSegments.some(
                  (unit) => unit.segmentId === segment.id && unit.adoptedPackageBindingId,
                )
                  ? ('CHECK_REQUIRED' as const)
                  : ('UNFINISHED' as const),
              })),
          })),
      })),
    };
  }
  async resolve(selection: WorkflowExportSelection): Promise<ResolvedWorkflowSource> {
    const original = this.production.repository.loadReadOnly(selection.projectId);
    const state = original?.state ?? this.production.state(selection.projectId);
    assertWorkflowSelection(selection, state);
    this.guard();
    const canonical = await this.prompts.loadReadOnly(selection.projectId);
    this.guard();
    const portfolioRevision = original?.revision ?? 0;
    const promptRevision = canonical?.revision ?? 0;
    const assertCurrent = (): void => {
      this.guard();
      if (
        (this.production.repository.load(selection.projectId)?.revision ?? 0) !==
          portfolioRevision ||
        this.prompts.readRevision(selection.projectId) !== promptRevision
      )
        blocked('导出来源已变化，请重新选择并检查。');
      for (const segment of segments)
        for (const unit of segment.units)
          for (const asset of unit.assets)
            checkedWorkflowAsset(this.db, selection.projectId, asset);
      this.guard();
    };
    const media = new Map<string, Buffer>();
    const segments: WorkflowSegmentSnapshot[] = [];
    const checks: WorkflowSegmentCheck[] = [];
    const selected = state.segments
      .filter(
        (segment) =>
          segment.workId === selection.workId &&
          segment.actOrEpisodeId === selection.actOrEpisodeId &&
          segment.state === 'ACTIVE' &&
          (selection.mode === 'DIVISION' || segment.id === selection.segmentId),
      )
      .sort((a, b) => a.order - b.order);
    for (const segment of selected) {
      assertWorkflowSelection({ ...selection, mode: 'SEGMENT', segmentId: segment.id }, state);
      try {
        if (!canonical) unfinished();
        const units = await this.segmentUnits(state, canonical.state, segment);
        const start = state.nodes.find((node) => node.id === segment.startNodeId),
          end = state.nodes.find((node) => node.id === segment.endNodeId);
        if (!start || !end) blocked('时间轴节点不可用。');
        const segmentMedia = new Map<string, Buffer>();
        for (const unit of units)
          for (const asset of unit.assets) {
            this.guard();
            const key = asset.assetVersionId;
            if (!media.has(key) && !segmentMedia.has(key)) {
              const capturedBytes = [...media.values(), ...segmentMedia.values()].reduce(
                (total, bytes) => total + bytes.length,
                0,
              );
              if (
                !Number.isSafeInteger(asset.sizeBytes) ||
                asset.sizeBytes < 1 ||
                capturedBytes + asset.sizeBytes > 512 * 1024 * 1024
              )
                blocked('导出素材总量超过本机安全限制。');
              segmentMedia.set(
                key,
                await readWorkflowAsset(this.db, this.projectRoot, selection.projectId, asset),
              );
            }
            this.guard();
          }
        for (const [key, bytes] of segmentMedia) media.set(key, bytes);
        if (
          [...media.values()].reduce((total, bytes) => total + bytes.length, 0) >
          512 * 1024 * 1024
        )
          blocked('导出素材总量超过本机安全限制。');
        segments.push({
          projectId: selection.projectId,
          workId: segment.workId,
          actOrEpisodeId: segment.actOrEpisodeId,
          segmentId: segment.id,
          order: segment.order,
          sourceRevision: segment.sourceRevision,
          startNodeId: start.id,
          endNodeId: end.id,
          startSeconds: start.timeSeconds,
          endSeconds: end.timeSeconds,
          durationSeconds: segment.durationSeconds,
          units,
        });
        checks.push({ segmentId: segment.id, status: 'READY', issues: [] });
      } catch (error) {
        const unready =
          error instanceof WorkflowContractError && error.code === 'SOURCE_UNFINISHED';
        checks.push({
          segmentId: segment.id,
          status: unready ? 'UNFINISHED' : 'BLOCKED',
          issues: [
            {
              severity: 'BLOCKING',
              code: unready ? 'SOURCE_UNFINISHED' : 'SOURCE_BLOCKED',
              message:
                error instanceof WorkflowContractError
                  ? error.message
                  : '生成内容的来源验证未通过，请回到作品集检查。',
              segmentId: segment.id,
            },
          ],
        });
      }
    }
    const readiness = classifyWorkflowPlan(selection.mode, checks);
    if (!readiness.canExport)
      blocked(
        readiness.issues.find((issue) => issue.severity === 'BLOCKING')?.message ??
          '没有可导出的段。',
      );
    assertCurrent();
    const work = state.works.find((item) => item.id === selection.workId);
    if (!work) blocked('作品不可用。');
    const snapshot = freezeWorkflowSnapshot({
      schemaVersion: 'hairuibo-workflow-snapshot/1' as const,
      id: randomUUID(),
      selection,
      workKind: work.kind,
      portfolioRevision,
      promptRevision,
      createdAt: new Date().toISOString(),
      segments,
      skipped: readiness.skipped,
    });
    return {
      snapshot,
      media,
      assertCurrent,
      revalidate: async () => {
        assertCurrent();
        for (const segment of snapshot.segments)
          for (const unit of segment.units)
            for (const asset of unit.assets) {
              this.guard();
              await readWorkflowAsset(this.db, this.projectRoot, selection.projectId, asset);
              this.guard();
            }
        assertCurrent();
      },
    };
  }
  private async segmentUnits(
    state: PortfolioProductionState,
    canonical: PromptWorkspaceState,
    segment: PortfolioSegment,
  ): Promise<WorkflowGenerationSnapshot[]> {
    const shots = state.shots
      .filter((shot) => shot.segmentId === segment.id && shot.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    if (!shots.length) unfinished();
    const core = await loadDirectorCore();
    this.guard();
    const view = await new PortfolioExecutionService(this.db).view(state.projectId, segment.id);
    this.guard();
    const result: WorkflowGenerationSnapshot[] = [];
    for (const shot of shots) {
      const shotBinding = state.shotPromptBindings.find(
        (item) => item.id === shot.adoptedShotPromptBindingId && item.shotId === shot.shotId,
      );
      const promptBindingId = shotBinding?.promptBindingId ?? segment.adoptedPromptBindingId;
      const promptBinding = state.promptBindings.find(
        (item) => item.id === promptBindingId && item.segmentId === segment.id,
      );
      if (!promptBinding) unfinished();
      if (
        promptBinding.stale ||
        promptBinding.needsRegeneration ||
        promptBinding.provenance.sourceRevision !== String(segment.sourceRevision)
      )
        blocked('采纳的提示词来源已过期。');
      const candidates = state.generationSegments.filter(
        (unit) =>
          unit.segmentId === segment.id &&
          unit.shotId === shot.shotId &&
          unit.promptBindingId === promptBinding.id,
      );
      if (!candidates.length) unfinished();
      if (candidates.some((unit) => unit.status === 'STALE' || unit.status === 'FAILED'))
        blocked('已完成的生成内容已过期或失败，不能跳过后继续导出。');
      const planIds = new Set(candidates.map((unit) => unit.generationPlanId));
      if (planIds.size !== 1 || planIds.has(undefined))
        blocked('存在多个生成计划，缺少唯一有效的采纳关系。');
      const plans = await new PortfolioGenerationService(this.db).plans(
        state.projectId,
        shot.shotId,
      );
      this.guard();
      const plan = plans.find((item) => planIds.has(item.id));
      if (
        !plan ||
        plan.sourceSegmentRevision !== segment.sourceRevision ||
        plan.promptBindingId !== promptBinding.id ||
        plan.promptVersionId !== promptBinding.promptVersionId
      )
        blocked('生成计划与采纳的来源不一致。');
      const version = canonical.history.core.versions.find(
        (item) => item.id === promptBinding.promptVersionId,
      );
      if (
        !version ||
        version.stale ||
        canonical.history.origins[version.id]?.projectId !== state.projectId ||
        (shot.coreShotId && version.shotId !== shot.coreShotId)
      )
        blocked('不可变提示词版本丢失、过期或不属于当前镜头。');
      if (candidates.length !== plan.handoff.plan.segments.length)
        blocked('生成计划的单元不完整。');
      for (const generation of candidates.sort((a, b) => a.order - b.order)) {
        if (generation.status !== 'READY' || !generation.adoptedPackageBindingId) unfinished();
        const adopted = view.packages.find(
          (item) => item.binding.id === generation.adoptedPackageBindingId && item.adopted,
        );
        if (!adopted?.package || adopted.sourceGap || adopted.binding.status !== 'PREPARED')
          blocked('采纳的执行包缺失或过期。');
        const pkg = adopted.package;
        const origin = canonical.originProjectId;
        const validation = core.validateGenerationExecutionPackage(pkg);
        if (
          adopted.binding.projectId !== state.projectId ||
          adopted.binding.segmentId !== segment.id ||
          adopted.binding.shotId !== shot.shotId ||
          adopted.binding.generationSegmentId !== generation.generationSegmentId ||
          adopted.binding.promptBindingId !== promptBinding.id ||
          adopted.binding.promptVersionId !== version.id ||
          adopted.binding.targetModel !== generation.targetModel ||
          adopted.binding.modelVersion !== generation.modelVersion ||
          adopted.binding.capabilityVersion !== generation.capabilityVersion ||
          core.directorIRHash(pkg.handoff) !== core.directorIRHash(plan.handoff) ||
          core.directorIRHash({ ...pkg.promptVersion, status: version.status }) !==
            core.directorIRHash(version)
        )
          blocked('采纳的执行包与原始计划或不可变版本不一致。');
        if (
          !validation.valid ||
          (pkg.projectId !== state.projectId && pkg.projectId !== origin) ||
          pkg.segmentId !== generation.coreGenerationSegmentId ||
          pkg.shotId !== version.shotId ||
          pkg.promptVersion.id !== version.id ||
          pkg.promptVersion.legacyVersion.content.finalPrompt !==
            version.legacyVersion.content.finalPrompt ||
          pkg.targetModel !== generation.targetModel ||
          pkg.modelVersion !== generation.modelVersion ||
          pkg.generationMode !== generation.generationMode ||
          pkg.duration !== generation.durationSeconds ||
          pkg.capabilityProfile.capabilityVersion !== generation.capabilityVersion ||
          pkg.capabilitySource !== generation.capabilitySource ||
          !plan.handoff.plan.segments.some(
            (item) =>
              item.id === pkg.segmentId &&
              item.index === generation.order &&
              item.duration === pkg.duration,
          )
        )
          blocked('执行包与采纳的提示词、模型、能力或生成单元不一致。');
        core.assertNoCredentials(pkg);
        const assets = this.assetRequirements(pkg, generation, state.projectId, segment, shot);
        result.push({
          projectId: state.projectId,
          workId: segment.workId,
          actOrEpisodeId: segment.actOrEpisodeId,
          segmentId: segment.id,
          shotId: shot.shotId,
          generationSegmentId: generation.generationSegmentId,
          coreGenerationSegmentId: generation.coreGenerationSegmentId,
          generationPlanId: plan.id,
          packageBindingId: adopted.binding.id,
          executionPackageId: pkg.id,
          promptBindingId: promptBinding.id,
          promptVersionId: version.id,
          order: result.length,
          shotOrder: shot.order,
          generationOrder: generation.order,
          prompt: version.legacyVersion.content.finalPrompt,
          package: pkg,
          promptVersion: version,
          assets,
        });
      }
    }
    return result;
  }
  private assetRequirements(
    pkg: CanonicalExecutionPackage,
    generation: GenerationSegmentBinding,
    projectId: string,
    segment: PortfolioSegment,
    shot: SegmentShotBinding,
  ): WorkflowAssetSnapshot[] {
    const references = pkg.promptVersion.legacyVersion.references.items;
    const result: WorkflowAssetSnapshot[] = [];
    const firstFrameAssetId = shot.firstFrameAssetId ?? segment.firstFrameAssetId;
    const firstFrameVersionId = shot.firstFrameAssetId
      ? shot.firstFrameVersionId
      : segment.firstFrameVersionId;
    const lastFrameAssetId = shot.lastFrameAssetId ?? segment.lastFrameAssetId;
    const lastFrameVersionId = shot.lastFrameAssetId
      ? shot.lastFrameVersionId
      : segment.lastFrameVersionId;
    const frameSlots: ReadonlyArray<{
      readonly role: 'first_frame' | 'last_frame';
      readonly assetId: string | undefined;
      readonly versionId: string | undefined;
      readonly purpose: string;
    }> = [
      { role: 'first_frame', assetId: firstFrameAssetId, versionId: firstFrameVersionId, purpose: '首帧参考' },
      { role: 'last_frame', assetId: lastFrameAssetId, versionId: lastFrameVersionId, purpose: '尾帧参考' },
    ];
    const invalidFrame = '绑定的首帧或尾帧素材已失效或被移除，请重新绑定后再导出。';
    const boundFrames: WorkflowAssetSnapshot[] = [];
    for (const slot of frameSlots) {
      if (!slot.assetId) continue;
      const asset = new AssetRepository(this.db).findById(slot.assetId);
      if (!asset || asset.projectId !== projectId || asset.lifecycleState !== 'ACTIVE' || asset.deletedAt !== null) {
        blocked(invalidFrame);
      }
      const version = new AssetVersionRepository(this.db).findById(
        slot.versionId ?? asset.currentVersionId ?? '',
      );
      if (!version || version.assetId !== asset.id) blocked(invalidFrame);
      boundFrames.push({
        assetId: asset.id,
        assetVersionId: version.id,
        hashSha256: version.hashSha256,
        mimeType: version.mimeType,
        sizeBytes: version.sizeBytes,
        role: slot.role,
        order: 0,
        referenceId: asset.id,
        subjectIds: [],
        purpose: slot.purpose,
      });
    }
    for (const [order, reference] of references.entries()) {
      const asset = pkg.assetContext?.assets.find((item) => item.id === reference.referenceId);
      const metadata = asset?.metadata;
      if (
        !asset ||
        !metadata ||
        typeof metadata !== 'object' ||
        !('currentVersionId' in metadata) ||
        typeof metadata.currentVersionId !== 'string' ||
        !('hashSha256' in metadata) ||
        typeof metadata.hashSha256 !== 'string'
      )
        blocked('必需素材缺少明确的 AssetVersion 来源。');
      const version = new AssetVersionRepository(this.db).findById(metadata.currentVersionId);
      if (!version || version.assetId !== asset.id || version.hashSha256 !== metadata.hashSha256)
        blocked('必需素材的版本或内容已丢失。');
      result.push({
        assetId: asset.id,
        assetVersionId: version.id,
        hashSha256: version.hashSha256,
        mimeType: version.mimeType,
        sizeBytes: version.sizeBytes,
        role: reference.role,
        order,
        referenceId: reference.referenceId,
        subjectIds: [...reference.subjectIds],
        purpose: reference.purpose,
      });
    }
    for (const frame of boundFrames) {
      const existing = result.findIndex((item) => item.role === frame.role);
      if (existing < 0) {
        result.push({ ...frame, order: result.length });
      } else {
        const original = result[existing]!;
        if (original.assetId !== frame.assetId || original.assetVersionId !== frame.assetVersionId)
          blocked('绑定的首帧或尾帧与采纳的执行包版本不一致，请重新生成执行包。');
      }
    }
    if (generation.assetIds.some((id) => !result.some((asset) => asset.assetId === id)))
      blocked('执行包缺少所选素材的明确用途，无法安全打包。');
    return result;
  }
}
