import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  DatabaseEntry,
  DatabaseEntryBinding,
  DatabaseEntryBindingState,
  DatabaseEntryBindingRelationship,
  DatabaseEntryBindingSnapshot,
} from '@hairuibo/shared-types';
import type { DatabaseEntryCompareResult } from './types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { DatabaseEntryAssetService } from './database-entry-asset-service';
import { DatabaseEntryBindingRepository } from './database-entry-binding-repository';
import { DatabaseEntryBindingSnapshotRepository } from './database-entry-binding-snapshot-repository';
import type { CreateBindingInput, UpdateBindingInput } from './database-entry-binding-repository';
import { ActionRepository } from './action-repository';
import { ExpressionActionRepository } from './expression-action-repository';
import { ActionSequenceService } from './action-sequence-service';
import { DialogueCaseService } from './dialogue-case-service';
import { ActionInteractionService } from './action-interaction-service';
import { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
import { ActionDomainPayloadContributor } from './action-domain-payload-contributor';
import { DialogueDomainPayloadContributor } from './dialogue-domain-payload-contributor';
import { SceneTemplateDomainPayloadContributor } from './scene-template-domain-payload-contributor';
import { ExpressionActionDomainPayloadContributor } from './expression-action-domain-payload-contributor';
import { ExpressionDomainPayloadContributor } from './expression-domain-payload-contributor';
import { GlobalSceneTemplateRepository } from './global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
import { TemplateActorMarkRepository } from './template-actor-mark-repository';
import { TemplateMovementPathRepository } from './template-movement-path-repository';
import { TemplateActionAxisRepository } from './template-action-axis-repository';
import { TemplateCameraSetupRepository } from './template-camera-setup-repository';
import { TemplateInteractionPointRepository } from './template-interaction-point-repository';
import { TemplateImpactPointRepository } from './template-impact-point-repository';
import { assertDefined } from '@hairuibo/shared-types';
const TERMINAL_STATES: readonly DatabaseEntryBindingState[] = ['DISCONNECTED', 'FORKED'];
export class DatabaseBindingService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly assetService: DatabaseEntryAssetService;
  private readonly bindingRepo: DatabaseEntryBindingRepository;
  private readonly snapshotRepo: DatabaseEntryBindingSnapshotRepository;
  private readonly contributorRegistry: DomainPayloadContributorRegistry;
  private readonly logger?: ILogger;
  constructor(
    globalDb: Database.Database,
    projectDb: Database.Database,
    logger?: ILogger,
    actionSequenceService?: ActionSequenceService,
    dialogueCaseService?: DialogueCaseService,
  ) {
    if (!actionSequenceService) {
      actionSequenceService = new ActionSequenceService(globalDb);
      actionSequenceService.setInteractionService(new ActionInteractionService(globalDb));
    }
    dialogueCaseService ??= new DialogueCaseService(globalDb);
    this.entryRepo = new DatabaseEntryRepository(globalDb);
    this.versionRepo = new DatabaseEntryVersionRepository(globalDb);
    this.bindingRepo = new DatabaseEntryBindingRepository(projectDb);
    this.snapshotRepo = new DatabaseEntryBindingSnapshotRepository(projectDb);
    this.logger = logger;
    this.contributorRegistry = new DomainPayloadContributorRegistry();
    this.contributorRegistry.register(new ExpressionDomainPayloadContributor(globalDb));
    const actionRepo = new ActionRepository(globalDb);
    this.contributorRegistry.register(
      new ActionDomainPayloadContributor(actionRepo, actionSequenceService),
    );
    this.contributorRegistry.register(new DialogueDomainPayloadContributor(dialogueCaseService));
    const sceneTemplateRepo = new GlobalSceneTemplateRepository(globalDb);
    const anchorRepo = new TemplateSpatialAnchorRepository(globalDb);
    const blockingPresetRepo = new TemplateBlockingPresetRepository(globalDb);
    const participantSlotRepo = new TemplateParticipantSlotRepository(globalDb);
    const actorMarkRepo = new TemplateActorMarkRepository(globalDb);
    const movementPathRepo = new TemplateMovementPathRepository(globalDb);
    const actionAxisRepo = new TemplateActionAxisRepository(globalDb);
    const cameraSetupRepo = new TemplateCameraSetupRepository(globalDb);
    const interactionPointRepo = new TemplateInteractionPointRepository(globalDb);
    const impactPointRepo = new TemplateImpactPointRepository(globalDb);
    this.contributorRegistry.register(
      new SceneTemplateDomainPayloadContributor(
        sceneTemplateRepo,
        anchorRepo,
        blockingPresetRepo,
        participantSlotRepo,
        actorMarkRepo,
        movementPathRepo,
        actionAxisRepo,
        cameraSetupRepo,
        interactionPointRepo,
        impactPointRepo,
      ),
    );
    const eaRepo = new ExpressionActionRepository(globalDb);
    this.contributorRegistry.register(new ExpressionActionDomainPayloadContributor(eaRepo));
    this.assetService = new DatabaseEntryAssetService(
      globalDb,
      actionSequenceService,
      this.contributorRegistry,
    );
  }
  bindEntryToProject(
    sourceEntryId: string,
    projectId: string,
    relationshipType: DatabaseEntryBindingRelationship = 'REFERENCE',
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    const entry = this.entryRepo.findById(sourceEntryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot bind: Global Database Entry not found: ${sourceEntryId}`,
      );
    }
    const existing = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId, true);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
        `Binding already exists for project ${projectId} and entry ${sourceEntryId}`,
        { bindingId: existing.id },
      );
    }
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const sourceChecksum = this.computeChecksum(entry);
    const input: CreateBindingInput = {
      projectId,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      relationshipType,
    };
    const binding = this.bindingRepo.create(input);
    const snapshotPayload = this.serializeEntry(entry);
    const snapshotChecksum = this.computeChecksum(entry);
    const snapshot = this.snapshotRepo.create({
      linkId: binding.id,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      snapshotChecksum,
      snapshotPayload,
    });
    this.logger?.info('DatabaseEntry binding created with snapshot', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
      relationshipType,
    });
    return { binding, snapshot };
  }
  unbindEntryFromProject(sourceEntryId: string, projectId: string): boolean {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    if (binding.bindingState === 'DISCONNECTED') {
      return true;
    }
    const updated = this.bindingRepo.update(binding.id, {
      bindingState: 'DISCONNECTED',
    });
    if (!updated) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_UNBIND_FAILED,
        `Failed to disconnect binding: ${binding.id}`,
      );
    }
    this.logger?.info('DatabaseEntry binding disconnected', {
      bindingId: binding.id,
      sourceEntryId,
      projectId,
    });
    return true;
  }
  copyGlobalEntryToProject(
    sourceEntryId: string,
    projectId: string,
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot copy: Global Database Entry not found: ${sourceEntryId}`,
      );
    }
    const existing = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId, true);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
        `Binding already exists for project ${projectId} and entry ${sourceEntryId}. Use refreshBindingState or forkProjectBinding instead.`,
        { bindingId: existing.id },
      );
    }
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const sourceChecksum = this.computeChecksum(sourceEntry);
    const input: CreateBindingInput = {
      projectId,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      relationshipType: 'COPY',
    };
    const binding = this.bindingRepo.create(input);
    const snapshotPayload = this.serializeEntry(sourceEntry);
    const snapshotChecksum = this.computeChecksum(sourceEntry);
    const snapshot = this.snapshotRepo.create({
      linkId: binding.id,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      snapshotChecksum,
      snapshotPayload,
    });
    this.logger?.info('DatabaseEntry copied to project (snapshot-based)', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
    });
    return { binding, snapshot };
  }
  getBindingState(sourceEntryId: string, projectId: string): DatabaseEntryBinding {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    return binding;
  }
  refreshBindingState(sourceEntryId: string, projectId: string): DatabaseEntryBinding {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    if (TERMINAL_STATES.includes(binding.bindingState)) {
      return binding;
    }
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      return this.updateBindingState(binding.id, 'SOURCE_MISSING');
    }
    const currentChecksum = this.computeChecksum(sourceEntry);
    if (binding.sourceChecksum === currentChecksum) {
      if (binding.relationshipType === 'COPY') {
        const snapshot = this.snapshotRepo.findByLinkId(binding.id);
        if (
          snapshot &&
          snapshot.snapshotChecksum &&
          snapshot.snapshotChecksum !== currentChecksum
        ) {
          return this.updateBindingState(binding.id, 'LOCAL_MODIFIED');
        }
      }
      return this.updateBindingState(binding.id, 'CURRENT', currentChecksum);
    }
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const updated = this.bindingRepo.update(binding.id, {
      bindingState: 'UPDATE_AVAILABLE',
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: currentChecksum,
    });
    this.logger?.info('Binding state refreshed: UPDATE_AVAILABLE', {
      bindingId: binding.id,
      sourceEntryId,
      projectId,
    });
    return assertDefined(
      updated,
      'Expected defined value (updated) in database-binding-service.ts',
    );
  }
  compareBindingVersion(sourceEntryId: string, projectId: string): DatabaseEntryCompareResult {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot || !snapshot.snapshotPayload) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_SOURCE_MISSING,
        `No snapshot found for binding: ${binding.id}`,
      );
    }
    const payload = JSON.parse(snapshot.snapshotPayload) as Record<string, unknown>;
    const snapshotEntry = this.deserializeEntry(payload, sourceEntryId);
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      return {
        sourceEntry: snapshotEntry,
        targetEntry: snapshotEntry,
        isIdentical: true,
        differences: [],
      };
    }
    return this.assetService.compareEntryRecords(sourceEntry, snapshotEntry, payload);
  }
  forkProjectBinding(
    sourceEntryId: string,
    projectId: string,
    name?: string,
  ): { forkedSnapshot: DatabaseEntryBindingSnapshot; originalBinding: DatabaseEntryBinding } {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    if (binding.bindingState === 'FORKED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `Binding is already forked: ${binding.id}`,
      );
    }
    if (binding.bindingState === 'DISCONNECTED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `Cannot fork a disconnected binding: ${binding.id}`,
      );
    }
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `No snapshot found for binding: ${binding.id}`,
      );
    }
    if (name && snapshot.snapshotPayload) {
      const payload = JSON.parse(snapshot.snapshotPayload) as Record<string, unknown>;
      payload['name'] = name;
      const entryRecord = payload['entryRecord'];
      if (entryRecord !== null && typeof entryRecord === 'object' && !Array.isArray(entryRecord))
        payload['entryRecord'] = { ...entryRecord, name };
      this.snapshotRepo.update(snapshot.id, {
        snapshotPayload: JSON.stringify(payload),
        snapshotChecksum: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
      });
    }
    const originalBinding = assertDefined(
      this.bindingRepo.update(binding.id, {
        bindingState: 'FORKED',
        relationshipType: 'FORK',
      }),
      "Expected defined value (this.bindingRepo.update(binding.id, { bindingState: 'FORK...) in database-binding-service.ts",
    );
    const forkedSnapshot = assertDefined(
      this.snapshotRepo.findByLinkId(binding.id),
      'Expected defined value (this.snapshotRepo.findByLinkId(binding.id)) in database-binding-service.ts',
    );
    this.logger?.info('DatabaseEntry binding forked (snapshot-based)', {
      bindingId: binding.id,
      snapshotId: forkedSnapshot.id,
      sourceEntryId,
      projectId,
    });
    return { forkedSnapshot, originalBinding };
  }
  listProjectBindings(projectId: string): {
    bindings: readonly DatabaseEntryBinding[];
    total: number;
  } {
    const result = this.bindingRepo.findByProject(projectId);
    return { bindings: result.records, total: result.total };
  }
  listEntryBindings(sourceEntryId: string): {
    bindings: readonly DatabaseEntryBinding[];
    total: number;
  } {
    const result = this.bindingRepo.findBySourceEntry(sourceEntryId);
    return { bindings: result.records, total: result.total };
  }
  countActiveBindings(sourceEntryId: string): number {
    const result = this.bindingRepo.findBySourceEntry(sourceEntryId);
    return result.records.filter(
      (b) => b.bindingState !== 'DISCONNECTED' && b.bindingState !== 'FORKED',
    ).length;
  }
  updateFromSource(
    sourceEntryId: string,
    projectId: string,
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    if (TERMINAL_STATES.includes(binding.bindingState)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `Cannot update from source: binding is in terminal state ${binding.bindingState}`,
      );
    }
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_SOURCE_MISSING,
        `Source entry no longer exists: ${sourceEntryId}`,
      );
    }
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `No snapshot found for binding: ${binding.id}`,
      );
    }
    const snapshotPayload = this.serializeEntry(sourceEntry);
    const snapshotChecksum = this.computeChecksum(sourceEntry);
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const updatedSnapshot = this.snapshotRepo.update(snapshot.id, {
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: snapshotChecksum,
      snapshotChecksum,
      snapshotPayload,
    });
    const updatedBinding = this.bindingRepo.update(binding.id, {
      bindingState: 'CURRENT',
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: snapshotChecksum,
    });
    this.logger?.info('Snapshot updated from source', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
    });
    return {
      binding: assertDefined(
        updatedBinding,
        'Expected defined value (updatedBinding) in database-binding-service.ts',
      ),
      snapshot: assertDefined(
        updatedSnapshot,
        'Expected defined value (updatedSnapshot) in database-binding-service.ts',
      ),
    };
  }
  getSnapshot(sourceEntryId: string, projectId: string): DatabaseEntryBindingSnapshot | null {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      return null;
    }
    return this.snapshotRepo.findByLinkId(binding.id);
  }
  private updateBindingState(
    bindingId: string,
    newState: DatabaseEntryBindingState,
    newChecksum?: string,
  ): DatabaseEntryBinding {
    const input: UpdateBindingInput =
      newChecksum !== undefined
        ? { bindingState: newState, sourceChecksum: newChecksum }
        : { bindingState: newState };
    const updated = this.bindingRepo.update(bindingId, input);
    if (!updated) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `Failed to update binding state: ${bindingId}`,
      );
    }
    return updated;
  }
  private computeChecksum(entry: DatabaseEntry): string {
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);
    const contributor = this.contributorRegistry.resolve(entry);
    if (contributor) {
      const domainPayload = contributor.getCanonicalPayload(entry);
      if (domainPayload) {
        hash.update(`|${domainPayload.key}:`);
        hash.update(JSON.stringify(domainPayload.payload));
      }
    }
    return hash.digest('hex');
  }
  private serializeEntry(entry: DatabaseEntry): string {
    const base: Record<string, unknown> = {
      snapshotSchemaVersion: 'hairuibo-database-entry-snapshot/2',
      entryRecord: entry,
      id: entry.id,
      category: entry.category,
      name: entry.name,
      description: entry.description,
      contentJson: entry.contentJson,
      sourceIdentity: entry.sourceIdentity,
      sourceType: entry.sourceType,
      sourceVersion: entry.sourceVersion,
      sourceFingerprint: entry.sourceFingerprint,
      isBuiltIn: entry.isBuiltIn,
      sortOrder: entry.sortOrder,
      metadata: entry.metadata,
    };
    const contributor = this.contributorRegistry.resolve(entry);
    if (contributor) {
      const domainPayload = contributor.getCanonicalPayload(entry);
      if (domainPayload) {
        base[domainPayload.key] = domainPayload.payload;
      }
    }
    return JSON.stringify(base);
  }
  private deserializeEntry(payload: Record<string, unknown>, sourceEntryId: string): DatabaseEntry {
    const entry = (payload['entryRecord'] ?? payload) as Partial<DatabaseEntry>;
    return {
      id: entry.id ?? sourceEntryId,
      entryType: entry.entryType ?? entry.category ?? '',
      category: entry.category ?? '',
      name: entry.name ?? '',
      description: entry.description ?? null,
      contentJson: entry.contentJson ?? null,
      sourceIdentity: entry.sourceIdentity ?? 'IMPORTED',
      sourceType: entry.sourceType ?? null,
      sourceVersion: entry.sourceVersion ?? null,
      sourceFingerprint: entry.sourceFingerprint ?? null,
      isBuiltIn: entry.isBuiltIn ?? 0,
      sortOrder: entry.sortOrder ?? 0,
      metadata: entry.metadata ?? null,
      createdAt: entry.createdAt ?? '',
      updatedAt: entry.updatedAt ?? '',
    };
  }
}
