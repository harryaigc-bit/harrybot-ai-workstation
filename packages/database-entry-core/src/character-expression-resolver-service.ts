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
  resolveReference(reference: CharacterExpressionReference): ResolvedCharacterExpression {
    const snapshot = this.snapRepo.findByReferenceId(reference.id);
    const expression = this.exprRepo.findById(reference.expressionId);
    let referenceState: CharacterExpressionReferenceState;
    let expressionName: string | null = expression?.name ?? null;
    if (!expression) {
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
    let resolvedPerformance: ResolvedExpressionPerformance | null = null;
    if (snapshot) {
      try {
        resolvedPerformance = JSON.parse(snapshot.snapshotPayload) as ResolvedExpressionPerformance;
      } catch {
        resolvedPerformance = null;
      }
    }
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
  resolveCharacterExpressions(characterId: string): ResolvedCharacterExpression[] {
    const references = this.refRepo.findByCharacterId(characterId);
    return references.map((ref) => this.resolveReference(ref));
  }
  getSyncState(referenceId: string): CharacterExpressionSyncState | null {
    const reference = this.refRepo.findById(referenceId);
    return reference?.syncState ?? null;
  }
  private findArchivedExpression(expressionId: string): { id: string; name: string } | null {
    const db = (this.exprRepo as unknown as { db: import('better-sqlite3').Database }).db;
    const row = db
      .prepare(`SELECT id, name FROM t_expression WHERE id = ? AND deleted_at IS NOT NULL`)
      .get(expressionId) as { id: string; name: string } | undefined;
    return row ?? null;
  }
}
