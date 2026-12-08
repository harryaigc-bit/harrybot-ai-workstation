export const PROJECT_ENTRY_LIMITS = {
  NAME_MAX_LENGTH: 100,
  DESCRIPTION_MAX_LENGTH: 2000,
  LIST_DEFAULT_LIMIT: 50,
  LIST_MAX_LIMIT: 200,
} as const;
export interface ProjectCreateWithDialogRequest {
  readonly name: string;
  readonly type: string;
  readonly description?: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
  readonly openAfterCreate?: boolean;
}
export type ProjectEntryAvailability =
  | 'AVAILABLE'
  /** The registered folder no longer exists (deleted or moved elsewhere). */
  | 'MISSING'
  /** The folder now holds a different project (or no project manifest). */
  | 'MISMATCH'
  /** The folder exists but its project data cannot be read. */
  | 'UNREADABLE';
export interface ProjectEntrySummary {
  readonly projectId: string;
  readonly name: string | null;
  readonly type: string | null;
  readonly availability: ProjectEntryAvailability;
  readonly availabilityMessage: string | null;
  readonly createdAt: string | null;
  readonly lastOpenedAt: string | null;
  readonly lastSeenAt: string;
  readonly isCurrent: boolean;
}
export type ProjectCreateWithDialogResponse =
  | { readonly status: 'CANCELLED' }
  | {
      readonly status: 'CREATED';
      readonly project: ProjectEntrySummary;
      readonly opened: boolean;
      readonly sessionId: string | null;
    };
export interface ProjectListRequest {
  readonly limit?: number;
}
export interface ProjectListResponse {
  readonly projects: readonly ProjectEntrySummary[];
}
export type ProjectListWorksRequest = Record<string, never>;
export interface ProjectWorkEntry {
  readonly projectId: string;
  readonly workId: string;
  readonly kind: 'MOVIE' | 'SHORT_DRAMA';
  readonly title: string;
  readonly sourceGap: boolean;
}
export interface ProjectListWorksResponse {
  readonly works: readonly ProjectWorkEntry[];
  readonly unreadable: number;
}
export interface ProjectOpenByIdRequest {
  readonly projectId: string;
  readonly readOnly?: boolean;
}
export interface ProjectOpenByIdResponse {
  readonly project: ProjectEntrySummary;
  readonly sessionId: string;
  readonly readOnly: boolean;
}
export const PROJECT_PATH_GRANT_PREFIX = 'hairuibo-grant:';
export const PROJECT_PATH_PURPOSES = [
  'OPEN_ROOT',
  'EXPORT_DIR',
  'BACKUP_DIR',
  'DUPLICATE_PARENT',
  'IMPORT_PARENT',
  'IMPORT_ARCHIVE',
  'RESTORE_ARCHIVE',
  'RESTORE_TARGET',
  'RELOCATE_TARGET',
  'REBIND_ROOT',
] as const;
export type ProjectPathPurpose = (typeof PROJECT_PATH_PURPOSES)[number];
export interface ProjectPickPathRequest {
  readonly purpose: ProjectPathPurpose;
}
export type ProjectPickPathResponse =
  | { readonly status: 'CANCELLED' }
  | { readonly status: 'SELECTED'; readonly grant: string; readonly label: string };
