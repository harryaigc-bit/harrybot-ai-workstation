/**
 * Delete Guard Types (M08-A33)
 *
 * Formal Reference Graph / Delete Guard semantics for the Global Database domain.
 *
 * Key concepts:
 * - OWNED_CHILD: Part of the same aggregate, auto-cascaded on delete, does NOT block deletion.
 *   Examples: ExpressionAU is owned by Expression, ActionAssetReference is owned by Action.
 * - EXTERNAL_CONSUMER: Cross-aggregate reference, must block deletion.
 *   Examples: CharacterExpressionReference references Expression from Character (different aggregate).
 *   WorkScope Binding references DatabaseEntry from Project (different DB).
 *
 * Design principle (A33 mandate):
 * - Do NOT treat all child/relations as external references.
 * - Owned children are informational (cascade info), not blockers.
 * - Only external consumers block deletion.
 */

// ---- Reference Category ----

/**
 * Classification of a reference relationship.
 *
 * OWNED_CHILD: The referencing entity is part of the same aggregate root.
 *   - Auto-cascaded when the parent is deleted.
 *   - Does NOT block deletion.
 *   - Listed in DeleteGuardResult.ownedChildren for informational purposes.
 *
 * EXTERNAL_CONSUMER: The referencing entity is in a different aggregate or database.
 *   - Must be explicitly removed or disconnected before deletion.
 *   - DOES block deletion (canDelete = false when any exist).
 *   - Listed in DeleteGuardResult.externalConsumers.
 */
export type ReferenceCategory = 'OWNED_CHILD' | 'EXTERNAL_CONSUMER';

// ---- Entity Type ----

/**
 * Entity types that can be delete-guard targets in the Global Database domain.
 */
export type DeleteGuardTargetType =
  | 'DATABASE_ENTRY'
  | 'EXPRESSION'
  | 'ACTION'
  | 'FACS_EXTENSION_SET'
  | 'DIALOGUE_CASE'
  | 'GLOBAL_SCENE_TEMPLATE';

// ---- Delete Guard Reference ----

/**
 * A single reference that relates to a delete target.
 *
 * For OWNED_CHILD references: informational, auto-cascaded on delete.
 * For EXTERNAL_CONSUMER references: blocking, must be removed before deletion.
 */
export interface DeleteGuardReference {
  /** The type of entity making the reference (e.g., 'CHARACTER_EXPRESSION_REFERENCE') */
  readonly sourceType: string;
  /** The ID of the referencing entity */
  readonly sourceId: string;
  /** Human-readable description of this reference */
  readonly description: string;
  /** Classification: owned child (cascade) or external consumer (blocking) */
  readonly category: ReferenceCategory;
  /** Whether this reference can be auto-cleaned by the system */
  readonly canAutoCleanup: boolean;
}

// ---- Delete Guard Result ----

/**
 * Result of checking whether an entity can be safely deleted.
 *
 * canDelete is true only when there are NO external consumers.
 * ownedChildren are listed for informational purposes (cascade preview).
 */
export interface DeleteGuardResult {
  /** The ID of the entity being checked */
  readonly targetId: string;
  /** The type of entity being checked */
  readonly targetType: DeleteGuardTargetType;
  /** True if the entity can be deleted (no external consumers) */
  readonly canDelete: boolean;
  /** True if the entity can be archived (soft-deleted) */
  readonly canArchive: boolean;
  /** Owned children that will be cascade-deleted (informational, not blocking) */
  readonly ownedChildren: readonly DeleteGuardReference[];
  /** External consumers that block deletion */
  readonly externalConsumers: readonly DeleteGuardReference[];
  /** Human-readable reasons for blocking (derived from externalConsumers) */
  readonly reasons: readonly string[];
}

// ---- Reference Graph Definition ----

/**
 * Defines the reference relationships for an entity type.
 * Used by DeleteGuardService to know what to check.
 */
export interface EntityReferenceGraph {
  /** The entity type this graph describes */
  readonly targetType: DeleteGuardTargetType;
  /** Owned children: auto-cascaded on delete, do NOT block */
  readonly ownedChildren: readonly OwnedChildDefinition[];
  /** External consumers: cross-aggregate references, DO block */
  readonly externalConsumers: readonly ExternalConsumerDefinition[];
}

/**
 * Definition of an owned child relationship.
 */
export interface OwnedChildDefinition {
  /** The type of the child entity */
  readonly childType: string;
  /** Description for cascade preview */
  readonly description: string;
  /** Whether the child can be auto-cleaned */
  readonly canAutoCleanup: boolean;
}

/**
 * Definition of an external consumer relationship.
 */
export interface ExternalConsumerDefinition {
  /** The type of the consuming entity */
  readonly consumerType: string;
  /** Description for the blocking reason */
  readonly description: string;
  /** The check method name on DeleteGuardService */
  readonly checkMethod: string;
}
