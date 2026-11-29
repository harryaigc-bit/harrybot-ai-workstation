/**
 * Secure project entry contracts — Pre-M14 G-02.
 *
 * Three Main-owned channels for creating, listing and reopening projects without the
 * Renderer ever sending or receiving a filesystem path:
 *
 * - `create-with-dialog`: the Main process asks for the parent folder with the native
 *   folder dialog on the requesting window, validates it, creates the project through
 *   ProjectService (production migrations, staged + atomic), registers it, and opens
 *   it. Cancelling the dialog is a typed `{ status: 'CANCELLED' }` result.
 * - `list`: registered projects with their real names (read from the project data),
 *   availability (missing / moved / unreadable), and a stable order.
 * - `open-by-id`: reopen a registered project by id; the Main process resolves the
 *   location from the App Registry.
 */

/** Names and descriptions accepted by the secure create flow. */
export const PROJECT_ENTRY_LIMITS = {
  NAME_MAX_LENGTH: 100,
  DESCRIPTION_MAX_LENGTH: 2000,
  LIST_DEFAULT_LIMIT: 50,
  LIST_MAX_LIMIT: 200,
} as const;

/** Request for `hairuibo:project:create-with-dialog` (no path field by design). */
export interface ProjectCreateWithDialogRequest {
  readonly name: string;
  /** One of PROJECT_TYPES (shared-types). */
  readonly type: string;
  readonly description?: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
  /** Open the new project as the active project (default true). */
  readonly openAfterCreate?: boolean;
}

/** Availability of a registered project's folder, judged by the Main process. */
export type ProjectEntryAvailability =
  /** Folder, manifest and database are present and belong to this project. */
  | 'AVAILABLE'
  /** The registered folder no longer exists (deleted or moved elsewhere). */
  | 'MISSING'
  /** The folder now holds a different project (or no project manifest). */
  | 'MISMATCH'
  /** The folder exists but its project data cannot be read. */
  | 'UNREADABLE';

/** One project as the Renderer sees it — no filesystem path. */
export interface ProjectEntrySummary {
  readonly projectId: string;
  /** Real project name (project database; manifest cache as fallback). Null when unreadable. */
  readonly name: string | null;
  readonly type: string | null;
  readonly availability: ProjectEntryAvailability;
  /** Chinese explanation when not AVAILABLE, otherwise null. */
  readonly availabilityMessage: string | null;
  readonly createdAt: string | null;
  readonly lastOpenedAt: string | null;
  /** When the App Registry last saw the project (create / open / import). */
  readonly lastSeenAt: string;
  /** True when this is the project currently open in the main process. */
  readonly isCurrent: boolean;
}

/** Response of `hairuibo:project:create-with-dialog`. */
export type ProjectCreateWithDialogResponse =
  | { readonly status: 'CANCELLED' }
  | {
      readonly status: 'CREATED';
      readonly project: ProjectEntrySummary;
      /** True when the project was opened as the active project. */
      readonly opened: boolean;
      readonly sessionId: string | null;
    };

/** Request for `hairuibo:project:list`. */
export interface ProjectListRequest {
  /** 1..200, default 50. */
  readonly limit?: number;
}

/** Response of `hairuibo:project:list` — ordered by lastSeenAt desc, then projectId. */
export interface ProjectListResponse {
  readonly projects: readonly ProjectEntrySummary[];
}

/** Request for `hairuibo:project:list-works` (nothing to choose: every other registered project is read). */
export type ProjectListWorksRequest = Record<string, never>;

/** One work of another registered project, as the 作品集 lists it — no path, no project name or type. */
export interface ProjectWorkEntry {
  /** The project that owns the work; `open-by-id` with it activates the work's own data. */
  readonly projectId: string;
  readonly workId: string;
  readonly kind: 'MOVIE' | 'SHORT_DRAMA';
  readonly title: string;
  /** True when the work's source story is gone (the title is then a fixed placeholder). */
  readonly sourceGap: boolean;
}

/**
 * Response of `hairuibo:project:list-works`: the works of every AVAILABLE registered project except
 * the one that is open (its works come from the live 作品集). `unreadable` counts the projects whose
 * works could not be read right now (missing folder, damaged data); nothing is changed for them.
 */
export interface ProjectListWorksResponse {
  readonly works: readonly ProjectWorkEntry[];
  readonly unreadable: number;
}

/** Request for `hairuibo:project:open-by-id`. */
export interface ProjectOpenByIdRequest {
  readonly projectId: string;
  readonly readOnly?: boolean;
}

/** Response of `hairuibo:project:open-by-id`. */
export interface ProjectOpenByIdResponse {
  readonly project: ProjectEntrySummary;
  readonly sessionId: string;
  readonly readOnly: boolean;
}

/** Prefix of the opaque, one-time location grants the Main process hands out. */
export const PROJECT_PATH_GRANT_PREFIX = 'hairuibo-grant:';

/**
 * What a picked location is for. A grant only works for the purpose it was picked for.
 * Folders: OPEN_ROOT, EXPORT_DIR, BACKUP_DIR, DUPLICATE_PARENT, IMPORT_PARENT, RESTORE_TARGET,
 * RELOCATE_TARGET, REBIND_ROOT. Files: IMPORT_ARCHIVE, RESTORE_ARCHIVE.
 */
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

/** Request for `hairuibo:project:pick-path`: the Main process shows the native dialog. */
export interface ProjectPickPathRequest {
  readonly purpose: ProjectPathPurpose;
}

/**
 * Response of `hairuibo:project:pick-path`. `grant` replaces the path in the field of the
 * operation it was picked for (`outputDir`, `targetParent`, `archivePath`, …); `label` is only the
 * last name of the chosen location, for display.
 */
export type ProjectPickPathResponse =
  | { readonly status: 'CANCELLED' }
  | { readonly status: 'SELECTED'; readonly grant: string; readonly label: string };
