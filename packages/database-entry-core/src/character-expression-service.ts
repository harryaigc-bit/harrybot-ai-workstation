import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { Sha256Service } from '@hairuibo/database';
import type {
  CharacterExpressionReference,
  CharacterExpressionReferenceRole,
  CharacterExpressionSyncState,
  CharacterExpressionSnapshot,
  CharacterExpressionReferenceWithSync,
} from '@hairuibo/shared-types';
import type {
  CreateCharacterExpressionReferenceInput,
  UpdateCharacterExpressionReferenceInput,
} from './types';
import { CharacterExpressionReferenceRepository } from './character-expression-reference-repository';
import { CharacterExpressionSnapshotRepository } from './character-expression-snapshot-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { ExpressionRepository } from './expression-repository';
import { ExpressionResolverService } from './expression-resolver-service';
import { assertDefined } from '@hairuibo/shared-types';
const VALID_ROLES: readonly CharacterExpressionReferenceRole[] = [
  'DEFAULT',
  'EMOTION',
  'PERFORMANCE',
  'SCENE_CONTEXT',
  'CUSTOM',
] as const;
export class CharacterExpressionService {
  private readonly db: Database.Database;
  private readonly refRepo: CharacterExpressionReferenceRepository;
  private readonly snapRepo: CharacterExpressionSnapshotRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly exprRepo: ExpressionRepository;
  private readonly exprResolver: ExpressionResolverService;
  private readonly sha256Service: Sha256Service;
  constructor(db: Database.Database) {
    this.db = db;
    this.refRepo = new CharacterExpressionReferenceRepository(db);
    this.snapRepo = new CharacterExpressionSnapshotRepository(db);
    this.versionRepo = new DatabaseEntryVersionRepository(db);
    this.exprRepo = new ExpressionRepository(db);
    this.exprResolver = new ExpressionResolverService(db);
    this.sha256Service = new Sha256Service();
  }
  bindExpression(input: CreateCharacterExpressionReferenceInput): CharacterExpressionReference {
    if (!VALID_ROLES.includes(input.referenceRole)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_INVALID_ROLE,
        `Invalid reference role "${input.referenceRole}". Must be DEFAULT, EMOTION, PERFORMANCE, SCENE_CONTEXT, or CUSTOM.`,
      );
    }
    const existing = this.refRepo.findByCharacterAndExpression(
      input.characterId,
      input.expressionId,
    );
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_ALREADY_EXISTS,
        `Character "${input.characterId}" already has a reference to Expression "${input.expressionId}".`,
      );
    }
    const expression = this.exprRepo.findById(input.expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_EXPRESSION_NOT_FOUND,
        `Expression not found: ${input.expressionId}`,
      );
    }
    const effectiveIsDefault =
      input.referenceRole === 'DEFAULT' ? (input.isDefault ?? 1) : (input.isDefault ?? 0);
    if (effectiveIsDefault === 1) {
      const currentDefault = this.refRepo.findDefaultByCharacterId(input.characterId);
      if (currentDefault) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_DEFAULT_CONFLICT,
          `Character "${input.characterId}" already has a default Expression reference "${currentDefault.expressionId}". Remove it first or use setDefaultExpression().`,
        );
      }
    }
    const finalInput: CreateCharacterExpressionReferenceInput = {
      ...input,
      isDefault: effectiveIsDefault,
    };
    const doBind = this.db.transaction(() => {
      const reference = this.refRepo.create(finalInput);
      try {
        const resolvedPerformance = this.exprResolver.resolve(expression.id);
        const snapshotPayload = JSON.stringify(resolvedPerformance);
        const snapshotChecksum = this.sha256Service.hashString(snapshotPayload).hex;
        let sourceVersionId: string | undefined;
        let sourceChecksum: string;
        if (expression.entryId) {
          const version = this.versionRepo.findLatestByEntryId(expression.entryId);
          if (version) {
            sourceVersionId = version.id;
            sourceChecksum = version.checksum;
          } else {
            sourceChecksum = '';
          }
        } else {
          sourceChecksum = '';
        }
        this.snapRepo.create({
          referenceId: reference.id,
          characterId: reference.characterId,
          expressionId: reference.expressionId,
          sourceVersionId,
          sourceChecksum,
          snapshotChecksum,
          snapshotPayload,
        });
      } catch {
        this.refRepo.updateSyncState(reference.id, 'DISCONNECTED');
      }
      return assertDefined(
        this.refRepo.findById(reference.id),
        'Expected defined value (this.refRepo.findById(reference.id)) in character-expression-service.ts',
      );
    });
    return doBind();
  }
  unbindExpression(referenceId: string): void {
    const existing = this.refRepo.findById(referenceId);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${referenceId}`,
      );
    }
    const doUnbind = this.db.transaction(() => {
      this.snapRepo.deleteByReferenceId(referenceId);
      this.refRepo.deleteById(referenceId);
    });
    doUnbind();
  }
  setDefaultExpression(characterId: string, referenceId: string): CharacterExpressionReference {
    const existing = this.refRepo.findById(referenceId);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${referenceId}`,
      );
    }
    if (existing.characterId !== characterId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Reference "${referenceId}" does not belong to character "${characterId}".`,
      );
    }
    const doSet = this.db.transaction(() => {
      this.refRepo.clearDefaultByCharacterId(characterId);
      return this.refRepo.update(referenceId, { isDefault: 1 });
    });
    return doSet();
  }
  listCharacterExpressions(characterId: string): CharacterExpressionReference[] {
    return this.refRepo.findByCharacterId(characterId);
  }
  listByRole(
    characterId: string,
    role: CharacterExpressionReferenceRole,
  ): CharacterExpressionReference[] {
    return this.refRepo.findByCharacterAndRole(characterId, role);
  }
  getDefaultExpression(characterId: string): CharacterExpressionReference | null {
    return this.refRepo.findDefaultByCharacterId(characterId);
  }
  getReferenceById(id: string): CharacterExpressionReference | null {
    return this.refRepo.findById(id);
  }
  countByExpressionId(expressionId: string): number {
    return this.refRepo.countByExpressionId(expressionId);
  }
  countByCharacterId(characterId: string): number {
    return this.refRepo.countByCharacterId(characterId);
  }
  validateExpressionBinding(expressionId: string): { valid: boolean; reason?: string } {
    const expression = this.exprRepo.findById(expressionId);
    if (!expression) {
      return { valid: false, reason: `Expression not found or archived: ${expressionId}` };
    }
    return { valid: true };
  }
  updateReference(
    id: string,
    input: UpdateCharacterExpressionReferenceInput,
  ): CharacterExpressionReference {
    const existing = this.refRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${id}`,
      );
    }
    if (input.referenceRole !== undefined && !VALID_ROLES.includes(input.referenceRole)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_INVALID_ROLE,
        `Invalid reference role "${input.referenceRole}". Must be DEFAULT, EMOTION, PERFORMANCE, SCENE_CONTEXT, or CUSTOM.`,
      );
    }
    if (input.isDefault === 1 && existing.isDefault !== 1) {
      const doUpdate = this.db.transaction(() => {
        this.refRepo.clearDefaultByCharacterId(existing.characterId);
        return this.refRepo.update(id, input);
      });
      return doUpdate();
    }
    return this.refRepo.update(id, input);
  }
  refreshSyncState(referenceId: string): CharacterExpressionSyncState {
    const reference = this.refRepo.findById(referenceId);
    if (!reference) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${referenceId}`,
      );
    }
    let newSyncState: CharacterExpressionSyncState;
    const expression = this.exprRepo.findById(reference.expressionId);
    if (!expression) {
      const archivedExpression = this.findArchivedExpression(reference.expressionId);
      if (archivedExpression) {
        newSyncState = 'ARCHIVED';
      } else {
        newSyncState = 'SOURCE_MISSING';
      }
    } else {
      const snapshot = this.snapRepo.findByReferenceId(referenceId);
      if (!snapshot) {
        newSyncState = 'DISCONNECTED';
      } else if (!expression.entryId) {
        newSyncState = 'DISCONNECTED';
      } else {
        const currentVersion = this.versionRepo.findLatestByEntryId(expression.entryId);
        if (!currentVersion) {
          newSyncState = 'DISCONNECTED';
        } else if (currentVersion.checksum === snapshot.sourceChecksum) {
          newSyncState = 'CURRENT';
        } else {
          newSyncState = 'UPDATE_AVAILABLE';
        }
      }
    }
    this.refRepo.updateSyncState(referenceId, newSyncState);
    return newSyncState;
  }
  listCharactersReferencingExpression(
    expressionId: string,
  ): CharacterExpressionReferenceWithSync[] {
    const references = this.refRepo.findByExpressionId(expressionId);
    const results: CharacterExpressionReferenceWithSync[] = [];
    for (const ref of references) {
      const snapshot = this.snapRepo.findByReferenceId(ref.id);
      const expression = this.exprRepo.findById(ref.expressionId);
      let availableSourceChecksum: string | null = null;
      if (expression?.entryId) {
        const currentVersion = this.versionRepo.findLatestByEntryId(expression.entryId);
        if (currentVersion) {
          availableSourceChecksum = currentVersion.checksum;
        }
      }
      results.push({
        reference: ref,
        syncState: ref.syncState,
        snapshotId: snapshot?.id ?? null,
        sourceVersionId: snapshot?.sourceVersionId ?? null,
        sourceChecksum: snapshot?.sourceChecksum ?? null,
        availableSourceChecksum,
      });
    }
    return results;
  }
  syncExpressionToCharacters(
    expressionId: string,
    selectedCharacterIds: readonly string[],
  ): { synced: string[]; skipped: string[]; errors: string[] } {
    const synced: string[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];
    const expression = this.exprRepo.findById(expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }
    let resolvedPerformance: unknown;
    try {
      resolvedPerformance = this.exprResolver.resolve(expressionId);
    } catch {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_SYNC_FAILED,
        `Failed to resolve Expression "${expressionId}" for sync.`,
      );
    }
    const doSync = this.db.transaction(() => {
      for (const characterId of selectedCharacterIds) {
        const reference = this.refRepo.findByCharacterAndExpression(characterId, expressionId);
        if (!reference) {
          skipped.push(characterId);
          continue;
        }
        if (reference.syncState !== 'UPDATE_AVAILABLE' && reference.syncState !== 'DISCONNECTED') {
          if (reference.syncState === 'CURRENT') {
            skipped.push(characterId);
            continue;
          }
          skipped.push(characterId);
          continue;
        }
        try {
          const snapshotPayload = JSON.stringify(resolvedPerformance);
          const snapshotChecksum = this.sha256Service.hashString(snapshotPayload).hex;
          let sourceVersionId: string | undefined;
          let sourceChecksum: string;
          if (expression.entryId) {
            const version = this.versionRepo.findLatestByEntryId(expression.entryId);
            if (version) {
              sourceVersionId = version.id;
              sourceChecksum = version.checksum;
            } else {
              sourceChecksum = '';
            }
          } else {
            sourceChecksum = '';
          }
          this.snapRepo.deleteByReferenceId(reference.id);
          this.snapRepo.create({
            referenceId: reference.id,
            characterId: reference.characterId,
            expressionId: reference.expressionId,
            sourceVersionId,
            sourceChecksum,
            snapshotChecksum,
            snapshotPayload,
          });
          this.refRepo.updateSyncState(reference.id, 'CURRENT');
          synced.push(characterId);
        } catch {
          errors.push(characterId);
        }
      }
    });
    doSync();
    return { synced, skipped, errors };
  }
  getSnapshot(referenceId: string): CharacterExpressionSnapshot | null {
    return this.snapRepo.findByReferenceId(referenceId);
  }
  getCharacterSnapshots(characterId: string): CharacterExpressionSnapshot[] {
    return this.snapRepo.findByCharacterId(characterId);
  }
  cloneReferences(
    sourceCharacterId: string,
    targetCharacterId: string,
  ): CharacterExpressionReference[] {
    const sourceRefs = this.refRepo.findByCharacterId(sourceCharacterId);
    const doClone = this.db.transaction(() => {
      const results: CharacterExpressionReference[] = [];
      for (const ref of sourceRefs) {
        const newRef = this.refRepo.create({
          characterId: targetCharacterId,
          expressionId: ref.expressionId,
          referenceRole: ref.referenceRole,
          isDefault: ref.isDefault,
          priority: ref.priority,
          notes: ref.notes ?? undefined,
        });
        const snapshot = this.snapRepo.findByReferenceId(ref.id);
        if (snapshot) {
          this.snapRepo.create({
            referenceId: newRef.id,
            characterId: targetCharacterId,
            expressionId: snapshot.expressionId,
            sourceVersionId: snapshot.sourceVersionId ?? undefined,
            sourceChecksum: snapshot.sourceChecksum,
            snapshotChecksum: snapshot.snapshotChecksum,
            snapshotPayload: snapshot.snapshotPayload,
          });
        }
        results.push(newRef);
      }
      return results;
    });
    return doClone();
  }
  exportReferences(characterId: string): {
    references: CharacterExpressionReference[];
    snapshots: CharacterExpressionSnapshot[];
  } {
    const references = this.refRepo.findByCharacterId(characterId);
    const snapshots: CharacterExpressionSnapshot[] = [];
    for (const ref of references) {
      const snapshot = this.snapRepo.findByReferenceId(ref.id);
      if (snapshot) {
        snapshots.push(snapshot);
      }
    }
    return { references, snapshots };
  }
  importReferences(
    characterId: string,
    data: ReadonlyArray<{
      expressionId: string;
      referenceRole: CharacterExpressionReferenceRole;
      isDefault?: number;
      priority?: number;
      notes?: string;
      snapshotPayload?: string;
      sourceChecksum?: string;
      snapshotChecksum?: string;
    }>,
  ): { bound: CharacterExpressionReference[]; missing: string[] } {
    const bound: CharacterExpressionReference[] = [];
    const missing: string[] = [];
    const doImport = this.db.transaction(() => {
      for (const ref of data) {
        const expression = this.exprRepo.findById(ref.expressionId);
        if (!expression) {
          missing.push(ref.expressionId);
          continue;
        }
        const existing = this.refRepo.findByCharacterAndExpression(characterId, ref.expressionId);
        if (existing) {
          bound.push(existing);
          continue;
        }
        const created = this.refRepo.create({
          characterId,
          expressionId: ref.expressionId,
          referenceRole: ref.referenceRole,
          isDefault: ref.isDefault ?? 0,
          priority: ref.priority ?? 0,
          notes: ref.notes,
        });
        if (ref.snapshotPayload) {
          let sourceVersionId: string | undefined;
          let sourceChecksum: string;
          if (expression.entryId) {
            const version = this.versionRepo.findLatestByEntryId(expression.entryId);
            if (version) {
              sourceVersionId = version.id;
              sourceChecksum = version.checksum;
            } else {
              sourceChecksum = ref.sourceChecksum ?? '';
            }
          } else {
            sourceChecksum = ref.sourceChecksum ?? '';
          }
          const snapshotChecksum =
            ref.snapshotChecksum ?? this.sha256Service.hashString(ref.snapshotPayload).hex;
          this.snapRepo.create({
            referenceId: created.id,
            characterId,
            expressionId: ref.expressionId,
            sourceVersionId,
            sourceChecksum,
            snapshotChecksum,
            snapshotPayload: ref.snapshotPayload,
          });
        } else {
          try {
            const resolvedPerformance = this.exprResolver.resolve(ref.expressionId);
            const snapshotPayload = JSON.stringify(resolvedPerformance);
            const snapshotChecksum = this.sha256Service.hashString(snapshotPayload).hex;
            let sourceVersionId: string | undefined;
            let sourceChecksum: string;
            if (expression.entryId) {
              const version = this.versionRepo.findLatestByEntryId(expression.entryId);
              if (version) {
                sourceVersionId = version.id;
                sourceChecksum = version.checksum;
              } else {
                sourceChecksum = '';
              }
            } else {
              sourceChecksum = '';
            }
            this.snapRepo.create({
              referenceId: created.id,
              characterId,
              expressionId: ref.expressionId,
              sourceVersionId,
              sourceChecksum,
              snapshotChecksum,
              snapshotPayload,
            });
          } catch {
            this.refRepo.updateSyncState(created.id, 'DISCONNECTED');
          }
        }
        bound.push(created);
      }
    });
    doImport();
    return { bound, missing };
  }
  private findArchivedExpression(expressionId: string): { id: string; name: string } | null {
    const db = (this.exprRepo as unknown as { db: import('better-sqlite3').Database }).db;
    const row = db
      .prepare(`SELECT id, name FROM t_expression WHERE id = ? AND deleted_at IS NOT NULL`)
      .get(expressionId) as { id: string; name: string } | undefined;
    return row ?? null;
  }
}
