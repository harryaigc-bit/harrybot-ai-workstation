/**
 * Reference Engine (M07-13)
 *
 * Manages @Character, @Location, @Prop, @Asset references within script blocks.
 *
 * Architecture:
 * - Constructor takes (referenceRepo, resolver, logger) via dependency injection
 * - Resolver is an injected function that resolves entity lookups (no direct M06/M04 dependency)
 * - All references are stored as ScriptReference rows in t_script_reference
 * - Validates entity existence and project scope before saving
 *
 * Rules:
 * - Rename does NOT break entityId (entityId is stable)
 * - Entity deletion → reference becomes invalid, can be cleaned up
 * - Cross-project references are rejected
 * - Does NOT copy Character/Asset data — only stores entityId + displayText
 * - Does NOT treat local file paths as semantic references
 */

import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { ScriptReferenceRepository } from './script-reference-repository';
import type { ScriptReference, ScriptReferenceEntityType } from './types';

// ============================================================================
// Types
// ============================================================================

/** Lightweight preview of a referenced entity */
export interface EntityPreview {
  name: string;
  type: string;
  metadata?: Record<string, unknown>;
}

/** A candidate match from the resolver */
export interface ReferenceCandidate {
  entityId: string;
  entityType: ScriptReferenceEntityType;
  displayText: string;
  preview?: EntityPreview;
}

/** Resolver interface — injected to decouple from M04/M05/M06 tables */
export interface ReferenceResolver {
  resolve(
    projectId: string,
    entityType: ScriptReferenceEntityType,
    searchText: string,
  ): Promise<ReferenceCandidate[]>;
  validateEntity(
    projectId: string,
    entityType: ScriptReferenceEntityType,
    entityId: string,
  ): Promise<boolean>;
  getEntityPreview(
    projectId: string,
    entityType: ScriptReferenceEntityType,
    entityId: string,
  ): Promise<EntityPreview | null>;
}

/** Validation result for a reference */
export interface ReferenceValidationResult {
  valid: boolean;
  reason?: 'ENTITY_DELETED' | 'CROSS_PROJECT' | 'INVALID_ENTITY_TYPE' | 'UNKNOWN';
}

// ============================================================================
// Service
// ============================================================================

export class ScriptReferenceEngine {
  constructor(
    private referenceRepo: ScriptReferenceRepository,
    private resolver: ReferenceResolver,
    private logger: ILogger,
  ) {}

  // ========================================================================
  // Search & Resolve
  // ========================================================================

  /**
   * Search for entity references matching the given text.
   * Delegates to the injected resolver for actual entity lookup.
   */
  async searchReferences(
    projectId: string,
    _documentId: string,
    _blockId: string,
    entityType: ScriptReferenceEntityType,
    searchText: string,
  ): Promise<ReferenceCandidate[]> {
    this.logger.info('ReferenceEngine.searchReferences', { projectId, entityType, searchText });

    const candidates = await this.resolver.resolve(projectId, entityType, searchText);
    return candidates;
  }

  /**
   * Resolve a specific entity and save the reference.
   * Validates that the entity exists in the project before saving.
   */
  async resolveAndSave(
    projectId: string,
    documentId: string,
    blockId: string,
    entityType: ScriptReferenceEntityType,
    entityId: string,
    displayText: string,
    startOffset?: number,
    endOffset?: number,
  ): Promise<ScriptReference> {
    this.logger.info('ReferenceEngine.resolveAndSave', {
      projectId,
      documentId,
      blockId,
      entityType,
      entityId,
    });

    // Validate entity exists in project
    const isValid = await this.resolver.validateEntity(projectId, entityType, entityId);
    if (!isValid) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_REFERENCE_INVALID_ENTITY,
        `Entity not found in project: entityType=${entityType}, entityId=${entityId}, projectId=${projectId}`,
        { projectId, entityType, entityId },
      );
    }

    // Save the reference
    const reference = this.referenceRepo.insert({
      documentId,
      blockId,
      entityType,
      entityId,
      startOffset,
      endOffset,
      displayText,
    });

    return reference;
  }

  // ========================================================================
  // Validation & Cleanup
  // ========================================================================

  /**
   * Validate a reference by checking if the referenced entity still exists.
   */
  async validateReference(
    projectId: string,
    reference: ScriptReference,
  ): Promise<ReferenceValidationResult> {
    // Validate entity type is supported
    const validTypes: ScriptReferenceEntityType[] = [
      'CHARACTER',
      'LOCATION',
      'ASSET',
      'PROP',
      'SCENE',
    ];
    if (!validTypes.includes(reference.entityType)) {
      return { valid: false, reason: 'INVALID_ENTITY_TYPE' };
    }

    // Check entity still exists
    const isValid = await this.resolver.validateEntity(
      projectId,
      reference.entityType,
      reference.entityId,
    );
    if (!isValid) {
      return { valid: false, reason: 'ENTITY_DELETED' };
    }

    return { valid: true };
  }

  /**
   * Clean up all invalid references in a document.
   * Returns the number of references removed.
   */
  async cleanupInvalidReferences(projectId: string, documentId: string): Promise<number> {
    this.logger.info('ReferenceEngine.cleanupInvalidReferences', { projectId, documentId });

    const references = this.referenceRepo.listByDocument(documentId);
    let removedCount = 0;

    for (const ref of references) {
      const result = await this.validateReference(projectId, ref);
      if (!result.valid) {
        this.referenceRepo.delete(ref.id);
        removedCount++;
        this.logger.info('ReferenceEngine.cleanup: removed invalid reference', {
          referenceId: ref.id,
          reason: result.reason,
        });
      }
    }

    return removedCount;
  }

  // ========================================================================
  // Query
  // ========================================================================

  /**
   * List all references for a specific block.
   */
  listByBlock(blockId: string): ScriptReference[] {
    return this.referenceRepo.listByBlock(blockId);
  }

  /**
   * List all references for a specific document.
   */
  listByDocument(documentId: string): ScriptReference[] {
    return this.referenceRepo.listByDocument(documentId);
  }

  // ========================================================================
  // Delete
  // ========================================================================

  /**
   * Delete a single reference by ID.
   */
  deleteReference(referenceId: string): void {
    this.referenceRepo.delete(referenceId);
  }

  /**
   * Delete all references for a specific block.
   */
  deleteByBlock(blockId: string): void {
    this.referenceRepo.deleteByBlock(blockId);
  }
}
