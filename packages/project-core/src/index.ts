export { ProjectRepository } from './project-repository';
export type { Project, CreateProjectInput, UpdateProjectInput } from './project-repository';
export { ProjectAISettingsRepository } from './project-ai-settings-repository';
export type {
  ProjectAISettings,
  CreateProjectAISettingsInput,
  UpdateProjectAISettingsInput,
} from './project-ai-settings-repository';
export { ProjectManifestService, MANIFEST_FILE_NAME } from './project-manifest-service';
export type { ManifestValidationResult } from './project-manifest-service';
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
export { ProjectHealthService } from './project-health-service';
export type { ProjectHealthCheckResult } from './project-health-service';
export { ProjectOperationLock, projectOperationLock } from './project-operation-lock';
export type { ProjectOperationLockEntry, AcquireLockResult } from './project-operation-lock';
export { ProjectService } from './project-service';
export type {
  ProjectCreateInput,
  ProjectCreateAISettings,
  ProjectCreateResult,
  ProjectDeleteResult,
} from './project-service';
export { ProjectSessionState } from './current-project-context';
export type { CurrentProjectContext } from './current-project-context';
export { ProjectSessionService } from './project-session-service';
export type { ProjectOpenInput, ProjectOpenResult } from './project-session-service';
export { ProjectRegistryService } from './project-registry-service';
export type { ListRecentProjectsOptions, RecentProjectEntry } from './project-registry-service';
export { ProjectAISettingsService, MODEL_CATEGORIES } from './project-ai-settings-service';
export type {
  ModelResolutionState,
  ModelCategory,
  ResolvedModelProfile,
  ProjectAISettingsWithResolution,
  ValidationResult,
} from './project-ai-settings-service';
