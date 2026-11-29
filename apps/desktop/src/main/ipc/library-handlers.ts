/**
 * Professional library IPC handlers — Pre-M14 G-07.
 *
 * Thin handlers over LibraryCatalogService on the Global database. Every channel requires an
 * application window as sender and an exact request schema; errors leave as IpcRejectionError.
 */

import { BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { LibraryCatalogService, LIBRARY_KEYS } from '@hairuibo/database-entry-core';
import {
  PROJECT_ERROR_CODES,
  HairuiboError,
  DATABASE_ENTRY_ERROR_CODES,
} from '@hairuibo/error-codes';
import {
  LIBRARY_CHANNELS as C,
  toIpcRejection,
  type LibraryIpcRequestMap,
  type LibraryIpcResponseMap,
} from '@hairuibo/ipc-contracts';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { getGlobalDatabase } from './project-session-access';
import {
  bool,
  id,
  int,
  nullable,
  obj,
  oneOf,
  str,
  text,
  validateRequest,
  type FieldCheck,
  type Schema,
} from './request-schema';

type GlobalDb = Awaited<ReturnType<typeof getGlobalDatabase>>;

export interface LibraryIpcDeps {
  isTrustedSender(sender: unknown): boolean;
  getGlobalDb(): Promise<GlobalDb>;
}

function defaultDeps(): LibraryIpcDeps {
  return {
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    getGlobalDb: getGlobalDatabase,
  };
}

const libraryKey = oneOf(LIBRARY_KEYS);
function isTagList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 100) return false;
  return (value as unknown[]).every((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return (
      Object.keys(record).every((key) => key === 'namespace' || key === 'tag') &&
      typeof record['tag'] === 'string' &&
      (record['namespace'] === undefined || typeof record['namespace'] === 'string')
    );
  });
}
const tagList: FieldCheck = { label: '标签列表', test: isTagList };
// ids are UUIDs or the fixed 'sys-…' category ids
const categoryId: FieldCheck = id;

type Channel = keyof LibraryIpcRequestMap & string;

/** Register the library channels. Returns a disposer (tests). */
export function registerLibraryHandlers(deps: LibraryIpcDeps = defaultDeps()): () => void {
  const handle = <TChannel extends Channel>(
    channel: TChannel,
    schema: Schema,
    run: (
      service: LibraryCatalogService,
      request: LibraryIpcRequestMap[TChannel],
    ) => LibraryIpcResponseMap[TChannel],
  ): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, rawRequest: unknown) => {
      try {
        if (!deps.isTrustedSender(event.sender)) {
          throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID, '请求来源无效');
        }
        const request = validateRequest(rawRequest ?? {}, schema);
        const service = new LibraryCatalogService(await deps.getGlobalDb());
        return run(service, request as unknown as LibraryIpcRequestMap[TChannel]);
      } catch (error) {
        throw toIpcRejection(error);
      }
    });
  };

  handle(C.OVERVIEW, {}, (service) => ({ libraries: service.overview() }));
  handle(C.CATEGORY_TREE, { required: { libraryKey } }, (service, r) => ({
    libraryKey: r.libraryKey,
    categories: service.categoryTree(r.libraryKey),
  }));
  handle(
    C.CATEGORY_CREATE,
    { required: { libraryKey, name: str(200) }, optional: { parentId: nullable(categoryId) } },
    (service, r) => service.createCategory(r),
  );
  handle(C.CATEGORY_RENAME, { required: { categoryId, name: str(200) } }, (service, r) =>
    service.renameCategory(r.categoryId, r.name),
  );
  handle(
    C.CATEGORY_MOVE,
    { required: { categoryId, newParentId: nullable(categoryId) } },
    (service, r) => service.moveCategory(r.categoryId, r.newParentId),
  );
  handle(C.CATEGORY_DELETE, { required: { categoryId } }, (service, r) => {
    service.deleteCategory(r.categoryId);
    return { removed: true };
  });

  handle(
    C.ENTRY_LIST,
    {
      required: { libraryKey },
      optional: {
        categoryId,
        includeDescendants: bool,
        query: text(200),
        tag: str(40),
        limit: int(1, 200),
        offset: int(0, 1_000_000),
      },
    },
    (service, r) => service.listEntries(r),
  );
  handle(C.ENTRY_GET, { required: { entryId: id } }, (service, r) => service.getEntry(r.entryId));
  handle(
    C.ENTRY_CREATE,
    {
      required: { libraryKey, name: str(500) },
      optional: {
        categoryId: nullable(categoryId),
        description: nullable(text(10_000)),
        fields: obj,
        tags: tagList,
      },
    },
    (service, r) => service.createEntry(r),
  );
  handle(
    C.ENTRY_UPDATE,
    {
      required: { entryId: id },
      optional: {
        name: str(500),
        description: nullable(text(10_000)),
        fields: obj,
        tags: tagList,
        categoryId: nullable(categoryId),
      },
    },
    (service, r) => {
      const { entryId, ...changes } = r;
      return service.updateEntry(entryId, changes);
    },
  );
  handle(
    C.ENTRY_SET_CATEGORY,
    { required: { entryId: id, categoryId: nullable(categoryId) } },
    (service, r) => service.setEntryCategory(r.entryId, r.categoryId),
  );
  handle(C.ENTRY_DELETE, { required: { entryId: id, confirm: bool } }, (service, r) => {
    if (r.confirm !== true) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.LIBRARY_ENTRY_INVALID,
        '删除条目需要二次确认',
        { field: 'confirm' },
      );
    }
    service.deleteEntry(r.entryId);
    return { removed: true };
  });

  return () => {
    for (const channel of Object.values(C)) ipcMain.removeHandler(channel);
  };
}
