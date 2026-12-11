import type { DatabaseClient } from '@hairuibo/database';
import type {
  PortfolioIpcRequestMap,
  PortfolioIpcResponseMap,
  PortfolioMutationRequest,
  PortfolioSegmentRequest,
  PortfolioWorkspaceRequest,
  PortfolioWorkspaceSaveRequest,
  PortfolioDraftSaveRequest,
  PortfolioMediaRequest,
  PortfolioRequestScope,
} from '@hairuibo/ipc-contracts';
import {
  PortfolioProductionService,
  PortfolioStructureSync,
  PortfolioPromptBindingService,
  PortfolioCharacterBindingService,
  PortfolioShotService,
  PortfolioExecutionService,
  PortfolioVideoService,
  PortfolioWorkspaceRepository,
  PortfolioDraftRepository,
  normalizeLongTimelineSegments,
  loadSceneMaterialCatalog,
  resolveSegmentSceneAndPropAssets,
} from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { AssetService, AssetVersionRepository } from '@hairuibo/asset-core';
import { readPromptMedia } from '@hairuibo/prompt-engine';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
import { portfolioSessionGuard, type PortfolioActiveSession } from './portfolio-session-guard';
import { validatePortfolioRequest } from './portfolio-request-guard';
import { assertPortfolioHierarchy } from './portfolio-hierarchy';
import { runPortfolioCommand } from './portfolio-commands';
import { readPortfolioSources } from './portfolio-source-options';
import { readSopEvidence } from '../exchange/sop-evidence';
import { queueProjectMutation } from './project-mutation-queue';
import { readVideoPreparation } from './video-preparation';
import {
  MAX_TIMELINE_SEGMENT_SECONDS,
  type PortfolioProductionState,
} from '@hairuibo/portfolio-domain';
export interface PortfolioMainDependencies {
  db: ReturnType<DatabaseClient['getDb']>;
  registryDb: ReturnType<DatabaseClient['getDb']>;
  projectRoot: string;
  current: () => PortfolioActiveSession | null;
  execution: PromptWorkspaceDependencies['execution'];
}
function assertNotDetached(state: PortfolioProductionState, value: object): void {
  const unit = (value as Record<string, unknown>)['actOrEpisodeId'];
  if (
    typeof unit === 'string' &&
    state.divisions.some((item) => item.id === unit && item.detachedAt)
  )
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
      'The unit was detached from its source and is archived read-only.',
    );
}
const writes = new Set(['mutate', 'workspace-save', 'draft-save']);
export class PortfolioMainService {
  constructor(private readonly deps: PortfolioMainDependencies) {}
  private sourceVersion(): string {
    const { db } = this.deps;
    const dataVersion = db.pragma('data_version', { simple: true });
    const row = db.prepare('SELECT total_changes() AS changes').get() as { changes: number };
    return `${String(dataVersion)}:${row.changes}`;
  }
  async run<TChannel extends keyof PortfolioIpcRequestMap>(
    channel: TChannel,
    value: unknown,
  ): Promise<PortfolioIpcResponseMap[TChannel]> {
    const request: unknown = globalThis.structuredClone(value);
    validatePortfolioRequest(channel, request);
    const action = channel.slice('hairuibo:portfolio:'.length);
    const check = portfolioSessionGuard(this.deps.current, request, writes.has(action));
    const guard = (): void => {
      check();
      if (!this.deps.db.open)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_SESSION,
          'Project database is closed.',
        );
    };
    const dispatch = (): Promise<unknown> => {
      guard();
      return this.dispatch(action, request, guard);
    };
    const result = await (writes.has(action) || (action === 'load' && !this.deps.current()?.readOnly)
      ? queueProjectMutation(request.projectId, dispatch) : dispatch());
    guard();
    return result as PortfolioIpcResponseMap[TChannel];
  }
  private async dispatch(
    action: string,
    request: PortfolioRequestScope,
    guard: () => void,
  ): Promise<unknown> {
    const { db, projectRoot } = this.deps;
    const { projectId, revision } = request;
    if (action === 'source-version') return this.sourceVersion();
    if (action === 'preparation') {
      const { workId } = request as PortfolioIpcRequestMap['hairuibo:portfolio:preparation'];
      const view = readVideoPreparation(db, projectId, workId);
      if (!view.work) return view;
      let sopEvidence: ReturnType<typeof readSopEvidence> | undefined;
      try {
        sopEvidence = readSopEvidence(db, projectId, view.work.id, view.work);
      } catch {
        // Keep video preparation resilient if a draft snapshot cannot be read yet.
      }
      return sopEvidence ? { ...view, work: { ...view.work, sopEvidence } } : view;
    }
    const sourceVersion = action === 'load' ? this.sourceVersion() : undefined;
    const production = new PortfolioProductionService(db, guard, MAX_TIMELINE_SEGMENT_SECONDS);
    const structure = new PortfolioStructureSync(db);
    let synced =
      this.deps.current()?.readOnly === true
        ? structure.view(projectId)
        : action === 'load'
          ? structure.reconcile(projectId)
          : null;
    if (
      action === 'load' &&
      synced &&
      !this.deps.current()?.readOnly &&
      synced.state.segments.some(
        (part) =>
          part.state === 'ACTIVE' &&
          part.durationSeconds > MAX_TIMELINE_SEGMENT_SECONDS &&
          synced?.state.divisions.some(
            (unit) => unit.id === part.actOrEpisodeId && !unit.detachedAt,
          ),
      )
    ) {
      synced = production.mutate(projectId, synced.revision, (state) => {
        normalizeLongTimelineSegments(state);
      });
    }
    if (action === 'load' && synced && !this.deps.current()?.readOnly) {
      synced =
        (await production.reconcileMissingPromptCharacters(projectId, synced.revision)) ?? synced;
    }
    const state =
      synced?.state ??
      (writes.has(action)
        ? production.state(projectId)
        : (production.repository.loadReadOnly(projectId)?.state ?? production.state(projectId)));
    const workspace = new PortfolioWorkspaceRepository(db),
      drafts = new PortfolioDraftRepository(db);
    switch (action) {
      case 'load':
        return {
          production: synced ?? production.repository.load(projectId),
          sources: await readPortfolioSources(db, state),
          sourceVersion,
        };
      case 'mutate': {
        const command = (request as PortfolioMutationRequest).command;
        assertPortfolioHierarchy(state, command);
        assertNotDetached(state, command);
        return runPortfolioCommand({ ...this.deps, guard }, request, command);
      }
      case 'segment-view': {
        const r = request as PortfolioSegmentRequest;
        assertPortfolioHierarchy(state, r);
        const [prompt, packages, results] = await Promise.all([
          new PortfolioPromptBindingService(db).view(projectId, r.segmentId),
          new PortfolioExecutionService(db).view(projectId, r.segmentId),
          new PortfolioVideoService(db, projectRoot).view(projectId, r.segmentId),
        ]);
        let matchedMaterials: PortfolioIpcResponseMap['hairuibo:portfolio:segment-view']['matchedMaterials'] = {
          scenes: [],
          props: [],
          costumes: [],
        };
        try {
          const segment = state.segments.find((item) => item.id === r.segmentId);
          const adoptedId = segment?.adoptedPromptBindingId;
          const preferredBinding = adoptedId
            ? prompt.bindings.find((item) => item.binding.id === adoptedId)
            : prompt.bindings.at(-1);
          const segmentPromptText = preferredBinding?.version?.prompt?.trim() ?? '';
          const division = state.divisions.find((d) => d.id === r.actOrEpisodeId);
          let sceneHeadingText = division?.detachedTitle ?? '';
          if (division?.kind === 'SCENE' && !division.detachedAt) {
            try {
              const sc = new StoryService(db).getScene(division.id, projectId);
              sceneHeadingText = [sc.title, sc.location].filter(Boolean).join('\n');
            } catch {
              /* Optional scene heading lookup. */
            }
          }
          const catalog = loadSceneMaterialCatalog(db, projectId, r.workId, r.actOrEpisodeId);
          const match = resolveSegmentSceneAndPropAssets(catalog, segmentPromptText, sceneHeadingText, {
            ...(segment?.plannedScenes !== undefined ? { scenes: segment.plannedScenes } : {}),
            ...(segment?.plannedProps !== undefined ? { props: segment.plannedProps } : {}),
          });
          const cloneMatched = (
            items: readonly {
              readonly id: string;
              readonly source: 'WORK_ENTRY' | 'LOCATION';
              readonly kind: 'SCENE' | 'PROP' | 'COSTUME';
              readonly name: string;
              readonly description?: string | null;
              readonly assetIds: readonly string[];
              readonly variants?: readonly {
                readonly assetId: string;
                readonly label: string;
                readonly role: string;
                readonly scenes?: readonly number[];
                readonly note?: string;
                readonly recommended?: boolean;
              }[];
            }[],
          ) =>
            items.map(({ variants, ...rest }) => ({
              ...rest,
              assetIds: [...rest.assetIds],
              ...(variants
                ? {
                    variants: variants.map((v) => ({
                      assetId: v.assetId,
                      label: v.label,
                      role: v.role,
                      ...(v.scenes ? { scenes: [...v.scenes] } : {}),
                      ...(v.note !== undefined ? { note: v.note } : {}),
                      ...(v.recommended !== undefined ? { recommended: v.recommended } : {}),
                    })),
                  }
                : {}),
            }));
          matchedMaterials = {
            scenes: cloneMatched(match.matchedScenes),
            props: cloneMatched(match.matchedProps),
            costumes: cloneMatched(match.matchedCostumes),
          };
        } catch {
          matchedMaterials = { scenes: [], props: [], costumes: [] };
        }
        return {
          prompt,
          packages: packages.packages,
          results: results.results,
          characters: new PortfolioCharacterBindingService(db).view(projectId, r.segmentId)
            .characters,
          shots: new PortfolioShotService(db).view(projectId, r.segmentId).shots,
          matchedMaterials,
        };
      }
      case 'workspace-load': {
        const r = request as PortfolioWorkspaceRequest;
        assertPortfolioHierarchy(state, r);
        return r.latest
          ? workspace.loadLatest(projectId)
          : workspace.load(projectId, r.workId ?? null, r.actOrEpisodeId ?? null);
      }
      case 'workspace-save': {
        const r = request as PortfolioWorkspaceSaveRequest;
        assertPortfolioHierarchy(state, r.state);
        return workspace.save(projectId, r.state, revision, guard);
      }
      case 'draft-load': {
        const r = request as PortfolioSegmentRequest;
        assertPortfolioHierarchy(state, r);
        return drafts.load(projectId, r.segmentId);
      }
      case 'draft-save': {
        const r = request as PortfolioDraftSaveRequest;
        assertPortfolioHierarchy(state, r);
        assertNotDetached(state, r);
        if (
          r.state.workId !== r.workId ||
          r.state.actOrEpisodeId !== r.actOrEpisodeId ||
          r.state.segmentId !== r.segmentId
        )
          throw new HairuiboError(
            PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
            'Draft scope differs from the selected segment.',
          );
        return drafts.save(projectId, r.state, revision, guard);
      }
      case 'media': {
        const r = request as PortfolioMediaRequest;
        const asset = new AssetService(db).get(projectId, r.assetId);
        const version = r.assetVersionId
          ? new AssetVersionRepository(db).findById(r.assetVersionId)
          : null;
        if (r.assetVersionId && version?.assetId !== asset.assetId)
          throw new HairuiboError(
            PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
            'Exact media Version is unavailable.',
          );
        const source = version
          ? {
              ...asset,
              mimeType: version.mimeType,
              storagePath: version.storagePath,
              sizeBytes: version.sizeBytes,
              hashSha256: version.hashSha256,
            }
          : asset;
        const media = await readPromptMedia(projectId, source, projectRoot);
        return { mimeType: media.mimeType, data: media.data };
      }
      default:
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT,
          'Unknown Portfolio operation.',
        );
    }
  }
}
