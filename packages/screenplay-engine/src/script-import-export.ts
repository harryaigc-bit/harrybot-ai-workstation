import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ScriptBlock, ScriptBlockType, CreateScriptBlockInput } from './types';
import type { ScriptBlockRepository } from './script-block-repository';
import type { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptVersionService } from './script-version-service';
export type ImportExportFormat = 'json' | 'fountain' | 'plain_text';
export type ImportWarningSeverity = 'info' | 'warning' | 'error';
export interface ImportWarning {
  readonly severity: ImportWarningSeverity;
  readonly code: string;
  readonly message: string;
  readonly line?: number;
  readonly blockIndex?: number;
}
export interface UnboundSceneInfo {
  readonly blockIndex: number;
  readonly sceneHeading: string;
  readonly sceneId: string | null;
}
export interface ImportReport {
  readonly format: ImportExportFormat;
  readonly totalBlocks: number;
  readonly blockTypeCounts: Record<ScriptBlockType, number>;
  readonly unboundScenes: readonly UnboundSceneInfo[];
  readonly warnings: readonly ImportWarning[];
  readonly hasErrors: boolean;
}
export interface ImportResult {
  readonly blocks: readonly CreateScriptBlockInput[];
  readonly report: ImportReport;
}
export interface ImportAdapter {
  readonly format: ImportExportFormat;
  parse(content: string, documentId: string): ImportResult;
}
export interface ExportAdapter {
  readonly format: ImportExportFormat;
  render(blocks: readonly ScriptBlock[]): string;
}
export class ScriptImportExportService {
  private readonly blockRepo: ScriptBlockRepository;
  private readonly docRepo: ScriptDocumentRepository;
  private readonly versionService: ScriptVersionService | undefined;
  private readonly importAdapters: Map<ImportExportFormat, ImportAdapter>;
  private readonly exportAdapters: Map<ImportExportFormat, ExportAdapter>;
  private readonly logger: ILogger | undefined;
  constructor(
    blockRepo: ScriptBlockRepository,
    docRepo: ScriptDocumentRepository,
    importAdapters: ImportAdapter[],
    exportAdapters: ExportAdapter[],
    versionService?: ScriptVersionService,
    logger?: ILogger,
  ) {
    this.blockRepo = blockRepo;
    this.docRepo = docRepo;
    this.versionService = versionService;
    this.logger = logger;
    this.importAdapters = new Map(importAdapters.map((a) => [a.format, a]));
    this.exportAdapters = new Map(exportAdapters.map((a) => [a.format, a]));
  }
  importDocument(
    documentId: string,
    projectId: string,
    content: string,
    format: ImportExportFormat,
    options?: ImportOptions,
  ): ImportReport {
    const doc = this.docRepo.findById(documentId, projectId);
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${documentId}`,
        { documentId, projectId },
      );
    }
    const adapter = this.importAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_IMPORT_FORMAT_UNSUPPORTED,
        `Unsupported import format: ${format}`,
        { format },
      );
    }
    const result = adapter.parse(content, documentId);
    if (result.report.hasErrors) {
      this.logger?.warn('ScriptImportExportService: import has errors', {
        documentId,
        format,
        errorCount: result.report.warnings.filter((w) => w.severity === 'error').length,
      });
      return result.report;
    }
    if (options?.createCheckpoint !== false && this.versionService) {
      this.versionService.createManualCheckpoint(
        documentId,
        projectId,
        `Before import (${format})`,
      );
    }
    this.blockRepo.replaceDocumentBlocks(documentId, [...result.blocks]);
    const newContentVersion = doc.contentVersion + 1;
    this.docRepo.updateContentVersion(documentId, projectId, newContentVersion);
    this.logger?.info('ScriptImportExportService: import completed', {
      documentId,
      format,
      totalBlocks: result.report.totalBlocks,
      unboundScenes: result.report.unboundScenes.length,
    });
    return result.report;
  }
  previewImport(content: string, format: ImportExportFormat): ImportResult {
    const adapter = this.importAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_IMPORT_FORMAT_UNSUPPORTED,
        `Unsupported import format: ${format}`,
        { format },
      );
    }
    return adapter.parse(content, 'preview');
  }
  exportDocument(documentId: string, projectId: string, format: ImportExportFormat): string {
    const doc = this.docRepo.findById(documentId, projectId);
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${documentId}`,
        { documentId, projectId },
      );
    }
    const adapter = this.exportAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED,
        `Unsupported export format: ${format}`,
        { format },
      );
    }
    const blocks = this.blockRepo.listByDocument(documentId);
    const output = adapter.render(blocks);
    this.logger?.info('ScriptImportExportService: export completed', {
      documentId,
      format,
      blockCount: blocks.length,
    });
    return output;
  }
  exportBlocks(blocks: readonly ScriptBlock[], format: ImportExportFormat): string {
    const adapter = this.exportAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED,
        `Unsupported export format: ${format}`,
        { format },
      );
    }
    return adapter.render(blocks);
  }
  isImportSupported(format: ImportExportFormat): boolean {
    return this.importAdapters.has(format);
  }
  isExportSupported(format: ImportExportFormat): boolean {
    return this.exportAdapters.has(format);
  }
  getSupportedImportFormats(): ImportExportFormat[] {
    return [...this.importAdapters.keys()];
  }
  getSupportedExportFormats(): ImportExportFormat[] {
    return [...this.exportAdapters.keys()];
  }
}
export interface ImportOptions {
  createCheckpoint?: boolean;
}
