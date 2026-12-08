import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  DatabaseEntry,
  DatabaseEntryUpdateState,
  DatabaseEntryVersion,
  DatabaseEntryCompareResult,
  DatabaseEntryFieldDifference,
  DatabaseEntryFieldChangeType,
  DatabaseEntryVersionInfo,
  DatabaseEntryForkInput,
  DatabaseEntryForkResult,
  DatabaseEntryDeleteGuardResult,
  CreateDatabaseEntryVersionInput,
} from './types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { ActionRepository } from './action-repository';
import type { ActionSequenceService } from './action-sequence-service';
import type { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
import { assertDefined } from '@hairuibo/shared-types';
export const EXTERNAL_ENTITY_TYPE_DATABASE_ENTRY = 'DATABASE_ENTRY' as const;
export const EXTERNAL_SCOPE_GLOBAL_DATABASE = 'GLOBAL_DATABASE' as const;
export class DatabaseEntryAssetService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly actionRepo: ActionRepository;
  private readonly actionSequenceService?: ActionSequenceService;
  private readonly contributorRegistry?: DomainPayloadContributorRegistry;
  constructor(
    db: Database.Database,
    actionSequenceService?: ActionSequenceService,
    contributorRegistry?: DomainPayloadContributorRegistry,
  ) {
    this.entryRepo = new DatabaseEntryRepository(db);
    this.versionRepo = new DatabaseEntryVersionRepository(db);
    this.actionRepo = new ActionRepository(db);
    this.actionSequenceService = actionSequenceService;
    this.contributorRegistry = contributorRegistry;
  }
  getVersionInfo(entryId: string): DatabaseEntryVersionInfo {
    const info = this.entryRepo.getVersionInfo(entryId);
    if (!info) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }
    return info;
  }
  compareEntries(sourceId: string, targetId: string): DatabaseEntryCompareResult {
    const source = this.entryRepo.findById(sourceId);
    if (!source) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Source Database Entry not found: ${sourceId}`,
      );
    }
    const target = this.entryRepo.findById(targetId);
    if (!target) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Target Database Entry not found: ${targetId}`,
      );
    }
    return this.compareEntryRecords(source, target);
  }
  compareEntryRecords(
    source: DatabaseEntry,
    target: DatabaseEntry,
    snapshot?: Readonly<Record<string, unknown>>,
  ): DatabaseEntryCompareResult {
    const differences: DatabaseEntryFieldDifference[] = [];
    const fields: Array<{
      field: string;
      src: string | number | null;
      tgt: string | number | null;
    }> = [
      { field: 'name', src: source.name, tgt: target.name },
      { field: 'description', src: source.description, tgt: target.description },
      { field: 'category', src: source.category, tgt: target.category },
      { field: 'contentJson', src: source.contentJson, tgt: target.contentJson },
      { field: 'sourceIdentity', src: source.sourceIdentity, tgt: target.sourceIdentity },
      { field: 'sourceType', src: source.sourceType, tgt: target.sourceType },
      { field: 'sourceVersion', src: source.sourceVersion, tgt: target.sourceVersion },
      { field: 'sourceFingerprint', src: source.sourceFingerprint, tgt: target.sourceFingerprint },
    ];
    for (const f of fields) {
      if (f.src !== f.tgt) {
        const changeType = this.classifyChange(f.src, f.tgt);
        differences.push({
          field: f.field,
          changeType,
          sourceValue: f.src,
          targetValue: f.tgt,
        });
      }
    }
    let domainPayloadChanged = false;
    if (this.contributorRegistry) {
      const sourceContributor = this.contributorRegistry.resolve(source);
      const targetContributor = this.contributorRegistry.resolve(target);
      if (sourceContributor || targetContributor) {
        const sourcePayload = sourceContributor?.getCanonicalPayload(source) ?? null;
        const targetPayloadKey = sourcePayload?.key;
        const targetPayload = snapshot === undefined
          ? (targetContributor?.getCanonicalPayload(target) ?? null)
          : targetPayloadKey !== undefined && Object.hasOwn(snapshot, targetPayloadKey)
            ? { key: targetPayloadKey, payload: snapshot[targetPayloadKey] }
            : null;
        domainPayloadChanged = JSON.stringify(sourcePayload) !== JSON.stringify(targetPayload);
      }
    }
    return {
      sourceEntry: source,
      targetEntry: target,
      differences,
      isIdentical: differences.length === 0 && !domainPayloadChanged,
      domainPayloadChanged,
    };
  }
  private classifyChange(
    sourceValue: string | number | null,
    targetValue: string | number | null,
  ): DatabaseEntryFieldChangeType {
    const srcEmpty = sourceValue === null || sourceValue === '' || sourceValue === 0;
    const tgtEmpty = targetValue === null || targetValue === '' || targetValue === 0;
    if (srcEmpty && !tgtEmpty) return 'ADDED';
    if (!srcEmpty && tgtEmpty) return 'REMOVED';
    return 'MODIFIED';
  }
  checkSourceSync(entryId: string): { versionMismatch: boolean; fingerprintMismatch: boolean } {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }
    if (!entry.sourceType || !entry.sourceVersion) {
      return { versionMismatch: false, fingerprintMismatch: false };
    }
    return { versionMismatch: false, fingerprintMismatch: false };
  }
  getEntryVersions(entryId: string): DatabaseEntryVersion[] {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findByEntryId(entryId);
  }
  getLatestVersion(entryId: string): DatabaseEntryVersion | null {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findLatestByEntryId(entryId);
  }
  getVersionByNumber(entryId: string, versionNumber: number): DatabaseEntryVersion | null {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findByEntryIdAndVersion(entryId, versionNumber);
  }
  createVersionSnapshot(
    entryId: string,
    createdBy?: string,
    source?: string,
  ): DatabaseEntryVersion {
    this.ensureEntryExists(entryId);
    const entry = assertDefined(
      this.entryRepo.findById(entryId),
      'Expected defined value (this.entryRepo.findById(entryId)) in database-entry-asset-service.ts',
    );
    const checksum = this.computeChecksum(entry);
    const input: CreateDatabaseEntryVersionInput = {
      entryId,
      checksum,
      sourceVersion: entry.sourceVersion ?? undefined,
      createdBy,
      source,
    };
    return this.versionRepo.create(input);
  }
  private computeChecksum(entry: DatabaseEntry): string {
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);
    if (this.contributorRegistry) {
      const contributor = this.contributorRegistry.resolve(entry);
      if (contributor) {
        const domainPayload = contributor.getCanonicalPayload(entry);
        if (domainPayload) {
          hash.update('|' + domainPayload.key + ':');
          hash.update(JSON.stringify(domainPayload.payload));
        }
      }
    } else if (entry.category === 'ACTION' && this.actionSequenceService) {
      const action = this.actionRepo.findByEntryId(entry.id);
      if (action && action.mode === 'SEQUENCE') {
        const sequence = this.actionSequenceService.getSequenceByActionId(action.id);
        if (sequence) {
          const timeline = this.actionSequenceService.getTimeline(sequence.id);
          if (timeline) {
            hash.update('|sequence:');
            hash.update(JSON.stringify(timeline));
          }
        }
      }
    }
    return hash.digest('hex');
  }
  getUpdateState(entryId: string): DatabaseEntryUpdateState {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }
    if (entry.sourceIdentity === 'USER_FORK') {
      return 'FORKED';
    }
    if (!entry.sourceType && !entry.sourceVersion) {
      return 'DISCONNECTED';
    }
    if (entry.sourceIdentity === 'OFFICIAL') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      return 'CURRENT';
    }
    if (entry.sourceIdentity === 'USER_CREATED') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      return 'CURRENT';
    }
    if ((entry.sourceIdentity as string) === 'IMPORTED') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      return 'CURRENT';
    }
    return 'DISCONNECTED';
  }
  forkEntry(input: DatabaseEntryForkInput): DatabaseEntryForkResult {
    const original = this.entryRepo.findById(input.entryId);
    if (!original) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot fork: Database Entry not found: ${input.entryId}`,
      );
    }
    const forkedEntry = this.entryRepo.create({
      category: original.category,
      name: input.name ?? `${original.name} (Fork)`,
      description: original.description ?? undefined,
      contentJson: original.contentJson ?? undefined,
      sourceIdentity: 'USER_FORK',
      sourceType: `fork:${original.id}`,
      sourceVersion: original.sourceVersion ?? undefined,
      sourceFingerprint: original.sourceFingerprint ?? undefined,
      isBuiltIn: 0, // Forked entries are never built-in
      sortOrder: original.sortOrder,
      metadata: original.metadata ?? undefined,
    });
    const forkedVersion = this.versionRepo.create({
      entryId: forkedEntry.id,
      checksum: this.computeChecksum(forkedEntry),
      sourceVersion: forkedEntry.sourceVersion ?? undefined,
      createdBy: input.createdBy,
      source: `fork:${original.id}`,
    });
    return {
      originalEntryId: original.id,
      forkedEntry,
      forkedVersion,
    };
  }
  deleteGuard(entryId: string): DatabaseEntryDeleteGuardResult {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }
    const reasons: string[] = [];
    let canDelete = true;
    const canArchive = true;
    if (entry.sourceIdentity === 'OFFICIAL') {
      canDelete = false;
      reasons.push('OFFICIAL entries cannot be deleted; use archive instead');
    }
    const versionCount = this.versionRepo.getVersionCount(entryId);
    if (versionCount > 0) {
      reasons.push(`Entry has ${versionCount} version(s) that will be cascade-deleted`);
    }
    const bindingCount = 0;
    return {
      entryId,
      canDelete,
      canArchive,
      reasons,
      bindingCount,
      versionCount,
    };
  }
  bindToProject(
    _entryId: string,
    _projectId: string,
  ): { entryId: string; projectId: string; bound: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
      'bindToProject requires cross-database coordination — implement in IPC handler',
    );
  }
  unbindFromProject(
    _entryId: string,
    _projectId: string,
  ): { entryId: string; projectId: string; unbound: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_UNBIND_FAILED,
      'unbindFromProject requires cross-database coordination — implement in IPC handler',
    );
  }
  listBindings(_entryId: string): {
    entryId: string;
    bindings: ReadonlyArray<{ projectId: string; linkState: string }>;
  } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
      'listBindings requires cross-database coordination — implement in IPC handler',
    );
  }
  copyToProject(
    _templateId: string,
    _projectId: string,
  ): { templateId: string; projectId: string; copied: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_COPY_TO_PROJECT_FAILED,
      'copyToProject is deprecated — use SceneTemplateCopyService.copyToProject() for A26 cross-DB copy',
    );
  }
  private ensureEntryExists(id: string): void {
    const entry = this.entryRepo.findById(id);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${id}`,
      );
    }
  }
}
