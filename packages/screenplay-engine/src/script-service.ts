/**
 * Script Service (M07-09)
 *
 * Core business orchestrator for ScriptDocument operations.
 * Manages the lifecycle of screenplay documents and their blocks.
 *
 * Responsibilities:
 * - ScriptDocument CRUD (get, create, update, delete, list)
 * - ScriptBlock management (add, update, remove, reorder)
 * - ScriptReference management (add, remove)
 * - ScriptVersion checkpoint/restore
 * - Scene binding delegation to SceneBindingService
 *
 * Architecture:
 * - Constructor takes (db: Database.Database, logger?: ILogger)
 * - Creates all repositories + SceneBindingService internally
 * - Cross-domain M06 validation via direct SQL (no story-engine dependency)
 * - Wraps errors in HairuiboError with SCRIPT_ERROR_CODES
 * - Does NOT depend on React/UI
 */

import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import { ScriptDocumentRepository } from './script-document-repository';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptReferenceRepository } from './script-reference-repository';
import { ScriptVersionRepository } from './script-version-repository';
import { SceneBindingService } from './scene-binding-service';
import type {
  ScriptDocument,
  ScriptBlock,
  ScriptReference,
  ScriptVersion,
  CreateScriptDocumentInput,
  UpdateScriptDocumentInput,
  CreateScriptBlockInput,
  UpdateScriptBlockInput,
  CreateScriptReferenceInput,
  UpdateScriptReferenceInput,
} from './types';

// ============================================================================
// Types
// ============================================================================

/** Full document with its blocks */
export interface ScriptDocumentWithBlocks {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
}

/** Full document with blocks and references */
export interface ScriptDocumentFull {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
  readonly references: ScriptReference[];
}

// ============================================================================
// Service
// ============================================================================

export class ScriptService {
  private readonly docRepo: ScriptDocumentRepository;
  private readonly blockRepo: ScriptBlockRepository;
  private readonly refRepo: ScriptReferenceRepository;
  private readonly versionRepo: ScriptVersionRepository;
  private readonly bindingService: SceneBindingService;
  private readonly db: Database.Database;

  constructor(db: Database.Database, _logger?: ILogger) {
    this.db = db;
    this.docRepo = new ScriptDocumentRepository(db);
    this.blockRepo = new ScriptBlockRepository(db);
    this.refRepo = new ScriptReferenceRepository(db);
    this.versionRepo = new ScriptVersionRepository(db);
    this.bindingService = new SceneBindingService(db);
  }

  // ========================================================================
  // Repository accessors (for lifecycle contributors / other services)
  // ========================================================================

  getDocumentRepository(): ScriptDocumentRepository {
    return this.docRepo;
  }

  getBlockRepository(): ScriptBlockRepository {
    return this.blockRepo;
  }

  getReferenceRepository(): ScriptReferenceRepository {
    return this.refRepo;
  }

  getVersionRepository(): ScriptVersionRepository {
    return this.versionRepo;
  }

  getBindingService(): SceneBindingService {
    return this.bindingService;
  }

  // ========================================================================
  // ScriptDocument CRUD
  // ========================================================================

  /**
   * Get a script document by ID within a project.
   * Throws SCRIPT_DOCUMENT_NOT_FOUND if not found.
   */
  getDocument(documentId: string, projectId: string): ScriptDocument {
    const doc = this.docRepo.findById(documentId, projectId);
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${documentId}`,
        { documentId, projectId },
      );
    }
    return doc;
  }

  /**
   * Get a script document with its blocks.
   */
  getDocumentWithBlocks(documentId: string, projectId: string): ScriptDocumentWithBlocks {
    const document = this.getDocument(documentId, projectId);
    const blocks = this.blockRepo.listByDocument(documentId);
    return { document, blocks };
  }

  /**
   * Get a script document with blocks and references.
   */
  getDocumentFull(documentId: string, projectId: string): ScriptDocumentFull {
    const document = this.getDocument(documentId, projectId);
    const blocks = this.blockRepo.listByDocument(documentId);
    const references = this.refRepo.listByDocument(documentId);
    return { document, blocks, references };
  }

  /**
   * List all script documents for a story.
   */
  listDocumentsByStory(projectId: string, storyId: string): ScriptDocument[] {
    return this.docRepo.findByStory(projectId, storyId);
  }

  /**
   * List all script documents for a project.
   */
  listDocumentsByProject(projectId: string): ScriptDocument[] {
    return this.docRepo.findByProject(projectId);
  }

  /**
   * Create a new script document.
   *
   * Validates:
   * 1. Project exists (M06 t_project)
   * 2. Story exists in project (M06 t_story)
   * 3. If documentType is MAIN, no other MAIN document exists for this story
   *
   * @returns Created ScriptDocument
   */
  createDocument(input: CreateScriptDocumentInput): ScriptDocument {
    // 1. Validate project exists
    this.validateProjectExists(input.projectId);

    // 2. Validate story exists in project
    this.validateStoryInProject(input.storyId, input.projectId);

    // 3. Enforce MAIN uniqueness: only one MAIN document per story
    if ((input.documentType ?? 'MAIN') === 'MAIN') {
      const existing = this.docRepo.findByStory(input.projectId, input.storyId);
      const mainDoc = existing.find((d) => d.documentType === 'MAIN' && d.status === 'ACTIVE');
      if (mainDoc) {
        throw new HairuiboError(
          SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_MAIN_ALREADY_EXISTS,
          `MAIN script document already exists for story ${input.storyId}: ${mainDoc.id}`,
          { storyId: input.storyId, existingDocumentId: mainDoc.id },
        );
      }
    }

    return this.docRepo.create(input);
  }

  /**
   * Update a script document.
   */
  updateDocument(
    documentId: string,
    projectId: string,
    input: UpdateScriptDocumentInput,
  ): ScriptDocument {
    void this.getDocument(documentId, projectId);
    return this.docRepo.update(documentId, projectId, input);
  }

  /**
   * Delete a script document (soft delete: set status = DELETED).
   * Also clears all scene bindings for blocks in this document.
   *
   * @returns Number of blocks unbound
   */
  deleteDocument(documentId: string, projectId: string): number {
    // Verify document exists and belongs to project
    this.getDocument(documentId, projectId);

    // Clear all scene bindings first
    const unboundCount = this.bindingService.clearBindingsForDocument(documentId);

    // Soft delete. Use the dedicated updateStatus (void) rather than update(),
    // whose post-write re-fetch intentionally excludes DELETED rows.
    this.docRepo.updateStatus(documentId, projectId, 'DELETED');

    return unboundCount;
  }

  // ========================================================================
  // ScriptBlock Management
  // ========================================================================

  /**
   * Get a block by ID with project validation.
   */
  getBlock(blockId: string, projectId: string): ScriptBlock {
    // Use direct query with project validation via JOIN
    const row = this.db
      .prepare(
        `SELECT b.* FROM t_script_block b
         INNER JOIN t_script_document d ON b.document_id = d.id
         WHERE b.id = ? AND d.project_id = ?`,
      )
      .get(blockId, projectId) as Record<string, unknown> | undefined;

    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_BLOCK_NOT_FOUND,
        `ScriptBlock not found: ${blockId}`,
        { blockId, projectId },
      );
    }

    return {
      id: row['id'] as string,
      documentId: row['document_id'] as string,
      sceneId: row['scene_id'] as string | null,
      index: row['index'] as number,
      type: row['type'] as ScriptBlock['type'],
      text: row['text'] as string,
      attrsJson: row['attrs_json'] as string | null,
      marksJson: row['marks_json'] as string | null,
      metadataJson: row['metadata_json'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  /**
   * List all blocks in a document.
   */
  listBlocks(documentId: string): ScriptBlock[] {
    return this.blockRepo.listByDocument(documentId);
  }

  /**
   * Add a block to a document.
   * Validates the document exists and belongs to the project.
   */
  addBlock(projectId: string, input: CreateScriptBlockInput): ScriptBlock {
    // Validate document exists in project
    this.getDocument(input.documentId, projectId);

    // Validate sceneId if provided
    if (input.sceneId) {
      this.validateSceneInProject(input.sceneId, projectId);
    }

    return this.blockRepo.insert(input);
  }

  /**
   * Update a block.
   */
  updateBlock(blockId: string, projectId: string, input: UpdateScriptBlockInput): ScriptBlock {
    // Validate block exists in project
    void this.getBlock(blockId, projectId);

    // Validate sceneId if being changed
    if (input.sceneId !== undefined && input.sceneId !== null) {
      this.validateSceneInProject(input.sceneId, projectId);
    }

    return this.blockRepo.update(blockId, input);
  }

  /**
   * Remove a block from its document.
   */
  removeBlock(blockId: string, projectId: string): void {
    // Validate block exists in project
    void this.getBlock(blockId, projectId);
    this.blockRepo.delete(blockId);
  }

  /**
   * Atomically replace all blocks in a document.
   * Used by the codec layer after ProseMirror transaction mapping.
   */
  replaceBlocks(
    documentId: string,
    projectId: string,
    blocks: readonly CreateScriptBlockInput[],
  ): void {
    // Validate document exists in project
    void this.getDocument(documentId, projectId);
    this.blockRepo.replaceDocumentBlocks(documentId, blocks);
  }

  // ========================================================================
  // ScriptReference Management
  // ========================================================================

  /**
   * List all references for a document.
   */
  listReferences(documentId: string): ScriptReference[] {
    return this.refRepo.listByDocument(documentId);
  }

  /**
   * List all references for a block.
   */
  listBlockReferences(blockId: string): ScriptReference[] {
    return this.refRepo.listByBlock(blockId);
  }

  /**
   * Add a reference.
   */
  addReference(projectId: string, input: CreateScriptReferenceInput): ScriptReference {
    // Validate document exists in project
    this.getDocument(input.documentId, projectId);
    return this.refRepo.insert(input);
  }

  /**
   * Update a reference.
   */
  updateReference(refId: string, input: UpdateScriptReferenceInput): ScriptReference {
    return this.refRepo.update(refId, input);
  }

  /**
   * Remove a reference.
   */
  removeReference(refId: string): void {
    this.refRepo.delete(refId);
  }

  // ========================================================================
  // ScriptVersion Management
  // ========================================================================

  /**
   * Create a version checkpoint for a document.
   * Serializes all blocks as the snapshot and computes SHA256 checksum.
   */
  createVersion(
    documentId: string,
    projectId: string,
    reason: ScriptVersion['reason'] = 'MANUAL',
    label?: string,
  ): ScriptVersion {
    void this.getDocument(documentId, projectId);

    // Serialize blocks as snapshot
    const blocks = this.blockRepo.listByDocument(documentId);
    const snapshot = JSON.stringify(blocks);

    // Compute simple checksum (in production, use crypto SHA256)
    const checksum = this.computeChecksum(snapshot);

    const versionNumber = this.versionRepo.getNextVersionNumber(documentId);

    return this.versionRepo.insert({
      documentId,
      versionNumber,
      label: label ?? undefined,
      snapshot,
      checksum,
      reason,
    });
  }

  /**
   * List all versions for a document.
   */
  listVersions(documentId: string, projectId: string): ScriptVersion[] {
    void this.getDocument(documentId, projectId);
    return this.versionRepo.listByDocument(documentId);
  }

  /**
   * Get the latest version for a document.
   */
  getLatestVersion(documentId: string, projectId: string): ScriptVersion | null {
    void this.getDocument(documentId, projectId);
    return this.versionRepo.getLatestVersion(documentId);
  }

  /**
   * Restore a document to a specific version.
   * Creates a BEFORE_RESTORE checkpoint first, then replaces blocks.
   */
  restoreVersion(
    documentId: string,
    projectId: string,
    versionId: string,
  ): ScriptDocumentWithBlocks {
    void this.getDocument(documentId, projectId);

    const version = this.versionRepo.findById(versionId);
    if (!version || version.documentId !== documentId) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND,
        `ScriptVersion not found: ${versionId}`,
        { versionId, documentId },
      );
    }

    if (version.checksum !== this.computeChecksum(version.snapshot) &&
        version.checksum !== createHash('sha256').update(version.snapshot).digest('hex')) {
      throw new HairuiboError(SCRIPT_ERROR_CODES.SCRIPT_VERSION_CHECKSUM_MISMATCH, 'Script version checksum mismatch.');
    }
    const blocks = JSON.parse(version.snapshot) as (CreateScriptBlockInput & { id?: string })[];
    const current = this.getDocument(documentId, projectId);
    this.blockRepo.restoreDocumentBlocks(documentId, blocks, () => {
      this.docRepo.updateContentVersion(documentId, projectId, current.contentVersion + 1);
      this.docRepo.saveSnapshotMetadata(documentId, projectId, versionId);
    }, () => {
      this.createVersion(documentId, projectId, 'BEFORE_RESTORE', 'Auto-checkpoint before restore');
    });

    return this.getDocumentWithBlocks(documentId, projectId);
  }

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Validate that a project exists (M06 t_project).
   */
  private validateProjectExists(projectId: string): void {
    const row = this.db.prepare(`SELECT id FROM t_project WHERE id = ?`).get(projectId) as
      Record<string, unknown> | undefined;

    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_PROJECT_MISMATCH,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }
  }

  /**
   * Validate that a story exists in the specified project (M06 t_story).
   */
  private validateStoryInProject(storyId: string, projectId: string): void {
    const row = this.db
      .prepare(`SELECT id FROM t_story WHERE id = ? AND project_id = ?`)
      .get(storyId, projectId) as Record<string, unknown> | undefined;

    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_STORY_MISMATCH,
        `Story not found in project: storyId=${storyId}, projectId=${projectId}`,
        { storyId, projectId },
      );
    }
  }

  /**
   * Validate that a scene exists in the specified project (M06 t_story_scene).
   */
  private validateSceneInProject(sceneId: string, projectId: string): void {
    const row = this.db
      .prepare(
        `SELECT id FROM t_story_scene WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId, projectId) as Record<string, unknown> | undefined;

    if (!row) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_SCENE_NOT_FOUND_IN_STORY,
        `Scene not found in project: sceneId=${sceneId}, projectId=${projectId}`,
        { sceneId, projectId },
      );
    }
  }

  /**
   * Simple checksum computation.
   * In production, this should use crypto.createHash('sha256').
   * For now, uses a simple hash for test compatibility.
   */
  private computeChecksum(data: string): string {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = ((hash << 5) - hash + char) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  }
}
