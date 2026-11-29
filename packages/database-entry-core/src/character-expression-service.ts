/**
 * Character Expression Service (M08-A12 + P0 + FINAL)
 *
 * Manages Character↔Expression reference relationships.
 *
 * Key design principles:
 * 1. Character holds Expression REFERENCE (not copy)
 * 2. No cross-DB FK — characterId/expressionId are soft references
 * 3. New binding to archived Expression is rejected
 * 4. Existing binding to archived Expression remains resolvable
 * 5. Clone Character copies references + snapshots (shared Expression, not copied)
 * 6. Only one DEFAULT reference per character
 * 7. Delete guard: Expression delete blocked if reference count > 0
 * 8. Transaction safety: bind/unbind/setDefault are atomic
 *
 * P0 additions:
 * 9. bindExpression creates a snapshot (frozen resolved performance)
 * 10. Resolver reads from SNAPSHOT, NOT live Expression
 * 11. No silent sync — Expression update does NOT change Character output
 * 12. refreshSyncState() compares source vs snapshot checksum
 * 13. syncExpressionToCharacters() only updates selected Characters
 *
 * FINAL alignment:
 * 14. sourceVersionId = A07 DatabaseEntryVersion.id (formal version ID)
 * 15. sourceChecksum = A07 DatabaseEntryVersion.checksum (formal version checksum)
 * 16. snapshotChecksum = Sha256Service.hashString(payload).hex (payload integrity)
 * 17. refresh compares currentVersion.checksum vs snapshot.sourceChecksum
 * 18. Expression.entryId → DatabaseEntryVersion → versionId/checksum
 * 19. No expressionId:updatedAt fingerprint, no FNV-1a hash
 */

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

// ---- Validation Constants ----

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

  // ================================================================
  // Bind / Unbind
  // ================================================================

  /** Bind an Expression to a Character (transaction, creates snapshot) */
  bindExpression(input: CreateCharacterExpressionReferenceInput): CharacterExpressionReference {
    // Validate referenceRole
    if (!VALID_ROLES.includes(input.referenceRole)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_INVALID_ROLE,
        `Invalid reference role "${input.referenceRole}". Must be DEFAULT, EMOTION, PERFORMANCE, SCENE_CONTEXT, or CUSTOM.`,
      );
    }

    // Check for duplicate binding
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

    // Validate Expression exists and is not archived
    const expression = this.exprRepo.findById(input.expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_EXPRESSION_NOT_FOUND,
        `Expression not found: ${input.expressionId}`,
      );
    }

    // Handle DEFAULT logic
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
      // 1. Create the reference
      const reference = this.refRepo.create(finalInput);

      // 2. Create the snapshot (resolve Expression → frozen payload)
      // FINAL: Use A07 DatabaseEntryVersion for sourceVersionId/sourceChecksum
      // FINAL: Use Sha256Service for snapshotChecksum
      try {
        const resolvedPerformance = this.exprResolver.resolve(expression.id);
        const snapshotPayload = JSON.stringify(resolvedPerformance);
        const snapshotChecksum = this.sha256Service.hashString(snapshotPayload).hex;

        // Look up A07 version for sourceVersionId and sourceChecksum
        let sourceVersionId: string | undefined;
        let sourceChecksum: string;
        if (expression.entryId) {
          const version = this.versionRepo.findLatestByEntryId(expression.entryId);
          if (version) {
            sourceVersionId = version.id;
            sourceChecksum = version.checksum;
          } else {
            // entryId exists but no version yet — use empty checksum
            sourceChecksum = '';
          }
        } else {
          // No entryId — Expression not linked to A07 versioning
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
        // If resolution fails, still create the reference but mark as DISCONNECTED
        this.refRepo.updateSyncState(reference.id, 'DISCONNECTED');
      }

      return assertDefined(
        this.refRepo.findById(reference.id),
        'Expected defined value (this.refRepo.findById(reference.id)) in character-expression-service.ts',
      );
    });

    return doBind();
  }

  /** Unbind an Expression from a Character (deletes reference + snapshot via CASCADE) */
  unbindExpression(referenceId: string): void {
    const existing = this.refRepo.findById(referenceId);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${referenceId}`,
      );
    }

    const doUnbind = this.db.transaction(() => {
      // Snapshot is deleted by FK CASCADE, but delete explicitly for safety
      this.snapRepo.deleteByReferenceId(referenceId);
      this.refRepo.deleteById(referenceId);
    });

    doUnbind();
  }

  // ================================================================
  // Default Expression
  // ================================================================

  /** Set an existing reference as the default for a Character (transaction) */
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

  // ================================================================
  // Query
  // ================================================================

  /** List all Expression references for a Character */
  listCharacterExpressions(characterId: string): CharacterExpressionReference[] {
    return this.refRepo.findByCharacterId(characterId);
  }

  /** List Expression references by role */
  listByRole(
    characterId: string,
    role: CharacterExpressionReferenceRole,
  ): CharacterExpressionReference[] {
    return this.refRepo.findByCharacterAndRole(characterId, role);
  }

  /** Get the default Expression reference for a Character */
  getDefaultExpression(characterId: string): CharacterExpressionReference | null {
    return this.refRepo.findDefaultByCharacterId(characterId);
  }

  /** Get a specific reference by ID */
  getReferenceById(id: string): CharacterExpressionReference | null {
    return this.refRepo.findById(id);
  }

  /** Count references for an Expression (for delete guard) */
  countByExpressionId(expressionId: string): number {
    return this.refRepo.countByExpressionId(expressionId);
  }

  /** Count references for a Character */
  countByCharacterId(characterId: string): number {
    return this.refRepo.countByCharacterId(characterId);
  }

  // ================================================================
  // Validation
  // ================================================================

  /** Validate that an Expression can be bound (not archived, exists) */
  validateExpressionBinding(expressionId: string): { valid: boolean; reason?: string } {
    const expression = this.exprRepo.findById(expressionId);
    if (!expression) {
      return { valid: false, reason: `Expression not found or archived: ${expressionId}` };
    }
    return { valid: true };
  }

  // ================================================================
  // Update
  // ================================================================

  /** Update a reference's metadata (role, priority, notes) */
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

    // Validate role if changing
    if (input.referenceRole !== undefined && !VALID_ROLES.includes(input.referenceRole)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_INVALID_ROLE,
        `Invalid reference role "${input.referenceRole}". Must be DEFAULT, EMOTION, PERFORMANCE, SCENE_CONTEXT, or CUSTOM.`,
      );
    }

    // Handle DEFAULT logic on update
    if (input.isDefault === 1 && existing.isDefault !== 1) {
      const doUpdate = this.db.transaction(() => {
        this.refRepo.clearDefaultByCharacterId(existing.characterId);
        return this.refRepo.update(id, input);
      });
      return doUpdate();
    }

    return this.refRepo.update(id, input);
  }

  // ================================================================
  // Sync State (P0)
  // ================================================================

  /**
   * Refresh sync state for a single reference.
   * FINAL: Compares current A07 version checksum vs snapshot.sourceChecksum.
   * Updates sync_state on the reference row.
   */
  refreshSyncState(referenceId: string): CharacterExpressionSyncState {
    const reference = this.refRepo.findById(referenceId);
    if (!reference) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.CHAR_EXPR_REF_NOT_FOUND,
        `Character Expression Reference not found: ${referenceId}`,
      );
    }

    let newSyncState: CharacterExpressionSyncState;

    // Check if Expression still exists
    const expression = this.exprRepo.findById(reference.expressionId);
    if (!expression) {
      // Check if archived
      const archivedExpression = this.findArchivedExpression(reference.expressionId);
      if (archivedExpression) {
        newSyncState = 'ARCHIVED';
      } else {
        newSyncState = 'SOURCE_MISSING';
      }
    } else {
      // Expression exists — compare checksums
      // FINAL: Use A07 version checksum, not expressionId:updatedAt
      const snapshot = this.snapRepo.findByReferenceId(referenceId);
      if (!snapshot) {
        // No snapshot — disconnected
        newSyncState = 'DISCONNECTED';
      } else if (!expression.entryId) {
        // No entryId — cannot track version, disconnected from versioning
        newSyncState = 'DISCONNECTED';
      } else {
        const currentVersion = this.versionRepo.findLatestByEntryId(expression.entryId);
        if (!currentVersion) {
          // entryId exists but no version — disconnected
          newSyncState = 'DISCONNECTED';
        } else if (currentVersion.checksum === snapshot.sourceChecksum) {
          newSyncState = 'CURRENT';
        } else {
          newSyncState = 'UPDATE_AVAILABLE';
        }
      }
    }

    // Update the reference's sync_state
    this.refRepo.updateSyncState(referenceId, newSyncState);
    return newSyncState;
  }

  /**
   * List all Characters referencing an Expression, with sync state.
   * Returns CharacterExpressionReferenceWithSync for each reference.
   * FINAL: availableSourceChecksum uses A07 version checksum.
   */
  listCharactersReferencingExpression(
    expressionId: string,
  ): CharacterExpressionReferenceWithSync[] {
    const references = this.refRepo.findByExpressionId(expressionId);
    const results: CharacterExpressionReferenceWithSync[] = [];

    for (const ref of references) {
      const snapshot = this.snapRepo.findByReferenceId(ref.id);
      const expression = this.exprRepo.findById(ref.expressionId);

      // FINAL: Use A07 version checksum for availableSourceChecksum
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

  /**
   * Sync Expression to selected Characters only.
   * Creates new snapshots for the selected Character references.
   * Only syncs references where syncState is UPDATE_AVAILABLE.
   *
   * NO silent sync — must be called explicitly.
   */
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

    // Resolve the current Expression performance once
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

        // Only sync if UPDATE_AVAILABLE or DISCONNECTED
        if (reference.syncState !== 'UPDATE_AVAILABLE' && reference.syncState !== 'DISCONNECTED') {
          if (reference.syncState === 'CURRENT') {
            skipped.push(characterId);
            continue;
          }
          // SOURCE_MISSING or ARCHIVED — cannot sync
          skipped.push(characterId);
          continue;
        }

        try {
          // Create new snapshot (replaces old one)
          // FINAL: Use A07 version for sourceVersionId/sourceChecksum, Sha256Service for snapshotChecksum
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

          // Delete old snapshot
          this.snapRepo.deleteByReferenceId(reference.id);

          // Create new snapshot
          this.snapRepo.create({
            referenceId: reference.id,
            characterId: reference.characterId,
            expressionId: reference.expressionId,
            sourceVersionId,
            sourceChecksum,
            snapshotChecksum,
            snapshotPayload,
          });

          // Update sync state to CURRENT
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

  // ================================================================
  // Snapshot Access (P0)
  // ================================================================

  /** Get the snapshot for a reference */
  getSnapshot(referenceId: string): CharacterExpressionSnapshot | null {
    return this.snapRepo.findByReferenceId(referenceId);
  }

  /** Get all snapshots for a Character */
  getCharacterSnapshots(characterId: string): CharacterExpressionSnapshot[] {
    return this.snapRepo.findByCharacterId(characterId);
  }

  // ================================================================
  // Clone Support
  // ================================================================

  /**
   * Clone all Expression references from one Character to another.
   * References share the same Expression (not copied).
   * P0: Also clones snapshots (new local IDs, shared expression source).
   */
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

        // Clone snapshot if exists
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

  // ================================================================
  // Import / Export Support
  // ================================================================

  /**
   * Export references for a Character (reference info + snapshot data).
   * P0: Includes snapshot payload for offline transfer.
   */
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

  /**
   * Import references for a Character.
   * Rebinds if Expression exists; creates MISSING state if not.
   * P0: Also imports snapshot data if provided.
   */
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
        // Check if Expression exists (not archived)
        const expression = this.exprRepo.findById(ref.expressionId);
        if (!expression) {
          missing.push(ref.expressionId);
          continue;
        }

        // Check for duplicate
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

        // Create snapshot if payload provided
        if (ref.snapshotPayload) {
          // FINAL: Use A07 version for sourceVersionId/sourceChecksum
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
          // Resolve and create snapshot
          // FINAL: Use A07 version + Sha256Service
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
            // Resolution failed — mark as DISCONNECTED
            this.refRepo.updateSyncState(created.id, 'DISCONNECTED');
          }
        }

        bound.push(created);
      }
    });

    doImport();
    return { bound, missing };
  }

  // ================================================================
  // Internal Helpers
  // ================================================================

  /**
   * Find a soft-deleted (archived) Expression by ID.
   * Queries the table directly without the deleted_at filter.
   */
  private findArchivedExpression(expressionId: string): { id: string; name: string } | null {
    const db = (this.exprRepo as unknown as { db: import('better-sqlite3').Database }).db;
    const row = db
      .prepare(`SELECT id, name FROM t_expression WHERE id = ? AND deleted_at IS NOT NULL`)
      .get(expressionId) as { id: string; name: string } | undefined;
    return row ?? null;
  }
}
