import type { PortfolioCommand, PortfolioRequestScope } from '@hairuibo/ipc-contracts';
import { MAX_TIMELINE_SEGMENT_SECONDS } from '@hairuibo/portfolio-domain';
import {
  PortfolioProductionService,
  PortfolioPromptBindingService,
  PortfolioCharacterBindingService,
  PortfolioCoverageService,
  PortfolioShotService,
  PortfolioDirectorService,
  PortfolioExecutionService,
  PortfolioVideoService,
  PortfolioDraftRepository,
  PortfolioPromptFillService,
} from '@hairuibo/portfolio-production';
import type { PersistedPortfolioProduction } from '@hairuibo/portfolio-production';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioCommandEnvironment } from './portfolio-command-environment';
import { runPortfolioModelCommand } from './portfolio-model-commands';
import { getPromptWorkspaceService } from './prompt-service-factory';
export async function runPortfolioCommand(
  env: PortfolioCommandEnvironment,
  scope: PortfolioRequestScope,
  command: PortfolioCommand,
): Promise<PersistedPortfolioProduction> {
  const { db, guard } = env;
  const { projectId, revision } = scope;
  const production = new PortfolioProductionService(db, guard, MAX_TIMELINE_SEGMENT_SECONDS);
  const prompt = new PortfolioPromptBindingService(db, guard);
  const character = new PortfolioCharacterBindingService(db, guard);
  const shot = new PortfolioShotService(db, guard);
  const coverage = new PortfolioCoverageService(db, guard);
  switch (command.action) {
    case 'fill-prompts': {
      const promptService = await getPromptWorkspaceService(scope);
      const checkSources = await promptService.sourceGuard(scope);
      return new PortfolioPromptFillService(db, () => {
        guard();
        checkSources();
      }).fill(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.resultId,
        command.versionIds,
        command.mode,
      );
    }
    case 'align-scene-duration': {
      if (
        command.maxSegmentSeconds !== undefined &&
        command.maxSegmentSeconds > MAX_TIMELINE_SEGMENT_SECONDS
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
          `最大分段时长不能超过 ${MAX_TIMELINE_SEGMENT_SECONDS} 秒。`,
        );
      return production.alignSceneDuration(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.targetDurationSeconds,
        {
          ...(command.maxSegmentSeconds !== undefined
            ? { maxSegmentSeconds: command.maxSegmentSeconds }
            : {}),
          ...(command.replaceEmptySegments !== undefined
            ? { replaceEmptySegments: command.replaceEmptySegments }
            : {}),
          ...(command.segmentDurations !== undefined
            ? { segmentDurations: command.segmentDurations }
            : {}),
        },
      );
    }
    case 'sync-scene-assets':
      return production.syncSceneAssets(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.segmentId,
      );
    case 'restore-scene-snapshot':
      return production.restoreSceneSnapshot(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.snapshotId,
      );
    case 'delete-scene-snapshot':
      return production.deleteSceneSnapshot(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.snapshotId,
      );
    case 'create-division':
      return production.createDivision(projectId, revision, command.workId, command.title);
    case 'create-segment':
      return production.createSegment(
        projectId,
        revision,
        command.actOrEpisodeId,
        command.durationSeconds,
      );
    case 'delete-segment':
      return production.deleteSegment(
        projectId,
        revision,
        command.segmentId,
        command.confirmArchive,
      );
    case 'remove-segment':
      return production.removeSegment(
        projectId,
        revision,
        command.segmentId,
        command.confirmArchive,
      );
    case 'clear-scene-segments':
      return production.clearSceneSegments(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        command.confirmArchive,
      );
    case 'set-segment-assets':
      return production.setSegmentAssets(projectId, revision, command.segmentId, command.assetIds);
    case 'set-segment-frames':
      return production.setSegmentFrames(projectId, revision, command.segmentId, {
        ...(command.shotId !== undefined ? { shotId: command.shotId } : {}),
        ...(command.firstFrameAssetId !== undefined
          ? { firstFrameAssetId: command.firstFrameAssetId }
          : {}),
        ...(command.firstFrameVersionId !== undefined
          ? { firstFrameVersionId: command.firstFrameVersionId }
          : {}),
        ...(command.lastFrameAssetId !== undefined
          ? { lastFrameAssetId: command.lastFrameAssetId }
          : {}),
        ...(command.lastFrameVersionId !== undefined
          ? { lastFrameVersionId: command.lastFrameVersionId }
          : {}),
      });
    case 'resize-segment':
      return production.resizeSegment(
        projectId,
        revision,
        command.segmentId,
        command.durationSeconds,
      );
    case 'add-node':
      return production.addNode(
        projectId,
        revision,
        command.segmentId,
        command.timeSeconds,
        command.label,
        command.confirmArchive,
      );
    case 'edit-node':
      return db.transaction(() => {
        if (command.consumeDraft) {
          const drafts = new PortfolioDraftRepository(db);
          const draft = drafts.load(projectId, command.consumeDraft.segmentId);
          if (
            !draft ||
            draft.state.nodeId !== command.nodeId ||
            draft.state.workId !== command.workId ||
            draft.state.actOrEpisodeId !== command.actOrEpisodeId
          )
            throw new HairuiboError(
              PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
              'Node draft source differs from its scoped edit.',
            );
          drafts.clear(
            projectId,
            command.consumeDraft.segmentId,
            command.consumeDraft.revision,
            guard,
          );
        }
        return production.editNode(projectId, revision, command.nodeId, command.patch);
      })();
    case 'delete-node':
      return production.deleteNode(projectId, revision, command.nodeId, command.confirmArchive);
    case 'timeline-settings':
      return production.setTimelineSettings(projectId, revision, command.timelineId, command.patch);
    case 'bind-prompt': {
      const saved = await prompt.bind(projectId, revision, command.segmentId, command.versionId, {
        adopt: command.adopt,
        confirmReplace: command.confirmReplace,
      });
      return (
        (await production.reconcileMissingPromptCharacters(projectId, saved.revision, {
          workId: command.workId,
          actOrEpisodeId: command.actOrEpisodeId,
          segmentId: command.segmentId,
        })) ?? saved
      );
    }
    case 'adopt-prompt': {
      const saved = await prompt.adopt(
        projectId,
        revision,
        command.segmentId,
        command.bindingId,
        command.confirmReplace,
      );
      return (
        (await production.reconcileMissingPromptCharacters(projectId, saved.revision, {
          workId: command.workId,
          actOrEpisodeId: command.actOrEpisodeId,
          segmentId: command.segmentId,
        })) ?? saved
      );
    }
    case 'archive-prompt':
      return prompt.archive(projectId, revision, command.segmentId, command.bindingId);
    case 'edit-prompt': {
      const adopted = production
        .state(projectId)
        .segments.find((item) => item.id === command.segmentId)?.adoptedPromptBindingId;
      if (adopted && adopted !== command.bindingId && !command.confirmReplace)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
          'Confirm editing and adopting an alternative Version.',
        );
      const saved = await prompt.edit(
        projectId,
        revision,
        command.segmentId,
        command.bindingId,
        command.text,
        new Date().toISOString(),
      );
      return (
        (await production.reconcileMissingPromptCharacters(projectId, saved.revision, {
          workId: command.workId,
          actOrEpisodeId: command.actOrEpisodeId,
          segmentId: command.segmentId,
        })) ?? saved
      );
    }
    case 'add-character':
      return character.add(
        projectId,
        revision,
        command.segmentId,
        command.characterId,
        command.options,
      );
    case 'remove-character':
      return character.remove(projectId, revision, command.segmentId, command.bindingId);
    case 'edit-character':
      return character.manage(
        projectId,
        revision,
        command.segmentId,
        command.bindingId,
        command.patch,
      );
    case 'sync-character':
      return character.sync(projectId, revision, command.workId, command.characterId);
    case 'import-director':
      return new PortfolioDirectorService(db, guard).importAccepted(
        projectId,
        revision,
        command.segmentId,
      );
    case 'create-shot':
      return shot.create(projectId, revision, command.segmentId, command.label);
    case 'edit-shot':
      return shot.edit(projectId, revision, command.segmentId, command.shotId, command.patch);
    case 'reorder-shots':
      return shot.reorder(projectId, revision, command.segmentId, command.shotIds);
    case 'archive-shot':
      return shot.remove(
        projectId,
        revision,
        command.segmentId,
        command.shotId,
        command.confirmArchive,
      );
    case 'restore-shot':
      return shot.restore(projectId, revision, command.segmentId, command.shotId);
    case 'bind-shot-prompt':
      return shot.bindPrompt(
        projectId,
        revision,
        command.segmentId,
        command.shotId,
        command.promptBindingId,
        command.confirmReplace,
      );
    case 'compile-prompt':
    case 'create-generation':
    case 'create-package':
      return runPortfolioModelCommand(env, scope, command);
    case 'adopt-package':
      return new PortfolioExecutionService(db, guard).adopt(
        projectId,
        revision,
        command.segmentId,
        command.shotId,
        command.generationSegmentId,
        command.packageBindingId,
        command.confirmReplace,
      );
    case 'attach-result':
      return new PortfolioVideoService(db, env.projectRoot, guard).attach(
        projectId,
        revision,
        command.segmentId,
        command.shotId,
        command.generationSegmentId,
        command.packageBindingId,
        command.input,
      );
    case 'adopt-result':
      return new PortfolioVideoService(db, env.projectRoot, guard).adopt(
        projectId,
        revision,
        command.segmentId,
        command.shotId,
        command.generationSegmentId,
        command.resultId,
        command.confirmReplace,
      );
    case 'set-segment-production-mode':
      return coverage.setSegmentProductionMode(
        projectId,
        revision,
        command.segmentId,
        command.productionMode,
      );
    case 'apply-coverage-sheet':
      return coverage.applyCoverageSheet(
        projectId,
        revision,
        command.workId,
        command.actOrEpisodeId,
        {
          ...(command.reason !== undefined ? { reason: command.reason } : {}),
          ...(command.maxSegmentSeconds !== undefined
            ? { maxSegmentSeconds: command.maxSegmentSeconds }
            : {}),
          beats: command.beats,
        },
      );
    case 'adopt-shot-prompts-batch':
      return coverage.adoptShotPromptsBatch(projectId, revision, command.bindings, {
        confirmReplace: command.confirmReplace,
      });
  }
}
