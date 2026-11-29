/**
 * Secure project entry IPC handlers — Pre-M14 G-02.
 *
 * `create-with-dialog`, `list` and `open-by-id` let the Renderer create, list and
 * reopen projects without sending or receiving a filesystem path:
 *
 * - Every request must come from an application window and match its exact shape.
 * - The parent folder of a new project is chosen with the native folder dialog on the
 *   requesting window and validated in the main process (absolute, existing directory,
 *   really writable, not inside another project). Cancel is `{ status: 'CANCELLED' }`.
 * - Creation goes through ProjectService.create (staging directory, production
 *   migrations, manifest, verification, atomic rename). If registering the new project
 *   fails, the created folder is removed again, so no orphan is left behind.
 * - Listing reads names from the existing project data (project database first,
 *   manifest cache as fallback) — nothing is duplicated into the App Registry.
 * - Reopening resolves the folder from the App Registry by project id.
 * - Errors leave as IpcRejectionError (code + Chinese message + bounded context).
 */

import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import {
  PROJECT_CHANNELS,
  PROJECT_ENTRY_LIMITS,
  toIpcRejection,
  type ProjectCreateWithDialogResponse,
  type ProjectEntryAvailability,
  type ProjectEntrySummary,
  type ProjectListResponse,
  type ProjectListWorksResponse,
  type ProjectOpenByIdResponse,
} from '@hairuibo/ipc-contracts';
import {
  DB_ERROR_CODES,
  HairuiboError,
  PROJECT_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';
import { PROJECT_TYPES } from '@hairuibo/shared-types';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import {
  MANIFEST_FILE_NAME,
  ProjectManifestService,
  ProjectRegistryService,
  ProjectRepository,
  ProjectService,
  type ProjectSessionService,
} from '@hairuibo/project-core';
import { getRegistryDatabase, getSharedProjectSession } from './project-session-access';
import { notifyProjectClosed } from './project-close-hooks';
import { readWorksCatalog } from './project-works-catalog';

type RegistryDb = Awaited<ReturnType<typeof getRegistryDatabase>>;

const PROJECT_DB_FILE_NAME = 'project.db';

export interface ProjectFolderDialogRequest {
  readonly title: string;
  readonly buttonLabel: string;
}

export interface ProjectEntryIpcDeps {
  isTrustedSender(sender: unknown): boolean;
  /** Native folder selection on the requesting window; null = cancelled. */
  chooseParentFolder(
    event: IpcMainInvokeEvent,
    request: ProjectFolderDialogRequest,
  ): Promise<string | null>;
  getRegistryDb(): Promise<RegistryDb>;
  getSession(): ProjectSessionService;
  createProjectService(): ProjectService;
  /** Runs after the active project was closed (releases other modules' session state). */
  onProjectClosed(): void;
}

function defaultDeps(): ProjectEntryIpcDeps {
  return {
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    chooseParentFolder: async (event, request) => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      const options = {
        title: request.title,
        buttonLabel: request.buttonLabel,
        properties: ['openDirectory' as const, 'createDirectory' as const],
      };
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    getRegistryDb: getRegistryDatabase,
    getSession: getSharedProjectSession,
    createProjectService: () => new ProjectService(),
    onProjectClosed: notifyProjectClosed,
  };
}

// ---- Validation -----------------------------------------------------------

function refuse(
  code: HairuiboErrorCode,
  message: string,
  context?: Record<string, unknown>,
): HairuiboError {
  return new HairuiboError(code, message, context);
}

function invalidRequest(message: string, field?: string): HairuiboError {
  return refuse(
    PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    message,
    field ? { field } : undefined,
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidRequest('请求参数无效：必须是对象');
  }
  return value as Record<string, unknown>;
}

function rejectUnknownKeys(request: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(request)) {
    if (!allowed.includes(key)) {
      throw invalidRequest('请求参数无效：包含不支持的字段', key.slice(0, 48));
    }
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Project name rules shared by the secure flow and the legacy create channel. */
export function validateProjectName(value: unknown): string {
  if (typeof value !== 'string') throw invalidRequest('项目名称必须是文字', 'name');
  const name = value.trim();
  if (name.length === 0) throw invalidRequest('项目名称不能为空', 'name');
  if (name.length > PROJECT_ENTRY_LIMITS.NAME_MAX_LENGTH) {
    throw invalidRequest(`项目名称不能超过 ${PROJECT_ENTRY_LIMITS.NAME_MAX_LENGTH} 个字符`, 'name');
  }
  if (CONTROL_CHARS.test(name)) throw invalidRequest('项目名称包含不允许的控制字符', 'name');
  return name;
}

/** Project type must be one of PROJECT_TYPES. */
export function validateProjectType(value: unknown): string {
  if (typeof value !== 'string' || !(PROJECT_TYPES as readonly string[]).includes(value)) {
    throw invalidRequest('项目类型无效', 'type');
  }
  return value;
}

interface ValidatedCreate {
  readonly name: string;
  readonly type: string;
  readonly description?: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
}

const CREATE_KEYS = [
  'name',
  'type',
  'description',
  'aspectRatio',
  'resolutionWidth',
  'resolutionHeight',
  'targetDurationSec',
  'targetEpisodeCount',
] as const;

function optionalPositiveInt(r: Record<string, unknown>, field: string): number | undefined {
  const v = r[field];
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > 1_000_000) {
    throw invalidRequest('数值参数无效', field);
  }
  return v;
}

/** Shape + value validation of the create fields (the legacy channel reuses it). */
export function validateProjectCreateFields(r: Record<string, unknown>): ValidatedCreate {
  const description = r['description'];
  if (description !== undefined) {
    if (typeof description !== 'string') throw invalidRequest('项目简介必须是文字', 'description');
    if (description.length > PROJECT_ENTRY_LIMITS.DESCRIPTION_MAX_LENGTH) {
      throw invalidRequest(
        `项目简介不能超过 ${PROJECT_ENTRY_LIMITS.DESCRIPTION_MAX_LENGTH} 个字符`,
        'description',
      );
    }
  }
  const aspectRatio = r['aspectRatio'];
  if (
    aspectRatio !== undefined &&
    (typeof aspectRatio !== 'string' || !/^\d{1,5}:\d{1,5}$/.test(aspectRatio))
  ) {
    throw invalidRequest('画面比例无效', 'aspectRatio');
  }
  return {
    name: validateProjectName(r['name']),
    type: validateProjectType(r['type']),
    ...(description !== undefined ? { description } : {}),
    ...(aspectRatio !== undefined ? { aspectRatio } : {}),
    resolutionWidth: optionalPositiveInt(r, 'resolutionWidth'),
    resolutionHeight: optionalPositiveInt(r, 'resolutionHeight'),
    targetDurationSec: optionalPositiveInt(r, 'targetDurationSec'),
    targetEpisodeCount: optionalPositiveInt(r, 'targetEpisodeCount'),
  };
}

function validateCreateRequest(request: unknown): ValidatedCreate & { openAfterCreate: boolean } {
  const r = asRecord(request);
  rejectUnknownKeys(r, [...CREATE_KEYS, 'openAfterCreate']);
  const open = r['openAfterCreate'];
  if (open !== undefined && typeof open !== 'boolean') {
    throw invalidRequest('openAfterCreate 必须是布尔值', 'openAfterCreate');
  }
  return { ...validateProjectCreateFields(r), openAfterCreate: open !== false };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateProjectId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw invalidRequest('项目标识无效', 'projectId');
  }
  return value;
}

/**
 * Validate the folder chosen in the native dialog and return its canonical path.
 * Refuses relative paths, non-directories, read-only folders and folders inside an
 * existing project.
 */
export function validateParentFolder(chosen: string): string {
  const bad = (message: string): HairuiboError =>
    refuse(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID, message);
  if (!isAbsolute(chosen)) throw bad('所选位置无效，请重新选择文件夹');
  let parent: string;
  try {
    parent = realpathSync.native(chosen);
  } catch {
    throw bad('所选文件夹不存在，请重新选择');
  }
  if (!statSync(parent).isDirectory()) throw bad('所选位置不是文件夹，请重新选择');
  for (let dir = parent; ; dir = dirname(dir)) {
    if (existsSync(join(dir, MANIFEST_FILE_NAME)) || existsSync(join(dir, PROJECT_DB_FILE_NAME))) {
      throw bad('不能在已有项目的文件夹内创建新项目，请选择其他位置');
    }
    if (dirname(dir) === dir) break;
  }
  try {
    accessSync(parent, constants.W_OK);
    // A real write probe: W_OK alone does not see Windows ACLs.
    const probe = mkdtempSync(join(parent, '.hairuibo-write-probe-'));
    rmSync(probe, { recursive: true, force: true });
  } catch {
    throw refuse(
      PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      '所选文件夹不可写入，请选择其他位置',
    );
  }
  return parent;
}

// ---- Project summaries -----------------------------------------------------

const AVAILABILITY_MESSAGES: Record<Exclude<ProjectEntryAvailability, 'AVAILABLE'>, string> = {
  MISSING: '项目文件夹不存在或已被移动',
  MISMATCH: '该位置现在不是这个项目，可能已被移动或替换',
  UNREADABLE: '无法读取项目数据',
};

interface StoredProjectFacts {
  readonly availability: ProjectEntryAvailability;
  readonly name: string | null;
  readonly type: string | null;
  readonly createdAt: string | null;
  readonly lastOpenedAt: string | null;
}

/** Read the project's own data: database (source of truth), manifest as fallback. */
export function readStoredProjectFacts(projectId: string, projectRoot: string): StoredProjectFacts {
  if (!existsSync(projectRoot)) {
    return { availability: 'MISSING', name: null, type: null, createdAt: null, lastOpenedAt: null };
  }
  const { manifest } = new ProjectManifestService().readManifestSafe(projectRoot);
  if (manifest === null || manifest.projectId !== projectId) {
    return {
      availability: 'MISMATCH',
      name: null,
      type: null,
      createdAt: null,
      lastOpenedAt: null,
    };
  }
  let client: DatabaseClient | null = null;
  try {
    client = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: projectRoot,
      readonly: true,
    });
    client.connect();
    const project = new ProjectRepository(client.getDb()).findById(projectId);
    if (project === null) throw new Error('project row missing');
    return {
      availability: 'AVAILABLE',
      name: project.name,
      type: project.type,
      createdAt: project.createdAt,
      lastOpenedAt: project.lastOpenedAt,
    };
  } catch {
    return {
      availability: 'UNREADABLE',
      name: manifest.projectName,
      type: manifest.projectType,
      createdAt: manifest.createdAt,
      lastOpenedAt: null,
    };
  } finally {
    client?.dispose();
  }
}

function summarize(
  projectId: string,
  facts: StoredProjectFacts,
  lastSeenAt: string,
  currentProjectId: string | null,
): ProjectEntrySummary {
  return {
    projectId,
    name: facts.name,
    type: facts.type,
    availability: facts.availability,
    availabilityMessage:
      facts.availability === 'AVAILABLE' ? null : AVAILABILITY_MESSAGES[facts.availability],
    createdAt: facts.createdAt,
    lastOpenedAt: facts.lastOpenedAt,
    lastSeenAt,
    isCurrent: projectId === currentProjectId,
  };
}

// ---- Handlers --------------------------------------------------------------

function requireTrusted(deps: ProjectEntryIpcDeps, event: IpcMainInvokeEvent): void {
  if (!deps.isTrustedSender(event.sender)) {
    throw refuse(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID, '请求来源无效');
  }
}

async function closeActive(deps: ProjectEntryIpcDeps): Promise<void> {
  const session = deps.getSession();
  if (session.getCurrentContext() !== null) {
    await session.close();
    deps.onProjectClosed();
  }
}

/** Register the three secure project entry channels. Returns a disposer (tests). */
export function registerProjectEntryHandlers(
  deps: ProjectEntryIpcDeps = defaultDeps(),
): () => void {
  const registry = new ProjectRegistryService();

  ipcMain.handle(
    PROJECT_CHANNELS.CREATE_WITH_DIALOG,
    async (
      event: IpcMainInvokeEvent,
      request: unknown,
    ): Promise<ProjectCreateWithDialogResponse> => {
      try {
        requireTrusted(deps, event);
        const input = validateCreateRequest(request);
        const chosen = await deps.chooseParentFolder(event, {
          title: '选择新项目的保存位置',
          buttonLabel: '在此创建项目',
        });
        if (chosen === null) return { status: 'CANCELLED' };
        const storageParent = validateParentFolder(chosen);

        const created = await deps.createProjectService().create({
          name: input.name,
          type: input.type,
          description: input.description,
          storageParent,
          aspectRatio: input.aspectRatio,
          resolutionWidth: input.resolutionWidth,
          resolutionHeight: input.resolutionHeight,
          targetDurationSec: input.targetDurationSec,
          targetEpisodeCount: input.targetEpisodeCount,
        });
        const projectId = created.project.id;
        const registryDb = await deps.getRegistryDb();
        try {
          registry.registerProject(projectId, created.projectRoot, registryDb);
          registry.updateRecentMetadata(projectId, registryDb);
        } catch (error) {
          // Compensation: a project that cannot be listed or reopened must not stay.
          rmSync(created.projectRoot, { recursive: true, force: true });
          throw error;
        }

        let sessionId: string | null = null;
        if (input.openAfterCreate) {
          try {
            await closeActive(deps);
            const opened = await deps.getSession().open({
              projectId,
              projectRoot: created.projectRoot,
            });
            sessionId = opened.context.sessionId;
            registry.updateRecentMetadata(projectId, registryDb);
          } catch (error) {
            const rejection = toIpcRejection(error);
            throw toIpcRejection(
              refuse(
                PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
                `项目已创建，但打开失败：${rejection.userMessage}`,
                { projectId, created: true, openErrorCode: rejection.code },
              ),
            );
          }
        }
        const lastSeenAt =
          registry.getRegisteredProject(projectId, registryDb)?.lastSeenAt ??
          new Date().toISOString();
        const facts = readStoredProjectFacts(projectId, created.projectRoot);
        return {
          status: 'CREATED',
          project: summarize(
            projectId,
            facts,
            lastSeenAt,
            deps.getSession().getCurrentContext()?.projectId ?? null,
          ),
          opened: sessionId !== null,
          sessionId,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    PROJECT_CHANNELS.LIST,
    async (event: IpcMainInvokeEvent, request: unknown): Promise<ProjectListResponse> => {
      try {
        requireTrusted(deps, event);
        const r = request === undefined ? {} : asRecord(request);
        rejectUnknownKeys(r, ['limit']);
        const limit = r['limit'] ?? PROJECT_ENTRY_LIMITS.LIST_DEFAULT_LIMIT;
        if (
          typeof limit !== 'number' ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > PROJECT_ENTRY_LIMITS.LIST_MAX_LIMIT
        ) {
          throw invalidRequest('数量参数无效', 'limit');
        }
        const registryDb = await deps.getRegistryDb();
        const current = deps.getSession().getCurrentContext()?.projectId ?? null;
        const registrations = registry
          .listRecentProjects(registryDb, { limit: PROJECT_ENTRY_LIMITS.LIST_MAX_LIMIT })
          .map((entry) => entry.registration)
          .sort((a, b) =>
            a.lastSeenAt === b.lastSeenAt
              ? a.projectId.localeCompare(b.projectId)
              : a.lastSeenAt < b.lastSeenAt
                ? 1
                : -1,
          )
          .slice(0, limit);
        return {
          projects: registrations.map((reg) =>
            summarize(
              reg.projectId,
              readStoredProjectFacts(reg.projectId, reg.projectPath),
              reg.lastSeenAt,
              current,
            ),
          ),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    PROJECT_CHANNELS.LIST_WORKS,
    async (event: IpcMainInvokeEvent, request: unknown): Promise<ProjectListWorksResponse> => {
      try {
        requireTrusted(deps, event);
        if (request !== undefined) rejectUnknownKeys(asRecord(request), []);
        const registryDb = await deps.getRegistryDb();
        const current = deps.getSession().getCurrentContext()?.projectId ?? null;
        // Read-only: the open project is skipped (its works come from the live 作品集) and so is every
        // project whose folder is not really that project; those are counted, never changed.
        const readable: { projectId: string; projectPath: string }[] = [];
        let unreadable = 0;
        for (const entry of registry.listRecentProjects(registryDb, {
          limit: PROJECT_ENTRY_LIMITS.LIST_MAX_LIMIT,
        })) {
          const { projectId, projectPath } = entry.registration;
          if (projectId === current) continue;
          if (readStoredProjectFacts(projectId, projectPath).availability === 'AVAILABLE') {
            readable.push({ projectId, projectPath });
          } else {
            unreadable += 1;
          }
        }
        const catalog = readWorksCatalog(readable);
        return { works: catalog.works, unreadable: unreadable + catalog.unreadable };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    PROJECT_CHANNELS.OPEN_BY_ID,
    async (event: IpcMainInvokeEvent, request: unknown): Promise<ProjectOpenByIdResponse> => {
      try {
        requireTrusted(deps, event);
        const r = asRecord(request);
        rejectUnknownKeys(r, ['projectId', 'readOnly']);
        const projectId = validateProjectId(r['projectId']);
        const readOnlyRaw = r['readOnly'];
        if (readOnlyRaw !== undefined && typeof readOnlyRaw !== 'boolean') {
          throw invalidRequest('readOnly 必须是布尔值', 'readOnly');
        }
        const readOnly = readOnlyRaw === true;

        const registryDb = await deps.getRegistryDb();
        const registration = registry.getRegisteredProject(projectId, registryDb);
        if (registration === null) {
          throw refuse(DB_ERROR_CODES.PROJECT_NOT_REGISTERED, '项目未登记，无法打开', {
            projectId,
          });
        }
        const facts = readStoredProjectFacts(projectId, registration.projectPath);
        if (facts.availability !== 'AVAILABLE') {
          const missing = facts.availability === 'MISSING';
          throw refuse(
            missing
              ? PROJECT_ERROR_CODES.PROJECT_PATH_MISSING
              : PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
            `无法打开项目：${AVAILABILITY_MESSAGES[facts.availability]}`,
            { projectId, availability: facts.availability },
          );
        }

        const session = deps.getSession();
        const current = session.getCurrentContext();
        let sessionId: string;
        if (current !== null && current.projectId === projectId && current.readOnly === readOnly) {
          sessionId = current.sessionId;
        } else {
          await closeActive(deps);
          const opened = await session.open({
            projectId,
            projectRoot: registration.projectPath,
            readOnly,
          });
          sessionId = opened.context.sessionId;
        }
        registry.updateRecentMetadata(projectId, registryDb);
        const lastSeenAt =
          registry.getRegisteredProject(projectId, registryDb)?.lastSeenAt ??
          registration.lastSeenAt;
        return {
          project: summarize(
            projectId,
            readStoredProjectFacts(projectId, registration.projectPath),
            lastSeenAt,
            projectId,
          ),
          sessionId,
          readOnly,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  return () => {
    ipcMain.removeHandler(PROJECT_CHANNELS.CREATE_WITH_DIALOG);
    ipcMain.removeHandler(PROJECT_CHANNELS.LIST);
    ipcMain.removeHandler(PROJECT_CHANNELS.LIST_WORKS);
    ipcMain.removeHandler(PROJECT_CHANNELS.OPEN_BY_ID);
  };
}
