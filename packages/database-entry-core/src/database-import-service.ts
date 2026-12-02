/**
 * Database Import Service (M08-A32 PART-2)
 *
 * Handles whole database package import/update and selective update
 * for the Global Database.
 *
 * A32 Core Principles:
 * - Package → staging → manifest → schema compatibility → integrity →
 *   signature → conflict plan → pre-update backup →
 *   source-change re-verification → transactional install →
 *   pre-commit verification → commit
 * - Failure → transaction rollback (verification before commit)
 * - No direct live Global DB overwrite during import
 * - No partial success masquerading as success
 * - Stable UUID as identity (not name)
 * - A07 version/checksum mechanism reused (no second Version Engine)
 * - DomainPayloadContributor registry reused for version/checksum
 *
 * Reuses M02 foundations:
 * - ArchiveService for package extraction
 * - BackupService for pre-update backup
 * - Sha256Service for integrity verification
 * - SignatureService for Ed25519 signature verification
 *
 * Reuses A08/A31 foundations:
 * - DatabaseBindingService for binding-aware updates
 * - WorkScopeBindingService for WorkScope-aware operations
 * - DomainPayloadContributorRegistry for version/checksum
 *
 * §10 Domain Materialization:
 * Domain child tables (t_expression, t_action, t_dialogue_case,
 * t_global_scene_template, t_expression_action) are populated
 * DURING the import transaction, not lazily on first read.
 * contentJson is the canonical transport payload, but import SUCCESS
 * requires domain child rows to exist. Read-time mutation = NO.
 *
 * §17 Plan→Apply Race: Before each entry write, re-verify that the
 * entry version/checksum hasn't changed since conflict plan generation.
 * If changed → E_1809 SOURCE_CHANGED_DURING_APPLY → entire apply fails.
 *
 * §20 Pre-commit Verification: Inside the transaction, BEFORE commit,
 * verify expected entries exist with correct checksums + domain children
 * resolvable + FK integrity. If verification fails, throw → transaction
 * rollback. No committed partial state is possible.
 *
 * §21 Staging: Uses os.tmpdir() for staging directories, never Desktop.
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */

import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import { existsSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BackupService, ArchiveService, Sha256Service, SignatureService } from '@hairuibo/database';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { DatabaseEntry } from '@hairuibo/shared-types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import type {
  DatabasePackageManifest,
  DatabasePackageEntry,
  SchemaCompatibilityResult,
  ConflictPlan,
  ConflictEntry,
  ConflictResolution,
  DatabaseImportOptions,
  DatabaseImportResult,
  SelectiveUpdateInput,
  SelectiveUpdateResult,
} from './types';
import { DATABASE_PACKAGE_FORMAT_VERSION } from './types';

/**
 * Database Import Service
 *
 * Handles import/update of DatabaseEntry packages into the Global Database.
 * Uses staging, integrity verification, conflict planning, and transactional install.
 *
 * IMPORTANT: Import operations use direct SQL to preserve original entry IDs
 * from the package. Repository auto-generated IDs are only used for fork-import
 * operations where a new identity is intentionally created.
 */
export class DatabaseImportService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly backupService: BackupService;
  private readonly archiveService: ArchiveService;
  private readonly sha256Service: Sha256Service;
  private readonly signatureService: SignatureService;
  private readonly logger?: ILogger;

  constructor(
    private readonly globalDb: Database.Database,
    logger?: ILogger,
  ) {
    this.entryRepo = new DatabaseEntryRepository(globalDb);
    this.versionRepo = new DatabaseEntryVersionRepository(globalDb);
    this.backupService = new BackupService(logger);
    this.archiveService = new ArchiveService(logger);
    this.sha256Service = new Sha256Service(logger);
    this.signatureService = new SignatureService(logger);
    this.logger = logger;
  }

  // ================================================================
  // 1. Import from Archive
  // ================================================================

  /**
   * Import a database package from a .zip archive.
   *
   * Full pipeline:
   * 1. Extract archive to staging (§21: uses os.tmpdir())
   * 2. Read and validate manifest
   * 3. Check schema compatibility
   * 4. Verify integrity hashes
   * 5. Verify signature (§9: M02 SignatureService Ed25519)
   * 6. Generate conflict plan
   * 7. Create pre-update backup
   * 8. Source-change re-verification (§17)
   * 9. Transactional install
   * 10. Post-install verification (§20)
   * 11. Commit
   *
   * On failure: rollback.
   */
  async importFromArchive(
    archivePath: string,
    options: DatabaseImportOptions = {},
  ): Promise<DatabaseImportResult> {
    const {
      validateSchema = true,
      verifyIntegrity = true,
      verifySignature = false,
      signaturePublicKey,
      createBackup = true,
      backupDir,
      conflictResolutions,
      logger,
    } = options;
    const log = logger ?? this.logger;

    log?.info('Starting database package import from archive', { archivePath });

    // §21: Use system temp directory for staging, never Desktop
    const stagingDir = mkdtempSync(join(tmpdir(), 'hairuibo-db-import-'));
    let manifest: DatabasePackageManifest;

    try {
      await this.archiveService.extractArchive(archivePath, stagingDir, {
        verifyHashes: verifyIntegrity,
        logger: log,
      });

      // Step 2: Read database package manifest
      manifest = this.readPackageManifest(stagingDir);
    } catch (error: unknown) {
      // Clean up staging on extraction failure
      this.cleanupStaging(stagingDir);
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_INVALID,
        `Failed to extract or read package: ${message}`,
        { archivePath, error: message },
      );
    }

    // Step 3: Import from staging directory
    try {
      const result = await this.importFromStaging(stagingDir, manifest, {
        validateSchema,
        verifyIntegrity,
        verifySignature,
        signaturePublicKey,
        createBackup,
        backupDir,
        conflictResolutions,
        logger: log,
      });

      return result;
    } finally {
      // §21: Clean up staging directory on both success and failure
      this.cleanupStaging(stagingDir);
    }
  }

  // ================================================================
  // 2. Import from Staging Directory
  // ================================================================

  /**
   * Import a database package from a staging directory.
   */
  async importFromStaging(
    stagingDir: string,
    manifest: DatabasePackageManifest,
    options: DatabaseImportOptions = {},
    selectedIds?: ReadonlySet<string>,
  ): Promise<DatabaseImportResult> {
    const {
      validateSchema = true,
      verifyIntegrity = true,
      verifySignature = false,
      signaturePublicKey,
      createBackup = true,
      backupDir,
      conflictResolutions,
      logger,
    } = options;
    const log = logger ?? this.logger;
    const startTime = Date.now();

    log?.info('Starting database package import from staging', {
      stagingDir,
      totalEntries: manifest.totalEntries,
    });

    // Step 3: Schema compatibility check
    if (validateSchema) {
      const compatibility = this.checkSchemaCompatibility(manifest);
      if (!compatibility.compatible) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_SCHEMA_INCOMPATIBLE,
          `Schema incompatible: ${compatibility.error ?? 'unknown'}`,
          {
            packageSchemaVersion: compatibility.packageSchemaVersion,
            globalSchemaVersion: compatibility.globalSchemaVersion,
            requiredMigrations: compatibility.requiredMigrations,
          },
        );
      }
    }

    // Step 4: Integrity verification
    if (verifyIntegrity) {
      this.verifyPackageIntegrity(manifest);
    }

    // Step 5: §9 Signature verification using M02 SignatureService (Ed25519)
    if (verifySignature) {
      if (!signaturePublicKey) throw new HairuiboError(DATABASE_ENTRY_ERROR_CODES.PACKAGE_SIGNATURE_VERIFICATION_FAILED, 'Signature verification requires a trusted public key.');
      await this.verifyPackageSignature(stagingDir, signaturePublicKey, log);
    }

    // Filter only after the complete manifest and its entries have been verified.
    if (selectedIds) {
      const entries = manifest.entries.filter((entry) => selectedIds.has(entry.id));
      manifest = { ...manifest, entries, totalEntries: entries.length };
    }

    // Step 6: Generate conflict plan
    const conflictPlan = this.generateConflictPlan(manifest);

    // Apply conflict resolutions
    if (conflictResolutions) {
      this.applyConflictResolutions(conflictPlan, conflictResolutions);
    }

    // Check for unresolved conflicts
    if (conflictPlan.hasUnresolvedConflicts) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_CONFLICT_UNRESOLVED,
        `Import has ${conflictPlan.conflicts.length} unresolved conflicts`,
        {
          conflictCount: conflictPlan.conflicts.length,
          unresolvedEntries: conflictPlan.conflicts
            .filter((c) => c.resolution === null)
            .map((c) => c.entryId),
        },
      );
    }

    // Step 7: Pre-update backup
    let backupPath: string | null = null;
    if (createBackup) {
      try {
        const dbPath = this.globalDb.name;
        const bDir = backupDir ?? join(dbPath, '..', '.db-backups');
        const backupResult = await this.backupService.createBackup(dbPath, bDir, {
          type: 'manual',
          description: 'Pre-database-import backup',
          db: this.globalDb,
          logger: log,
        });
        backupPath = backupResult.filePath;
        log?.info('Pre-update backup created', { backupPath });
      } catch (error: unknown) {
        // §18: backup failure → install NOT started → Global DB unchanged
        const message = error instanceof Error ? error.message : String(error);
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_BACKUP_FAILED,
          `Pre-update backup failed: ${message}. Import blocked.`,
          { error: message },
        );
      }
    }

    // Step 8: §17 Source-change re-verification before apply
    // Verify that entries haven't changed since conflict plan was generated
    this.verifySourceNotChanged(conflictPlan, log);

    // Step 9: Transactional install with verification BEFORE commit
    let added = 0;
    let updated = 0;
    let skipped = 0;
    let forked = 0;
    const processedEntries: { id: string; checksum: string; entryType: string }[] = [];

    try {
      const transaction = this.globalDb.transaction(() => {
        // Process additions (new entries) — preserve original IDs
        for (const entry of conflictPlan.additions) {
          this.installEntryDirect(entry);
          processedEntries.push({
            id: entry.id,
            checksum: entry.versionChecksum,
            entryType: entry.entryType,
          });
          added++;
        }

        // Process conflicts with resolutions
        for (const conflict of conflictPlan.conflicts) {
          if (conflict.resolution === null) continue;

          switch (conflict.resolution) {
            case 'REPLACE':
              this.replaceEntryDirect(conflict, manifest);
              processedEntries.push({
                id: conflict.entryId,
                checksum: conflict.incomingChecksum,
                entryType: conflict.entryType,
              });
              updated++;
              break;
            case 'KEEP':
              skipped++;
              break;
            case 'FORK_IMPORT_AS_NEW': {
              const newId = this.forkImportEntryDirect(conflict, manifest);
              processedEntries.push({
                id: newId,
                checksum: conflict.incomingChecksum,
                entryType: conflict.entryType,
              });
              forked++;
              break;
            }
            case 'SKIP':
              skipped++;
              break;
          }
        }

        // Process unchanged entries (skip)
        skipped += conflictPlan.unchanged.length;

        // §20: Verification BEFORE commit — inside the transaction.
        // If verification fails, the throw causes automatic transaction rollback.
        // No committed partial state is possible.
        this.verifyInstalledEntries(processedEntries, log);
      });

      transaction();

      const durationMs = Date.now() - startTime;
      log?.info('Database package import completed', {
        added,
        updated,
        skipped,
        forked,
        durationMs,
      });

      return {
        success: true,
        totalProcessed: added + updated + skipped + forked,
        added,
        updated,
        skipped,
        forked,
        durationMs,
        backupPath,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      log?.error(
        'Database package import failed, rollback required',
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
        { error: message },
      );

      // Rollback: transaction already rolled back by better-sqlite3 on throw.
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
        `Import failed and was rolled back: ${message}`,
        { error: message, backupPath },
      );
    }
  }

  // ================================================================
  // 3. Selective Update
  // ================================================================

  /**
   * Perform a selective update of specific entries.
   * §22: Atomic — if any entry fails, all remain at pre-update state.
   */
  async selectiveUpdate(input: SelectiveUpdateInput): Promise<SelectiveUpdateResult> {
    const { source, entryIds, options = {} } = input;
    if (entryIds?.length === 0) {
      return { success: true, updated: [], skipped: [], failed: [], durationMs: 0 };
    }
    const log = options.logger ?? this.logger;
    const startTime = Date.now();

    log?.info('Starting selective database update', {
      source,
      entryCount: entryIds?.length ?? 'all',
    });

    // Read package manifest from source
    let manifest: DatabasePackageManifest;
    let stagingDir: string | null = null;

    try {
      if (/\.(?:zip|hrdb)$/iu.test(source)) {
        // §21: Use system temp directory
        stagingDir = mkdtempSync(join(tmpdir(), 'hairuibo-db-selective-'));
        await this.archiveService.extractArchive(source, stagingDir, {
          verifyHashes: options.verifyIntegrity ?? true,
          logger: log,
        });
        manifest = this.readPackageManifest(stagingDir);
      } else {
        // Source is a directory
        manifest = this.readPackageManifest(source);
      }

      const requestedIds = new Set(entryIds ?? manifest.entries.map((entry) => entry.id));
      const entriesToProcess = entryIds
        ? manifest.entries.filter((entry) => requestedIds.has(entry.id))
        : manifest.entries;

      // Create filtered manifest for conflict plan
      const filteredManifest: DatabasePackageManifest = {
        ...manifest,
        entries: entriesToProcess,
        totalEntries: entriesToProcess.length,
      };

      // Generate conflict plan for filtered entries
      const conflictPlan = this.generateConflictPlan(filteredManifest);

      // Apply conflict resolutions
      if (options.conflictResolutions) {
        this.applyConflictResolutions(conflictPlan, options.conflictResolutions);
      }

      // Check for unresolved conflicts
      if (conflictPlan.hasUnresolvedConflicts) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_CONFLICT_UNRESOLVED,
          `Selective update has unresolved conflicts`,
          { conflictCount: conflictPlan.conflicts.length },
        );
      }

      // §22: No partial success — if we can't process all requested entries, fail
      const processableIds = new Set([
        ...conflictPlan.additions.map((e) => e.id),
        ...conflictPlan.conflicts.map((c) => c.entryId),
        ...conflictPlan.unchanged,
      ]);
      const unprocessableIds = [...requestedIds].filter((id) => !processableIds.has(id));
      if (unprocessableIds.length > 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_PARTIAL_UPDATE_NOT_ALLOWED,
          `Cannot process all requested entries. Partial success not allowed.`,
          { unprocessableIds },
        );
      }

      // Perform the import with filtered manifest
      const effectiveStagingDir = stagingDir ?? source;
      const result = await this.importFromStaging(effectiveStagingDir, manifest, options, requestedIds);

      const durationMs = Date.now() - startTime;
      const updated: string[] = [];
      const skipped: string[] = [];
      const failed: string[] = [];

      // Track which entries were updated vs skipped
      for (const entry of conflictPlan.additions) {
        updated.push(entry.id);
      }
      for (const conflict of conflictPlan.conflicts) {
        if (conflict.resolution === 'REPLACE' || conflict.resolution === 'FORK_IMPORT_AS_NEW') {
          updated.push(conflict.entryId);
        } else {
          skipped.push(conflict.entryId);
        }
      }
      for (const id of conflictPlan.unchanged) {
        skipped.push(id);
      }

      return {
        success: result.success,
        updated,
        skipped,
        failed,
        durationMs,
      };
    } finally {
      this.cleanupStaging(stagingDir);
    }
  }

  // ================================================================
  // 4. Schema Compatibility
  // ================================================================

  checkSchemaCompatibility(manifest: DatabasePackageManifest): SchemaCompatibilityResult {
    const globalSchemaVersion = this.getGlobalSchemaVersion();

    if (manifest.schemaVersion === globalSchemaVersion) {
      return {
        compatible: true,
        packageSchemaVersion: manifest.schemaVersion,
        globalSchemaVersion,
        requiredMigrations: [],
      };
    }

    const requiredMigrations = this.getRequiredMigrations(
      manifest.schemaVersion,
      globalSchemaVersion,
    );

    if (requiredMigrations.length > 0) {
      return {
        compatible: false,
        packageSchemaVersion: manifest.schemaVersion,
        globalSchemaVersion,
        requiredMigrations,
        error: `Package schema version ${manifest.schemaVersion} requires migrations: ${requiredMigrations.join(', ')}`,
      };
    }

    return {
      compatible: false,
      packageSchemaVersion: manifest.schemaVersion,
      globalSchemaVersion,
      requiredMigrations: [],
      error: `Package schema version ${manifest.schemaVersion} is newer than Global DB schema ${globalSchemaVersion}. Cannot downgrade.`,
    };
  }

  // ================================================================
  // 5. Conflict Plan
  // ================================================================

  generateConflictPlan(manifest: DatabasePackageManifest): ConflictPlan {
    const conflicts: ConflictEntry[] = [];
    const additions: DatabasePackageEntry[] = [];
    const unchanged: string[] = [];

    for (const packageEntry of manifest.entries) {
      const existingEntry = this.entryRepo.findById(packageEntry.id);

      if (!existingEntry) {
        additions.push(packageEntry);
        continue;
      }

      const existingVersion = this.versionRepo.findLatestByEntryId(packageEntry.id);
      const existingChecksum = existingVersion?.checksum ?? '';

      if (existingEntry.entryType !== packageEntry.entryType) {
        conflicts.push({
          entryId: packageEntry.id,
          entryType: packageEntry.entryType,
          entryName: packageEntry.name,
          conflictType: 'DOMAIN_TYPE_MISMATCH',
          localVersion: existingVersion?.id ?? null,
          incomingVersion: packageEntry.versionId,
          localChecksum: existingChecksum,
          incomingChecksum: packageEntry.versionChecksum,
          defaultResolution: 'SKIP',
          resolution: null,
        });
        continue;
      }

      if (packageEntry.versionChecksum === existingChecksum) {
        unchanged.push(packageEntry.id);
        continue;
      }

      const localVersion = this.versionRepo.findLatestByEntryId(packageEntry.id);
      if (localVersion && packageEntry.versionId === localVersion.id) {
        conflicts.push({
          entryId: packageEntry.id,
          entryType: packageEntry.entryType,
          entryName: packageEntry.name,
          conflictType: 'DIVERGENT_PAYLOAD',
          localVersion: localVersion.id,
          incomingVersion: packageEntry.versionId,
          localChecksum: existingChecksum,
          incomingChecksum: packageEntry.versionChecksum,
          defaultResolution: 'FORK_IMPORT_AS_NEW',
          resolution: null,
        });
      } else {
        conflicts.push({
          entryId: packageEntry.id,
          entryType: packageEntry.entryType,
          entryName: packageEntry.name,
          conflictType: 'NEWER_INCOMING',
          localVersion: localVersion?.id ?? null,
          incomingVersion: packageEntry.versionId,
          localChecksum: existingChecksum,
          incomingChecksum: packageEntry.versionChecksum,
          defaultResolution: 'REPLACE',
          resolution: null,
        });
      }
    }

    return {
      totalEntries: manifest.totalEntries,
      conflicts,
      additions,
      unchanged,
      hasUnresolvedConflicts: conflicts.some((c) => c.resolution === null),
    };
  }

  // ================================================================
  // 6. Integrity Verification
  // ================================================================

  verifyPackageIntegrity(manifest: DatabasePackageManifest): void {
    for (const entry of manifest.entries) {
      const computedHash = this.sha256Service.hashString(entry.entryData);
      if (computedHash.hex !== entry.entryHash) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_INTEGRITY_FAILED,
          `Integrity check failed for entry ${entry.id} (${entry.name}): hash mismatch`,
          {
            entryId: entry.id,
            entryName: entry.name,
            expectedHash: entry.entryHash,
            actualHash: computedHash.hex,
          },
        );
      }
    }

    const manifestData = JSON.stringify({
      formatVersion: manifest.formatVersion,
      schemaVersion: manifest.schemaVersion,
      appVersion: manifest.appVersion,
      createdAt: manifest.createdAt,
      description: manifest.description,
      entries: manifest.entries,
      totalEntries: manifest.totalEntries,
    });
    const manifestHash = this.sha256Service.hashString(manifestData);
    if (manifestHash.hex !== manifest.manifestHash) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_INTEGRITY_FAILED,
        'Manifest integrity check failed: manifest hash mismatch',
        {
          expectedHash: manifest.manifestHash,
          actualHash: manifestHash.hex,
        },
      );
    }
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  /**
   * §9: Verify package signature using M02 SignatureService (Ed25519).
   * Real production path for E_1805 PACKAGE_SIGNATURE_VERIFICATION_FAILED.
   */
  private async verifyPackageSignature(
    stagingDir: string,
    publicKey: string,
    log?: ILogger,
  ): Promise<void> {
    // Look for signature file in staging directory
    const signaturePath = join(stagingDir, 'database-manifest.json.sig');
    if (!existsSync(signaturePath)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_SIGNATURE_VERIFICATION_FAILED,
        'Package signature file not found',
        { signaturePath },
      );
    }

    try {
      const signature = readFileSync(signaturePath, 'utf-8').trim();
      const manifestPath = join(stagingDir, 'database-manifest.json');
      const manifestData = readFileSync(manifestPath);

      const result = this.signatureService.verify(manifestData, {
        publicKey,
        signature,
        logger: log,
      });

      if (!result.valid) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_SIGNATURE_VERIFICATION_FAILED,
          'Package signature verification failed: signature is invalid',
          { publicKey, signaturePath },
        );
      }

      log?.info('Package signature verified successfully', { signaturePath });
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_SIGNATURE_VERIFICATION_FAILED,
        `Package signature verification failed: ${message}`,
        { error: message },
      );
    }
  }

  /**
   * §17: Re-verify that source entries haven't changed since conflict plan generation.
   * Prevents stale ConflictPlan from overwriting newer data.
   * Real production path for E_1809 PACKAGE_SOURCE_CHANGED_DURING_APPLY.
   */
  private verifySourceNotChanged(conflictPlan: ConflictPlan, log?: ILogger): void {
    // Check entries that already exist (conflicts) — their version/checksum must match
    for (const conflict of conflictPlan.conflicts) {
      const currentVersion = this.versionRepo.findLatestByEntryId(conflict.entryId);
      const currentChecksum = currentVersion?.checksum ?? '';

      if (currentChecksum !== conflict.localChecksum) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_SOURCE_CHANGED_DURING_APPLY,
          `Entry ${conflict.entryId} (${conflict.entryName}) was modified after conflict plan was generated. ` +
            `Local checksum changed from ${conflict.localChecksum} to ${currentChecksum}.`,
          {
            entryId: conflict.entryId,
            entryName: conflict.entryName,
            expectedChecksum: conflict.localChecksum,
            actualChecksum: currentChecksum,
          },
        );
      }
    }

    // Check additions — entry must still not exist (wasn't created by another process)
    for (const addition of conflictPlan.additions) {
      const existingEntry = this.entryRepo.findById(addition.id);
      if (existingEntry) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_SOURCE_CHANGED_DURING_APPLY,
          `Entry ${addition.id} (${addition.name}) was created by another process after conflict plan was generated.`,
          {
            entryId: addition.id,
            entryName: addition.name,
          },
        );
      }
    }

    log?.debug('Source change re-verification passed');
  }

  /**
   * §20: Pre-commit verification (inside transaction).
   * Verifies that all expected entries exist with correct checksums,
   * domain children are resolvable, and FK integrity holds.
   * If verification fails, the throw causes automatic transaction rollback.
   * No committed partial state is possible.
   */
  private verifyInstalledEntries(
    processedEntries: readonly { id: string; checksum: string; entryType: string }[],
    log?: ILogger,
  ): void {
    for (const { id, checksum, entryType } of processedEntries) {
      // 1. Root entry exists
      const entry = this.entryRepo.findById(id);
      if (!entry) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
          `Pre-commit verification failed: entry ${id} not found after install`,
          { entryId: id },
        );
      }

      // 2. Entry type correct
      if (entry.entryType !== entryType) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
          `Pre-commit verification failed: entry ${id} entryType mismatch. ` +
            `Expected ${entryType}, got ${entry.entryType}`,
          { entryId: id, expectedType: entryType, actualType: entry.entryType },
        );
      }

      // 3. Version/checksum correct
      const version = this.versionRepo.findLatestByEntryId(id);
      if (!version || version.checksum !== checksum) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
          `Pre-commit verification failed: entry ${id} checksum mismatch. ` +
            `Expected ${checksum}, got ${version?.checksum ?? 'null'}`,
          { entryId: id, expectedChecksum: checksum, actualChecksum: version?.checksum ?? 'null' },
        );
      }

      // 4. Domain child resolvable — verify domain child row exists by entryId
      this.verifyDomainChildResolvable(id, entryType);
    }

    // 5. Foreign key check
    try {
      const fkErrors = this.globalDb.pragma('foreign_key_check') as unknown[];
      if (fkErrors.length > 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
          `Pre-commit verification failed: ${fkErrors.length} foreign key violations detected`,
          { fkErrors: JSON.stringify(fkErrors) },
        );
      }
    } catch (error: unknown) {
      if (error instanceof HairuiboError) throw error;
      // PRAGMA foreign_key_check may not be available — non-fatal
      log?.debug('Foreign key check not available or failed', { error: String(error) });
    }

    log?.debug('Pre-commit verification passed', {
      verifiedEntries: processedEntries.length,
    });
  }

  /**
   * Verify that the domain child row is resolvable for the given entry.
   * Each entryType must have a corresponding domain child row.
   * Read-time mutation = NO: the row must already exist from the install.
   */
  private verifyDomainChildResolvable(entryId: string, entryType: string): void {
    const domainTable = this.getDomainTableName(entryType);
    if (!domainTable) return; // Unknown entry type — skip domain verification

    const row = this.globalDb
      .prepare(`SELECT id FROM ${domainTable} WHERE entry_id = ? LIMIT 1`)
      .get(entryId) as { id: string } | undefined;

    if (!row) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_UPDATE_ROLLBACK,
        `Pre-commit verification failed: domain child for entry ${entryId} (type=${entryType}) ` +
          `not resolvable in ${domainTable}. Import must materialize domain children.`,
        { entryId, entryType, domainTable },
      );
    }
  }

  /**
   * Map entryType to domain child table name for verification.
   */
  private getDomainTableName(entryType: string): string | null {
    switch (entryType) {
      case 'EXPRESSION':
        return 't_expression';
      case 'ACTION':
        return 't_action';
      case 'DIALOGUE':
        return 't_dialogue_case';
      case 'SCENE_TEMPLATE':
        return 't_global_scene_template';
      case 'EXPRESSION_ACTION':
        return 't_expression_action';
      default:
        return null;
    }
  }

  /**
   * §21: Clean up staging directory safely.
   */
  private cleanupStaging(stagingDir: string | null): void {
    if (!stagingDir || !existsSync(stagingDir)) return;
    try {
      rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // Non-fatal: staging cleanup failed
    }
  }

  /**
   * Read the database package manifest from a staging directory.
   */
  readPackageManifest(stagingDir: string): DatabasePackageManifest {
    const manifestPath = join(stagingDir, 'database-manifest.json');

    if (!existsSync(manifestPath)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_MANIFEST_MISSING,
        `Database package manifest not found: ${manifestPath}`,
        { stagingDir },
      );
    }

    try {
      const raw = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(raw) as DatabasePackageManifest;

      if (
        !manifest.formatVersion ||
        !manifest.schemaVersion ||
        !manifest.entries ||
        !Array.isArray(manifest.entries)
      ) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_MANIFEST_INVALID,
          'Database package manifest is invalid: missing required fields',
          { stagingDir },
        );
      }

      if (manifest.formatVersion !== DATABASE_PACKAGE_FORMAT_VERSION) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.PACKAGE_MANIFEST_INVALID,
          `Unsupported package format version: ${manifest.formatVersion}`,
          { formatVersion: manifest.formatVersion, supported: DATABASE_PACKAGE_FORMAT_VERSION },
        );
      }

      return manifest;
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PACKAGE_MANIFEST_INVALID,
        `Failed to parse database package manifest: ${message}`,
        { stagingDir, error: message },
      );
    }
  }

  /**
   * Install a new entry from the package using direct SQL.
   * Preserves the original entry ID from the package for cross-reference integrity.
   * §10: Installs root entry + version + tags + assetRefs + domain payload.
   */
  private installEntryDirect(entry: DatabasePackageEntry): void {
    const entryData = JSON.parse(entry.entryData) as DatabaseEntry;
    const now = new Date().toISOString();

    this.globalDb
      .prepare(
        `INSERT INTO t_database_entry (
          id, entry_type, category, name, description, content_json,
          source_identity, source_type, source_version, source_fingerprint,
          is_built_in, sort_order, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.entryType,
        entry.category,
        entry.name,
        entryData.description ?? null,
        entryData.contentJson ?? null,
        entryData.sourceIdentity ?? 'USER_CREATED',
        entryData.sourceType ?? null,
        entryData.sourceVersion ?? null,
        entryData.sourceFingerprint ?? null,
        entryData.isBuiltIn ?? 0,
        entryData.sortOrder ?? 0,
        entryData.metadata ?? null,
        now,
        now,
      );

    // A07 version record
    this.installVersionDirect(
      entry.id,
      entry.versionChecksum,
      'import',
      'Imported from database package',
    );

    // Tags
    this.installTagsDirect(entry.id, entry.tags);

    // Asset refs
    this.installAssetRefsDirect(entry.id, entry.assetRefs);

    // §10: Materialize domain child during import transaction
    this.materializeDomainChild(entry);
  }

  /**
   * Replace an existing entry with the package entry using direct SQL.
   */
  private replaceEntryDirect(conflict: ConflictEntry, manifest: DatabasePackageManifest): void {
    const packageEntry = manifest.entries.find((e) => e.id === conflict.entryId);
    if (!packageEntry) return;

    const entryData = JSON.parse(packageEntry.entryData) as DatabaseEntry;
    const now = new Date().toISOString();

    this.globalDb
      .prepare(
        `UPDATE t_database_entry SET
          category = ?, name = ?, description = ?, content_json = ?,
          source_identity = ?, source_type = ?, source_version = ?, source_fingerprint = ?,
          metadata = ?, updated_at = ?
        WHERE id = ?`,
      )
      .run(
        packageEntry.category,
        packageEntry.name,
        entryData.description ?? null,
        entryData.contentJson ?? null,
        entryData.sourceIdentity ?? 'USER_CREATED',
        entryData.sourceType ?? null,
        entryData.sourceVersion ?? null,
        entryData.sourceFingerprint ?? null,
        entryData.metadata ?? null,
        now,
        packageEntry.id,
      );

    // A07 version record
    this.installVersionDirect(
      packageEntry.id,
      packageEntry.versionChecksum,
      'update',
      'Updated from database package',
    );

    // Replace tags
    this.globalDb
      .prepare(`DELETE FROM t_database_entry_tag WHERE entry_id = ?`)
      .run(packageEntry.id);
    this.installTagsDirect(packageEntry.id, packageEntry.tags);

    // Replace asset refs
    this.globalDb
      .prepare(`DELETE FROM t_database_entry_asset_ref WHERE entry_id = ?`)
      .run(packageEntry.id);
    this.installAssetRefsDirect(packageEntry.id, packageEntry.assetRefs);

    // §10: Materialize domain child (delete old + insert new)
    this.deleteDomainChild(packageEntry.id, packageEntry.entryType);
    this.materializeDomainChild(packageEntry);
  }

  /**
   * Fork-import an entry as a new entry with a new auto-generated ID.
   * §16: New UUID, no overwrite existing, domain child entryId remap to new UUID.
   * Returns the new entry ID for tracking.
   */
  private forkImportEntryDirect(
    conflict: ConflictEntry,
    manifest: DatabasePackageManifest,
  ): string {
    const packageEntry = manifest.entries.find((e) => e.id === conflict.entryId);
    if (!packageEntry) return '';

    const entryData = JSON.parse(packageEntry.entryData) as DatabaseEntry;
    const newId = crypto.randomUUID();
    const now = new Date().toISOString();

    this.globalDb
      .prepare(
        `INSERT INTO t_database_entry (
          id, entry_type, category, name, description, content_json,
          source_identity, source_type, source_version, source_fingerprint,
          is_built_in, sort_order, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId,
        packageEntry.entryType,
        packageEntry.category,
        `${packageEntry.name} (imported)`,
        entryData.description ?? null,
        entryData.contentJson ?? null,
        'USER_CREATED',
        null,
        null,
        null,
        0,
        entryData.sortOrder ?? 0,
        entryData.metadata ?? null,
        now,
        now,
      );

    // A07 version record
    this.installVersionDirect(
      newId,
      packageEntry.versionChecksum,
      'fork-import',
      'Fork-imported from database package',
    );

    // Tags (with new entryId)
    this.installTagsDirect(newId, packageEntry.tags);

    // Asset refs (with new entryId — §16: refs remapped to new entry)
    this.installAssetRefsDirect(newId, packageEntry.assetRefs);

    // §10: Materialize domain child with remapped entryId
    this.materializeDomainChild(packageEntry, newId);

    return newId;
  }

  /**
   * §10: Materialize domain child during import transaction.
   *
   * Domain child tables (t_expression, t_action, t_dialogue_case,
   * t_global_scene_template, t_expression_action) MUST be populated
   * during the import transaction, NOT lazily on first read.
   *
   * contentJson is the canonical serialized payload for transport,
   * but import SUCCESS requires domain child rows to exist in the DB.
   * Read-time mutation = NO.
   *
   * @param packageEntry The package entry containing domainPayload
   * @param targetEntryId The entryId to use (differs from packageEntry.id for FORK_IMPORT_AS_NEW)
   */
  private materializeDomainChild(packageEntry: DatabasePackageEntry, targetEntryId?: string): void {
    const entryId = targetEntryId ?? packageEntry.id;

    if (!packageEntry.domainPayload) {
      // No domain payload — some entry types (e.g., simple entries) may not have domain children.
      // This is acceptable; the verification step will check if the entry type requires one.
      return;
    }

    let domainData: Record<string, unknown>;
    try {
      domainData = JSON.parse(packageEntry.domainPayload) as Record<string, unknown>;
    } catch {
      this.logger?.warn('Failed to parse domainPayload for entry', {
        entryId,
        entryType: packageEntry.entryType,
      });
      return;
    }

    // Extract the payload — domainPayload may be wrapped in { key, payload } from DomainPayloadContributor
    const payload = (domainData['payload'] as Record<string, unknown>) ?? domainData;

    if (targetEntryId !== undefined) {
      payload['id'] = crypto.randomUUID();
      const dialogue = payload['dialogueCase'];
      if (dialogue && typeof dialogue === 'object') {
        (dialogue as Record<string, unknown>)['id'] = crypto.randomUUID();
      }
    }

    switch (packageEntry.entryType) {
      case 'EXPRESSION':
        this.materializeExpression(entryId, packageEntry, payload);
        break;
      case 'ACTION':
        this.materializeAction(entryId, packageEntry, payload);
        break;
      case 'DIALOGUE':
        this.materializeDialogueCase(entryId, packageEntry, payload);
        break;
      case 'SCENE_TEMPLATE':
        this.materializeSceneTemplate(entryId, packageEntry, payload);
        break;
      case 'EXPRESSION_ACTION':
        if (targetEntryId && this.globalDb.prepare(
          'SELECT 1 FROM t_expression_action WHERE expression_id=? AND action_id=?',
        ).get(payload['expressionId'], payload['actionId'])) {
          throw new HairuiboError(DATABASE_ENTRY_ERROR_CODES.PACKAGE_CONFLICT_UNRESOLVED,
            '该表情与动作的关联已存在。请选择保留或替换，不能重复创建同一关联。');
        }
        this.materializeExpressionAction(entryId, payload);
        break;
      default:
        this.logger?.debug('No domain materialization for entryType', {
          entryType: packageEntry.entryType,
          entryId,
        });
    }
  }

  /**
   * Materialize t_expression row from domain payload.
   */
  private materializeExpression(
    entryId: string,
    packageEntry: DatabasePackageEntry,
    payload: Record<string, unknown>,
  ): void {
    const now = new Date().toISOString();
    const id = (payload['id'] as string) ?? crypto.randomUUID();
    const entryData = JSON.parse(packageEntry.entryData) as DatabaseEntry;

    this.globalDb
      .prepare(
        `INSERT OR REPLACE INTO t_expression (
          id, name, description, category, facs_composition_json, content_json,
          is_built_in, sort_order, metadata, created_at, updated_at,
          entry_id, mode, extension_set_id, facial_region,
          gaze_direction, gaze_intensity, gaze_notes,
          blink_mode, blink_rate, blink_notes,
          lips_state, lips_intensity, lips_notes,
          jaw_state, jaw_intensity, jaw_notes,
          emotion_context, narrative_context,
          performance_description, prompt_description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        packageEntry.name,
        (payload['description'] as string | null) ?? null,
        packageEntry.category,
        (payload['facsCompositionJson'] as string | null) ?? null,
        (payload['contentJson'] as string | null) ?? null,
        entryData.isBuiltIn ?? 0,
        entryData.sortOrder ?? 0,
        (payload['metadata'] as string | null) ?? null,
        now,
        now,
        entryId,
        (payload['mode'] as string) ?? 'STATIC',
        (payload['extensionSetId'] as string | null) ?? null,
        (payload['facialRegion'] as string | null) ?? null,
        (payload['gazeDirection'] as string | null) ?? null,
        (payload['gazeIntensity'] as number | null) ?? null,
        (payload['gazeNotes'] as string | null) ?? null,
        (payload['blinkMode'] as string | null) ?? null,
        (payload['blinkRate'] as number | null) ?? null,
        (payload['blinkNotes'] as string | null) ?? null,
        (payload['lipsState'] as string | null) ?? null,
        (payload['lipsIntensity'] as number | null) ?? null,
        (payload['lipsNotes'] as string | null) ?? null,
        (payload['jawState'] as string | null) ?? null,
        (payload['jawIntensity'] as number | null) ?? null,
        (payload['jawNotes'] as string | null) ?? null,
        (payload['emotionContext'] as string | null) ?? null,
        (payload['narrativeContext'] as string | null) ?? null,
        (payload['performanceDescription'] as string | null) ?? null,
        (payload['promptDescription'] as string | null) ?? null,
      );
  }

  /**
   * Materialize t_action row from domain payload.
   */
  private materializeAction(
    entryId: string,
    packageEntry: DatabasePackageEntry,
    payload: Record<string, unknown>,
  ): void {
    const now = new Date().toISOString();
    const id = (payload['id'] as string) ?? crypto.randomUUID();
    const entryData = JSON.parse(packageEntry.entryData) as DatabaseEntry;

    this.globalDb
      .prepare(
        `INSERT OR REPLACE INTO t_action (
          id, name, description, category, body_region, content_json,
          is_built_in, sort_order, metadata, created_at, updated_at,
          entry_id, mode, emotion_context, prompt_description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        packageEntry.name,
        entryData.description ?? null,
        packageEntry.category,
        (payload['bodyRegion'] as string | null) ?? null,
        (payload['contentJson'] as string | null) ?? null,
        entryData.isBuiltIn ?? 0,
        entryData.sortOrder ?? 0,
        entryData.metadata ?? null,
        now,
        now,
        entryId,
        (payload['mode'] as string) ?? 'SINGLE',
        (payload['emotionContext'] as string | null) ?? null,
        (payload['promptDescription'] as string | null) ?? null,
      );

    // Materialize body parts if present in payload
    const bodyParts = payload['bodyParts'] as string[] | undefined;
    if (bodyParts && Array.isArray(bodyParts)) {
      for (const bodyPart of bodyParts) {
        this.globalDb
          .prepare(
            `INSERT OR IGNORE INTO t_action_body_part (id, action_id, body_part) VALUES (?, ?, ?)`,
          )
          .run(crypto.randomUUID(), id, bodyPart);
      }
    }
  }

  /**
   * Materialize t_dialogue_case row from domain payload.
   */
  private materializeDialogueCase(
    entryId: string,
    packageEntry: DatabasePackageEntry,
    payload: Record<string, unknown>,
  ): void {
    const now = new Date().toISOString();
    // DialogueCase payload may be nested under 'dialogueCase' key
    const dc = (payload['dialogueCase'] as Record<string, unknown>) ?? payload;
    const id = (dc['id'] as string) ?? crypto.randomUUID();

    this.globalDb
      .prepare(
        `INSERT OR REPLACE INTO t_dialogue_case (
          id, name, entry_id, source_type, scene_context, dramatic_goal, conflict,
          overall_rhythm, emotional_arc, dialogue_strategy,
          performance_analysis, prompt_analysis, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        packageEntry.name,
        entryId,
        (dc['sourceType'] as string | null) ?? null,
        (dc['sceneContext'] as string | null) ?? null,
        (dc['dramaticGoal'] as string | null) ?? null,
        (dc['conflict'] as string | null) ?? null,
        (dc['overallRhythm'] as string | null) ?? null,
        (dc['emotionalArc'] as string | null) ?? null,
        (dc['dialogueStrategy'] as string | null) ?? null,
        (dc['performanceAnalysis'] as string | null) ?? null,
        (dc['promptAnalysis'] as string | null) ?? null,
        (dc['metadata'] as string | null) ?? null,
        now,
        now,
      );
  }

  /**
   * Materialize t_global_scene_template row from domain payload.
   */
  private materializeSceneTemplate(
    entryId: string,
    packageEntry: DatabasePackageEntry,
    payload: Record<string, unknown>,
  ): void {
    const now = new Date().toISOString();
    const id = (payload['id'] as string) ?? crypto.randomUUID();
    const entryData = JSON.parse(packageEntry.entryData) as DatabaseEntry;

    this.globalDb
      .prepare(
        `INSERT OR REPLACE INTO t_global_scene_template (
          id, name, description, entry_id, architecture,
          spatial_structure_json, base_environment_json, visual_traits_json,
          location_hint, time_of_day, scene_structure_json,
          is_built_in, sort_order, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        packageEntry.name,
        entryData.description ?? null,
        entryId,
        (payload['architecture'] as string | null) ?? null,
        (payload['spatialStructureJson'] as string | null) ?? null,
        (payload['baseEnvironmentJson'] as string | null) ?? null,
        (payload['visualTraitsJson'] as string | null) ?? null,
        (payload['locationHint'] as string | null) ?? null,
        (payload['timeOfDay'] as string | null) ?? null,
        (payload['sceneStructureJson'] as string | null) ?? null,
        entryData.isBuiltIn ?? 0,
        entryData.sortOrder ?? 0,
        entryData.metadata ?? null,
        now,
        now,
      );
  }

  /**
   * Materialize t_expression_action row from domain payload.
   */
  private materializeExpressionAction(entryId: string, payload: Record<string, unknown>): void {
    const now = new Date().toISOString();
    const id = (payload['id'] as string) ?? crypto.randomUUID();

    this.globalDb
      .prepare(
        `INSERT INTO t_expression_action (
          id, entry_id, expression_id, action_id, relation_type,
          intensity, phase_alignment, phase_offset_ms,
          emotion_context, performance_notes, prompt_description,
          sort_order, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entryId,
        payload['expressionId'] as string,
        payload['actionId'] as string,
        (payload['relationType'] as string) ?? 'COEXIST',
        (payload['intensity'] as number) ?? 1.0,
        (payload['phaseAlignment'] as string) ?? 'NONE',
        (payload['phaseOffsetMs'] as number | null) ?? null,
        (payload['emotionContext'] as string | null) ?? null,
        (payload['performanceNotes'] as string | null) ?? null,
        (payload['promptDescription'] as string | null) ?? null,
        (payload['sortOrder'] as number) ?? 0,
        (payload['metadata'] as string | null) ?? null,
        now,
        now,
      );
  }

  /**
   * Delete domain child rows for a given entryId (used before REPLACE).
   */
  private deleteDomainChild(entryId: string, entryType: string): void {
    const tableName = this.getDomainTableName(entryType);
    if (!tableName) return;

    this.globalDb.prepare(`DELETE FROM ${tableName} WHERE entry_id = ?`).run(entryId);
  }

  /**
   * Install a version record using direct SQL (A07 version truth).
   */
  private installVersionDirect(
    entryId: string,
    checksum: string,
    source: string,
    metadata: string,
  ): void {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const row = this.globalDb
      .prepare(
        `SELECT MAX(version_number) as max_ver FROM t_database_entry_version WHERE entry_id = ?`,
      )
      .get(entryId) as { max_ver: number | null } | undefined;
    const nextVersion = (row?.max_ver ?? 0) + 1;

    this.globalDb
      .prepare(
        `INSERT INTO t_database_entry_version (
          id, entry_id, version_number, checksum, source_version, created_at, created_by, source, metadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, entryId, nextVersion, checksum, null, now, null, source, metadata);
  }

  /**
   * Install tags using direct SQL.
   */
  private installTagsDirect(entryId: string, tags: readonly string[]): void {
    const insertTag = this.globalDb.prepare(
      `INSERT INTO t_database_entry_tag (id, entry_id, tag, namespace, created_at) VALUES (?, ?, ?, 'default', ?)`,
    );

    for (const tag of tags) {
      insertTag.run(crypto.randomUUID(), entryId, tag, new Date().toISOString());
    }
  }

  /**
   * Install asset refs using direct SQL.
   */
  private installAssetRefsDirect(
    entryId: string,
    assetRefs: readonly { assetEntryId: string; relationshipType: string; label?: string }[],
  ): void {
    const insertRef = this.globalDb.prepare(
      `INSERT INTO t_database_entry_asset_ref (id, entry_id, asset_entry_id, relationship_type, label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const ref of assetRefs) {
      insertRef.run(
        crypto.randomUUID(),
        entryId,
        ref.assetEntryId,
        ref.relationshipType,
        ref.label ?? null,
        new Date().toISOString(),
        new Date().toISOString(),
      );
    }
  }

  /**
   * Apply conflict resolutions to a conflict plan.
   */
  private applyConflictResolutions(
    conflictPlan: ConflictPlan,
    resolutions: ReadonlyMap<string, ConflictResolution>,
  ): void {
    for (const conflict of conflictPlan.conflicts) {
      const resolution = resolutions.get(conflict.entryId);
      if (resolution !== undefined) {
        (conflict as { resolution: ConflictResolution | null }).resolution = resolution;
      }
    }

    (conflictPlan as { hasUnresolvedConflicts: boolean }).hasUnresolvedConflicts =
      conflictPlan.conflicts.some((c) => c.resolution === null);
  }

  /**
   * Get the current Global DB schema version.
   */
  private getGlobalSchemaVersion(): string {
    try {
      const row = this.globalDb
        .prepare("SELECT MAX(version) as version FROM _migrations WHERE scope = 'GLOBAL'")
        .get() as { version: number } | undefined;
      return row?.version?.toString() ?? '0';
    } catch {
      return '0';
    }
  }

  /**
   * Get required migrations between package schema and Global DB schema.
   */
  private getRequiredMigrations(packageVersion: string, globalVersion: string): string[] {
    const pkg = parseInt(packageVersion, 10);
    const global = parseInt(globalVersion, 10);

    if (isNaN(pkg) || isNaN(global)) {
      return ['unknown-migration-required'];
    }

    if (pkg < global) {
      return [`migrate-from-v${pkg}-to-v${global}`];
    }

    return [];
  }
}
