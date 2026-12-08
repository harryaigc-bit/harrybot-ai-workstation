import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ScriptVersion, ScriptDocument, ScriptBlock, CreateScriptBlockInput } from './types';
import type { ScriptVersionRepository } from './script-version-repository';
import type { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptBlockRepository } from './script-block-repository';
import type { ScriptReferenceRepository } from './script-reference-repository';
import { assertDefined } from '@hairuibo/shared-types';
export interface VersionCodec {
  serializeBlocks(blocks: ScriptBlock[]): string;
  computeChecksum(data: string): string;
}
export interface RestoreResult {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
  readonly beforeRestoreVersionId: string;
}
export interface VersionInfo {
  readonly version: ScriptVersion;
  readonly blockCount: number;
}
export class ScriptVersionService {
  private readonly versionRepo: ScriptVersionRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly blockRepo: ScriptBlockRepository;
  private readonly codec: VersionCodec;
  private readonly logger: ILogger | undefined;
  constructor(
    versionRepo: ScriptVersionRepository,
    docRepo: ScriptDocumentRepository,
    blockRepo: ScriptBlockRepository,
    _refRepo: ScriptReferenceRepository,
    codec: VersionCodec,
    logger?: ILogger,
  ) {
    this.versionRepo = versionRepo;
    this.docRepo = docRepo;
    this.blockRepo = blockRepo;
    this.codec = codec;
    this.logger = logger;
  }
  createManualCheckpoint(documentId: string, projectId: string, label?: string): ScriptVersion {
    void this.validateDocument(documentId, projectId);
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
    this.docRepo.saveSnapshotMetadata(documentId, projectId, version.id);
    this.logger?.info('ScriptVersionService: manual checkpoint created', {
      documentId,
      versionId: version.id,
      versionNumber: version.versionNumber,
    });
    return version;
  }
  createBeforeAiEditCheckpoint(documentId: string, projectId: string): ScriptVersion {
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
  createBeforeRestoreCheckpoint(documentId: string, projectId: string): ScriptVersion {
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
  listVersions(documentId: string, projectId: string): ScriptVersion[] {
    void this.validateDocument(documentId, projectId);
    return this.versionRepo.listByDocument(documentId);
  }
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
  getLatestVersion(documentId: string, projectId: string): ScriptVersion | null {
    void this.validateDocument(documentId, projectId);
    return this.versionRepo.getLatestVersion(documentId);
  }
  restoreVersion(versionId: string, documentId: string, projectId: string): RestoreResult {
    const doc = this.validateDocument(documentId, projectId);
    const targetVersion = this.versionRepo.findById(versionId);
    if (!targetVersion || targetVersion.documentId !== documentId) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_NOT_FOUND,
        `ScriptVersion not found or does not belong to document: ${versionId}`,
        { versionId, documentId },
      );
    }
    const computedChecksum = this.codec.computeChecksum(targetVersion.snapshot);
    if (computedChecksum !== targetVersion.checksum) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_CHECKSUM_MISMATCH,
        `Checksum mismatch for version ${versionId}: expected ${targetVersion.checksum}, got ${computedChecksum}`,
        { versionId, expected: targetVersion.checksum, actual: computedChecksum },
      );
    }
    let blocks: (CreateScriptBlockInput & { id?: string })[];
    try {
      const parsed: unknown = JSON.parse(targetVersion.snapshot);
      if (!Array.isArray(parsed) || parsed.some((item) => !item || typeof item.type !== 'string' ||
          (item.id !== undefined && typeof item.id !== 'string'))) throw new Error('Invalid block snapshot');
      blocks = parsed;
    } catch {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_VERSION_CHECKSUM_MISMATCH,
        'Failed to deserialize script version.',
        { versionId },
      );
    }
    let beforeRestore: ScriptVersion | undefined;
    this.blockRepo.restoreDocumentBlocks(documentId, blocks, () => {
      this.docRepo.updateContentVersion(documentId, projectId, doc.contentVersion + 1);
      this.docRepo.saveSnapshotMetadata(documentId, projectId, versionId);
    }, () => { beforeRestore = this.createBeforeRestoreCheckpoint(documentId, projectId); });
    const beforeRestoreVersion = assertDefined(beforeRestore, 'Script restore checkpoint missing');
    const updatedDoc = this.docRepo.findById(documentId, projectId);
    const updatedBlocks = this.blockRepo.listByDocument(documentId);
    this.logger?.info('ScriptVersionService: version restored', {
      documentId,
      versionId,
      beforeRestoreVersionId: beforeRestoreVersion.id,
      newContentVersion: doc.contentVersion + 1,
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
  private buildSnapshot(documentId: string): { snapshot: string; checksum: string } {
    const blocks = this.blockRepo.listByDocument(documentId);
    const snapshot = this.codec.serializeBlocks(blocks);
    const checksum = this.codec.computeChecksum(snapshot);
    return { snapshot, checksum };
  }
}
