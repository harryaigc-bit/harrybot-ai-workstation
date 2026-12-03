/**
 * @hairuibo/project-core
 *
 * Project Core package - lifecycle, session, health, backup, import/export
 * M03 Project Core milestone
 */

// ---- Repositories ----
export { ProjectRepository } from './project-repository';
export type { Project, CreateProjectInput, UpdateProjectInput } from './project-repository';

export { ProjectAISettingsRepository } from './project-ai-settings-repository';
export type {
  ProjectAISettings,
  CreateProjectAISettingsInput,
  UpdateProjectAISettingsInput,
} from './project-ai-settings-repository';

// ---- Manifest Service ----
export { ProjectManifestService, MANIFEST_FILE_NAME } from './project-manifest-service';
export type { ManifestValidationResult } from './project-manifest-service';

// ---- Path Resolver ----
export {
  ProjectPathResolver,
  DEFAULT_PROJECTS_DIR_NAME,
  DEFAULT_BACKUP_DIR_NAME,
  PROJECT_DB_FILE_NAME,
  PROJECT_SUBDIRS,
} from './project-path-resolver';
export type {
  ProjectPaths,
  ProjectRootValidationResult,
  BackupPaths,
} from './project-path-resolver';

// ---- Health Service ----
export { ProjectHealthService } from './project-health-service';
export type { ProjectHealthCheckResult } from './project-health-service';

// ---- Operation Lock ----
export { ProjectOperationLock, projectOperationLock } from './project-operation-lock';
export type { ProjectOperationLockEntry, AcquireLockResult } from './project-operation-lock';

// ---- Project Service ----
export { ProjectService } from './project-service';
export type {
  ProjectCreateInput,
  ProjectCreateAISettings,
  ProjectCreateResult,
  ProjectDeleteResult,
} from './project-service';

// ---- Current Project Context & Session ----
export { ProjectSessionState } from './current-project-context';
export type { CurrentProjectContext } from './current-project-context';
export { ProjectSessionService } from './project-session-service';
export type { ProjectOpenInput, ProjectOpenResult } from './project-session-service';

// ---- Registry Integration ----
export { ProjectRegistryService } from './project-registry-service';
export type { ListRecentProjectsOptions, RecentProjectEntry } from './project-registry-service';

// ---- Rebind & Relocate ----
export { ProjectRebindService } from './project-rebind-service';
export type { ProjectRebindInput, ProjectRebindResult } from './project-rebind-service';
export { ProjectRelocateService } from './project-relocate-service';
export type { ProjectRelocateInput, ProjectRelocateResult } from './project-relocate-service';

// ---- Duplicate ----
export { ProjectDuplicateService } from './project-duplicate-service';
export type {
  ProjectDuplicateInput,
  ProjectDuplicateResult,
  ProjectCloneContributor,
} from './project-duplicate-service';

// ---- Backup & Restore ----
export { ProjectBackupService } from './project-backup-service';
export type {
  ProjectBackupInput,
  ProjectBackupResult,
  ProjectBackupContributor,
} from './project-backup-service';
export { ProjectRestoreService } from './project-restore-service';
export type {
  ProjectRestoreInput,
  ProjectRestoreResult,
  ProjectRestoreContributor,
} from './project-restore-service';

// ---- Export & Import ----
export { ProjectExportService } from './project-export-service';
export type {
  ProjectExportInput,
  ProjectExportResult,
  ArchivePurpose,
  ProjectExportContributor,
} from './project-export-service';
export { ProjectImportService } from './project-import-service';
export type {
  ProjectImportInput,
  ProjectImportResult,
  ProjectImportContributor,
} from './project-import-service';

// ---- Operation-scoped lifecycle remap ----
export {
  createProjectLifecycleRemap,
  remapOwnedProjectEntities,
  remapJsonReferenceFields,
} from './project-lifecycle-remap';
export type { ProjectLifecycleRemap, ProjectRemapTable } from './project-lifecycle-remap';

// ---- AI Settings Service ----
export { ProjectAISettingsService, MODEL_CATEGORIES } from './project-ai-settings-service';
export type {
  ModelResolutionState,
  ModelCategory,
  ResolvedModelProfile,
  ProjectAISettingsWithResolution,
  ValidationResult,
} from './project-ai-settings-service';
