/**
 * Script Import/Export Service (M07-18)
 *
 * Provides import and export functionality for screenplay documents
 * in multiple formats: JSON, Fountain, and Plain Text.
 *
 * Key Features:
 * - Format-agnostic adapter interface for import/export
 * - ImportReport with stats, warnings, and UNBOUND scene tracking
 * - JSON adapter: roundtrip-safe serialization
 * - Fountain adapter: industry-standard screenplay format
 * - Plain text adapter: minimal formatting
 *
 * Architecture:
 * - ImportAdapter interface: parse raw content → ImportResult
 * - ExportAdapter interface: render blocks → string
 * - ScriptImportExportService: coordinator that delegates to adapters
 * - Constructor dependency injection (no direct DB access)
 * - Does NOT depend on React/UI
 */

import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ScriptBlock, ScriptBlockType, CreateScriptBlockInput } from './types';
import type { ScriptBlockRepository } from './script-block-repository';
import type { ScriptDocumentRepository } from './script-document-repository';
import type { ScriptVersionService } from './script-version-service';

// ============================================================================
// Types
// ============================================================================

/** Supported import/export formats */
export type ImportExportFormat = 'json' | 'fountain' | 'plain_text';

/** Severity levels for import warnings */
export type ImportWarningSeverity = 'info' | 'warning' | 'error';

/** A warning generated during import */
export interface ImportWarning {
  readonly severity: ImportWarningSeverity;
  readonly code: string;
  readonly message: string;
  readonly line?: number;
  readonly blockIndex?: number;
}

/** Information about an UNBOUND scene (not linked to a story scene) */
export interface UnboundSceneInfo {
  readonly blockIndex: number;
  readonly sceneHeading: string;
  readonly sceneId: string | null;
}

/** Report generated after an import operation */
export interface ImportReport {
  readonly format: ImportExportFormat;
  readonly totalBlocks: number;
  readonly blockTypeCounts: Record<ScriptBlockType, number>;
  readonly unboundScenes: readonly UnboundSceneInfo[];
  readonly warnings: readonly ImportWarning[];
  readonly hasErrors: boolean;
}

/** Result of an import operation */
export interface ImportResult {
  readonly blocks: readonly CreateScriptBlockInput[];
  readonly report: ImportReport;
}

/** Adapter interface for importing screenplay content */
export interface ImportAdapter {
  readonly format: ImportExportFormat;
  parse(content: string, documentId: string): ImportResult;
}

/** Adapter interface for exporting screenplay content */
export interface ExportAdapter {
  readonly format: ImportExportFormat;
  render(blocks: readonly ScriptBlock[]): string;
}

// ============================================================================
// Service
// ============================================================================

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

  // ========================================================================
  // Import
  // ========================================================================

  /**
   * Import screenplay content from an external format.
   * Parses the content, validates the document, replaces blocks,
   * and optionally creates a version checkpoint.
   */
  importDocument(
    documentId: string,
    projectId: string,
    content: string,
    format: ImportExportFormat,
    options?: ImportOptions,
  ): ImportReport {
    // Validate document exists
    const doc = this.docRepo.findById(documentId, projectId);
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${documentId}`,
        { documentId, projectId },
      );
    }

    // Get adapter
    const adapter = this.importAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_IMPORT_FORMAT_UNSUPPORTED,
        `Unsupported import format: ${format}`,
        { format },
      );
    }

    // Parse content
    const result = adapter.parse(content, documentId);

    // Check for critical errors
    if (result.report.hasErrors) {
      this.logger?.warn('ScriptImportExportService: import has errors', {
        documentId,
        format,
        errorCount: result.report.warnings.filter((w) => w.severity === 'error').length,
      });
      return result.report;
    }

    // Optionally create version checkpoint before import
    if (options?.createCheckpoint !== false && this.versionService) {
      this.versionService.createManualCheckpoint(
        documentId,
        projectId,
        `Before import (${format})`,
      );
    }

    // Replace blocks atomically
    this.blockRepo.replaceDocumentBlocks(documentId, [...result.blocks]);

    // Update content version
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

  /**
   * Parse content without modifying the document.
   * Useful for preview/validation before actual import.
   */
  previewImport(content: string, format: ImportExportFormat): ImportResult {
    const adapter = this.importAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_IMPORT_FORMAT_UNSUPPORTED,
        `Unsupported import format: ${format}`,
        { format },
      );
    }

    // Use a dummy document ID for preview
    return adapter.parse(content, 'preview');
  }

  // ========================================================================
  // Export
  // ========================================================================

  /**
   * Export a screenplay document to an external format.
   */
  exportDocument(documentId: string, projectId: string, format: ImportExportFormat): string {
    // Validate document exists
    const doc = this.docRepo.findById(documentId, projectId);
    if (!doc) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_DOCUMENT_NOT_FOUND,
        `ScriptDocument not found: ${documentId}`,
        { documentId, projectId },
      );
    }

    // Get adapter
    const adapter = this.exportAdapters.get(format);
    if (!adapter) {
      throw new HairuiboError(
        SCRIPT_ERROR_CODES.SCRIPT_EXPORT_FORMAT_UNSUPPORTED,
        `Unsupported export format: ${format}`,
        { format },
      );
    }

    // Get blocks
    const blocks = this.blockRepo.listByDocument(documentId);

    const output = adapter.render(blocks);

    this.logger?.info('ScriptImportExportService: export completed', {
      documentId,
      format,
      blockCount: blocks.length,
    });

    return output;
  }

  /**
   * Export blocks directly (no document lookup needed).
   */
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

  // ========================================================================
  // Utility
  // ========================================================================

  /** Check if a format is supported for import */
  isImportSupported(format: ImportExportFormat): boolean {
    return this.importAdapters.has(format);
  }

  /** Check if a format is supported for export */
  isExportSupported(format: ImportExportFormat): boolean {
    return this.exportAdapters.has(format);
  }

  /** Get list of supported import formats */
  getSupportedImportFormats(): ImportExportFormat[] {
    return [...this.importAdapters.keys()];
  }

  /** Get list of supported export formats */
  getSupportedExportFormats(): ImportExportFormat[] {
    return [...this.exportAdapters.keys()];
  }
}

/** Options for import operations */
export interface ImportOptions {
  /** Whether to create a version checkpoint before import (default: true) */
  createCheckpoint?: boolean;
}
