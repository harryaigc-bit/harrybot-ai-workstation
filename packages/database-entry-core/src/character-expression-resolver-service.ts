/**
 * Character Expression Resolver Service (M08-A12 + P0)
 *
 * Resolves the runtime view of a Character's Expression references.
 *
 * P0 KEY CHANGE: Resolves from SNAPSHOT, NOT live Expression.
 * - The snapshot_payload contains the frozen ResolvedExpressionPerformance
 * - Only refreshSyncState/syncExpressionToCharacters may read live source
 * - This ensures no-silent-sync: Expression updates do NOT change Character output
 *
 * Reference states (based on source availability):
 * - ACTIVE: Source Expression exists and is not archived
 * - MISSING: Source Expression not found (hard-deleted/never existed)
 * - ARCHIVED: Source Expression is soft-deleted (archived)
 * - DISCONNECTED: No snapshot available (resolution/snapshot failed)
 *
 * P0: resolvedPerformance comes from SNAPSHOT, not live Expression.
 * SOURCE_MISSING/ARCHIVED references still provide resolvedPerformance from snapshot.
 */

import type Database from 'better-sqlite3';
import type {
  CharacterExpressionReference,
  CharacterExpressionReferenceState,
  CharacterExpressionSyncState,
  ResolvedCharacterExpression,
  ResolvedExpressionPerformance,
} from '@hairuibo/shared-types';
import { CharacterExpressionReferenceRepository } from './character-expression-reference-repository';
import { CharacterExpressionSnapshotRepository } from './character-expression-snapshot-repository';
import { ExpressionRepository } from './expression-repository';

export class CharacterExpressionResolverService {
  private readonly refRepo: CharacterExpressionReferenceRepository;
  private readonly snapRepo: CharacterExpressionSnapshotRepository;
  private readonly exprRepo: ExpressionRepository;

  constructor(db: Database.Database) {
    this.refRepo = new CharacterExpressionReferenceRepository(db);
    this.snapRepo = new CharacterExpressionSnapshotRepository(db);
    this.exprRepo = new ExpressionRepository(db);
  }

  /**
   * Resolve a single Character→Expression reference.
   * P0: Reads resolvedPerformance from SNAPSHOT, NOT live Expression.
   * Reference state reflects source availability (ACTIVE/MISSING/ARCHIVED/DISCONNECTED).
   */
  resolveReference(reference: CharacterExpressionReference): ResolvedCharacterExpression {
    // Get the snapshot for this reference
    const snapshot = this.snapRepo.findByReferenceId(reference.id);

    // Check if Expression still exists (for display name and state)
    const expression = this.exprRepo.findById(reference.expressionId);

    // Determine reference state based on source availability
    let referenceState: CharacterExpressionReferenceState;
    let expressionName: string | null = expression?.name ?? null;

    if (!expression) {
      // Source Expression not found via findById (filters deleted_at IS NULL)
      // Check if it's archived (soft-deleted) or truly missing
      const archivedExpression = this.findArchivedExpression(reference.expressionId);
      if (archivedExpression) {
        referenceState = 'ARCHIVED';
        expressionName = archivedExpression.name;
      } else {
        referenceState = 'MISSING';
      }
    } else {
      referenceState = 'ACTIVE';
    }

    // Try to parse snapshot payload for resolvedPerformance
    let resolvedPerformance: ResolvedExpressionPerformance | null = null;
    if (snapshot) {
      try {
        resolvedPerformance = JSON.parse(snapshot.snapshotPayload) as ResolvedExpressionPerformance;
      } catch {
        // Snapshot payload is corrupted
        resolvedPerformance = null;
      }
    }

    // If no snapshot available, mark as DISCONNECTED
    if (!snapshot || resolvedPerformance === null) {
      referenceState = 'DISCONNECTED';
    }

    return {
      referenceId: reference.id,
      characterId: reference.characterId,
      expressionId: reference.expressionId,
      referenceRole: reference.referenceRole,
      isDefault: reference.isDefault === 1,
      priority: reference.priority,
      referenceState,
      expressionName,
      resolvedPerformance,
    };
  }

  /**
   * Resolve all Expression references for a Character.
   */
  resolveCharacterExpressions(characterId: string): ResolvedCharacterExpression[] {
    const references = this.refRepo.findByCharacterId(characterId);
    return references.map((ref) => this.resolveReference(ref));
  }

  /**
   * Get the sync state for a reference.
   */
  getSyncState(referenceId: string): CharacterExpressionSyncState | null {
    const reference = this.refRepo.findById(referenceId);
    return reference?.syncState ?? null;
  }

  /**
   * Find a soft-deleted (archived) Expression by ID.
   * This queries the table directly without the deleted_at filter.
   */
  private findArchivedExpression(expressionId: string): { id: string; name: string } | null {
    const db = (this.exprRepo as unknown as { db: import('better-sqlite3').Database }).db;
    const row = db
      .prepare(`SELECT id, name FROM t_expression WHERE id = ? AND deleted_at IS NOT NULL`)
      .get(expressionId) as { id: string; name: string } | undefined;
    return row ?? null;
  }
}
