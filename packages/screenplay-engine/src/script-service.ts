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
export interface ScriptDocumentWithBlocks {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
}
export interface ScriptDocumentFull {
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
  readonly references: ScriptReference[];
}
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
  getDocumentWithBlocks(documentId: string, projectId: string): ScriptDocumentWithBlocks {
    const document = this.getDocument(documentId, projectId);
    const blocks = this.blockRepo.listByDocument(documentId);
    return { document, blocks };
  }
  getDocumentFull(documentId: string, projectId: string): ScriptDocumentFull {
    const document = this.getDocument(documentId, projectId);
    const blocks = this.blockRepo.listByDocument(documentId);
    const references = this.refRepo.listByDocument(documentId);
    return { document, blocks, references };
  }
  listDocumentsByStory(projectId: string, storyId: string): ScriptDocument[] {
    return this.docRepo.findByStory(projectId, storyId);
  }
  listDocumentsByProject(projectId: string): ScriptDocument[] {
    return this.docRepo.findByProject(projectId);
  }
  createDocument(input: CreateScriptDocumentInput): ScriptDocument {
    this.validateProjectExists(input.projectId);
    this.validateStoryInProject(input.storyId, input.projectId);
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
  updateDocument(
    documentId: string,
    projectId: string,
    input: UpdateScriptDocumentInput,
  ): ScriptDocument {
    void this.getDocument(documentId, projectId);
    return this.docRepo.update(documentId, projectId, input);
  }
  deleteDocument(documentId: string, projectId: string): number {
    this.getDocument(documentId, projectId);
    const unboundCount = this.bindingService.clearBindingsForDocument(documentId);
    this.docRepo.updateStatus(documentId, projectId, 'DELETED');
    return unboundCount;
  }
  getBlock(blockId: string, projectId: string): ScriptBlock {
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
  listBlocks(documentId: string): ScriptBlock[] {
    return this.blockRepo.listByDocument(documentId);
  }
  addBlock(projectId: string, input: CreateScriptBlockInput): ScriptBlock {
    this.getDocument(input.documentId, projectId);
    if (input.sceneId) {
      this.validateSceneInProject(input.sceneId, projectId);
    }
    return this.blockRepo.insert(input);
  }
  updateBlock(blockId: string, projectId: string, input: UpdateScriptBlockInput): ScriptBlock {
    void this.getBlock(blockId, projectId);
    if (input.sceneId !== undefined && input.sceneId !== null) {
      this.validateSceneInProject(input.sceneId, projectId);
    }
    return this.blockRepo.update(blockId, input);
  }
  removeBlock(blockId: string, projectId: string): void {
    void this.getBlock(blockId, projectId);
    this.blockRepo.delete(blockId);
  }
  replaceBlocks(
    documentId: string,
    projectId: string,
    blocks: readonly CreateScriptBlockInput[],
  ): void {
    void this.getDocument(documentId, projectId);
    this.blockRepo.replaceDocumentBlocks(documentId, blocks);
  }
  listReferences(documentId: string): ScriptReference[] {
    return this.refRepo.listByDocument(documentId);
  }
  listBlockReferences(blockId: string): ScriptReference[] {
    return this.refRepo.listByBlock(blockId);
  }
  addReference(projectId: string, input: CreateScriptReferenceInput): ScriptReference {
    this.getDocument(input.documentId, projectId);
    return this.refRepo.insert(input);
  }
  updateReference(refId: string, input: UpdateScriptReferenceInput): ScriptReference {
    return this.refRepo.update(refId, input);
  }
  removeReference(refId: string): void {
    this.refRepo.delete(refId);
  }
  createVersion(
    documentId: string,
    projectId: string,
    reason: ScriptVersion['reason'] = 'MANUAL',
    label?: string,
  ): ScriptVersion {
    void this.getDocument(documentId, projectId);
    const blocks = this.blockRepo.listByDocument(documentId);
    const snapshot = JSON.stringify(blocks);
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
  listVersions(documentId: string, projectId: string): ScriptVersion[] {
    void this.getDocument(documentId, projectId);
    return this.versionRepo.listByDocument(documentId);
  }
  getLatestVersion(documentId: string, projectId: string): ScriptVersion | null {
    void this.getDocument(documentId, projectId);
    return this.versionRepo.getLatestVersion(documentId);
  }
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
  private computeChecksum(data: string): string {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = ((hash << 5) - hash + char) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  }
}
