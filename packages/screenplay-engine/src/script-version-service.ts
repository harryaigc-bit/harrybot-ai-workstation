/**
 * Script Version Service (M07-17)
 *
 * Manages version checkpoints and restore operations for screenplay documents.
 *
 * Key Features:
 * - createManualCheckpoint: User-initiated version checkpoint
 * - createBeforeAiEditCheckpoint: Automatic checkpoint before AI edits
 * - createBeforeRestoreCheckpoint: Automatic checkpoint before version restore
 * - listVersions: List version history for a document
 * - loadVersion: Load a specific version snapshot
 * - getLatestVersion: Get the most recent version
 * - restoreVersion: Full 7-step restore flow
 *
 * Restore Flow (7 steps):
 * 1. Validate document/project
 * 2. Create BEFORE_RESTORE checkpoint
 * 3. Deserialize target snapshot
 * 4. Transaction replace blocks
 * 5. Rebuild/validate references
 * 6. Update contentVersion
 * 7. Persist
 *
 * Architecture:
 * - Constructor dependency injection (no direct DB access)
 * - Uses ScriptVersionRepository, ScriptDocumentRepository, ScriptBlockRepository
 * - Uses ScriptReferenceRepository for reference rebuild
 * - Uses ScreenplayDocumentCodec for serialization
 * - Does NOT depend on React/UI
 */

import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ScriptVersion, ScriptDocument, ScriptBlock, CreateScriptBlockInput } from './types';
import type { ScriptVersionRepository } from './script-version-repository';
import type { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptBlockRepository } from './script-block-repository';
import type { ScriptReferenceRepository } from './script-reference-repository';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/** Codec interface for serialization — avoids direct import of editor/codec */
export interface VersionCodec {
  serializeBlocks(blocks: ScriptBlock[]): string;
  computeChecksum(data: string): string;
}

/** Result of a restore operation */
export interface RestoreResult {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
  readonly beforeRestoreVersionId: string;
}

/** Full version info with document context */
export interface VersionInfo {
  readonly version: ScriptVersion;
  readonly blockCount: number;
}

// ============================================================================
// Service
// ============================================================================

export class ScriptVersionService {
  private readonly versionRepo: ScriptVersionRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly blockRepo: ScriptBlockRepository;
  private readonly refRepo: ScriptReferenceRepository;
  private readonly codec: VersionCodec;
  private readonly logger: ILogger | undefined;

  constructor(
    versionRepo: ScriptVersionRepository,
    docRepo: ScriptDocumentRepository,
    blockRepo: ScriptBlockRepository,
    refRepo: ScriptReferenceRepository,
    codec: VersionCodec,
    logger?: ILogger,
  ) {
    this.versionRepo = versionRepo;
    this.docRepo = docRepo;
    this.blockRepo = blockRepo;
    this.refRepo = refRepo;
    this.codec = codec;
    this.logger = logger;
  }

  // ========================================================================
  // Checkpoint Creation
  // ========================================================================

  /**
   * Create a manual checkpoint for a document.
   * User-initiated version save with optional label.
   */
  createManualCheckpoint(documentId: string, projectId: string, label?: string): ScriptVersion {
    // Step 1: Validate document exists
    void this.validateDocument(documentId, projectId);

    // Build snapshot from current blocks
    const snapshot = this.buildSnapshot(documentId);
    const versionNumber = this.versionRepo.getNextVersionNumber(documentId);

    const version = this.versionRepo.insert({
      documentId,
      versionNumber,
      label: label ?? 'Manual checkpoint',
      snapshot: snapshot.snapshot,
      checksum: snapshot.checksum,
      reason: 'MANUAL',
    });

    // Update document's current_version_id
    this.docRepo.saveSnapshotMetadata(documentId, projectId, version.id);

    this.logger?.info('ScriptVersionService: manual checkpoint created', {
      documentId,
      versionId: version.id,
      versionNumber: version.versionNumber,
    });

    return version;
  }

  /**
   * Create a checkpoint before AI edit.
   * Called automatically before any AI-assisted edit.
   */
  createBeforeAiEditCheckpoint(documentId: string, projectId: string): ScriptVersion {
    // Validate document exists
    void this.validateDocument(documentId, projectId);

    const snapshot = this.buildSnapshot(documentId);
    const versionNumber = this.versionRepo.getNextVersionNumber(documentId);

    const version = this.versionRepo.insert({
      documentId,
      versionNumber,
      label: 'Auto-checkpoint before AI edit',
      snapshot: snapshot.snapshot,
      checksum: snapshot.checksum,
      reason: 'BEFORE_AI_EDIT',
    });

    this.docRepo.saveSnapshotMetadata(documentId, projectId, version.id);

    this.logger?.info('ScriptVersionService: before-AI-edit checkpoint created', {
      documentId,
      versionId: version.id,
    });

    return version;
  }

  /**
   * Create a checkpoint before restoring a version.
   * Called automatically as part of the restore flow.
   */
  createBeforeRestoreCheckpoint(documentId: string, projectId: string): ScriptVersion {
    // Validate document exists
    void this.validateDocument(documentId, projectId);

    const snapshot = this.buildSnapshot(documentId);
    const versionNumber = this.versionRepo.getNextVersionNumber(documentId);

    const version = this.versionRepo.insert({
      documentId,
      versionNumber,
      label: 'Auto-checkpoint before restore',
      snapshot: snapshot.snapshot,
      checksum: snapshot.checksum,
      reason: 'BEFORE_RESTORE',
    });

    this.logger?.info('ScriptVersionService: before-restore checkpoint created', {
      documentId,
      versionId: version.id,
    });

    return version;
  }

  // ========================================================================
  // Version Query
  // ========================================================================

  /**
   * List all versions for a document, ordered by version number descending.
   */
  listVersions(documentId: string, projectId: string): ScriptVersion[] {
    void this.validateDocument(documentId, projectId);
    return this.versionRepo.listByDocument(documentId);
  }

  /**
   * Load a specific version by ID.
   * Validates that the version belongs to the specified document.
   */
  loadVersion(versionId: string, documentId: string, projectId: string): ScriptVersion {
    void this.validateDocument(documentId, projectId);

    const version = this.versionRepo.findById(versionId);
    if (!version) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND,
        `ScriptVersion not found: ${versionId}`,
        { versionId },
      );
    }

    if (version.documentId !== documentId) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND,
        `ScriptVersion ${versionId} does not belong to document ${documentId}`,
        { versionId, documentId },
      );
    }

    return version;
  }

  /**
   * Get the latest version for a document.
   */
  getLatestVersion(documentId: string, projectId: string): ScriptVersion | null {
    void this.validateDocument(documentId, projectId);
    return this.versionRepo.getLatestVersion(documentId);
  }

  // ========================================================================
  // Restore
  // ========================================================================

  /**
   * Restore a document to a specific version.
   * Full 7-step restore flow:
   * 1. Validate document/project
   * 2. Create BEFORE_RESTORE checkpoint
   * 3. Deserialize target snapshot
   * 4. Transaction replace blocks
   * 5. Rebuild/validate references
   * 6. Update contentVersion
   * 7. Persist
   */
  restoreVersion(versionId: string, documentId: string, projectId: string): RestoreResult {
    // Step 1: Validate document exists
    const doc = this.validateDocument(documentId, projectId);

    // Validate the target version exists and belongs to this document
    const targetVersion = this.versionRepo.findById(versionId);
    if (!targetVersion || targetVersion.documentId !== documentId) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND,
        `ScriptVersion not found or does not belong to document: ${versionId}`,
        { versionId, documentId },
      );
    }

    // Verify checksum integrity
    const computedChecksum = this.codec.computeChecksum(targetVersion.snapshot);
    if (computedChecksum !== targetVersion.checksum) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_CHECKSUM_MISMATCH,
        `Checksum mismatch for version ${versionId}: expected ${targetVersion.checksum}, got ${computedChecksum}`,
        { versionId, expected: targetVersion.checksum, actual: computedChecksum },
      );
    }

    // Step 2: Create BEFORE_RESTORE checkpoint
    const beforeRestoreVersion = this.createBeforeRestoreCheckpoint(documentId, projectId);

    // Step 3: Deserialize target snapshot
    let blocks: CreateScriptBlockInput[];
    try {
      blocks = JSON.parse(targetVersion.snapshot) as CreateScriptBlockInput[];
    } catch {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_CHECKSUM_MISMATCH,
        `Failed to deserialize snapshot for version ${versionId}`,
        { versionId },
      );
    }

    // Step 4: Transaction replace blocks (atomic)
    this.blockRepo.replaceDocumentBlocks(documentId, blocks);

    // Step 5: Rebuild/validate references
    // Remove stale references for blocks that no longer exist
    this.rebuildReferences(documentId);

    // Step 6: Update contentVersion
    const newContentVersion = doc.contentVersion + 1;
    this.docRepo.updateContentVersion(documentId, projectId, newContentVersion);

    // Step 7: Persist — update current_version_id
    this.docRepo.saveSnapshotMetadata(documentId, projectId, versionId);

    // Fetch the updated document and blocks
    const updatedDoc = this.docRepo.findById(documentId, projectId);
    const updatedBlocks = this.blockRepo.listByDocument(documentId);

    this.logger?.info('ScriptVersionService: version restored', {
      documentId,
      versionId,
      beforeRestoreVersionId: beforeRestoreVersion.id,
      newContentVersion,
    });

    return {
      document: assertDefined(
        updatedDoc,
        'Expected defined value (updatedDoc) in script-version-service.ts',
      ),
      blocks: updatedBlocks,
      beforeRestoreVersionId: beforeRestoreVersion.id,
    };
  }

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Validate that a document exists and belongs to the project.
   */
  private validateDocument(documentId: string, projectId: string): ScriptDocument {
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
   * Build a snapshot of the current document state.
   * Serializes all blocks and computes checksum.
   */
  private buildSnapshot(documentId: string): { snapshot: string; checksum: string } {
    const blocks = this.blockRepo.listByDocument(documentId);
    const snapshot = this.codec.serializeBlocks(blocks);
    const checksum = this.codec.computeChecksum(snapshot);
    return { snapshot, checksum };
  }

  /**
   * Rebuild references after a restore.
   * Removes references for blocks that no longer exist.
   * Does NOT create new references — that is the responsibility of the reference engine.
   */
  private rebuildReferences(documentId: string): void {
    const blocks = this.blockRepo.listByDocument(documentId);
    const blockIds = new Set(blocks.map((b) => b.id));

    const refs = this.refRepo.listByDocument(documentId);
    for (const ref of refs) {
      if (ref.blockId && !blockIds.has(ref.blockId)) {
        this.refRepo.delete(ref.id);
      }
    }
  }
}
