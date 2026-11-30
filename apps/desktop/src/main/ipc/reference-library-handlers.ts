/**
 * Reference library IPC handlers. Requests come from an application window and are validated before
 * installing the published snapshot or accessing the active reference library.
 */
import { BrowserWindow, app, dialog, type IpcMainInvokeEvent, type Protocol } from 'electron';
import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  REFERENCE_LIBRARY_CHANNELS as C,
  REFERENCE_LIBRARY_IDS,
  REFERENCE_LIBRARY_PROTOCOL,
  REFERENCE_TABLES,
  toIpcRejection,
  type ReferenceFormatTrack,
  type ReferenceWorkScope,
  type ReferenceLibraryIpcRequestMap,
  type ReferenceLibraryIpcResponseMap,
  type ReferenceLibraryStatus,
} from '@hairuibo/ipc-contracts';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import {
  id,
  int,
  oneOf,
  str,
  text,
  validateRequest,
  type FieldCheck,
  type Schema,
} from './request-schema';
import { ReferenceLibraryHost } from '../reference-library/host';
import {
  checkReferenceLibraryUpdate,
  installReferenceLibrary,
  type ReferenceLibrarySnapshot,
} from '../reference-library/download';
import {
  ReferenceLibraryError,
  type ReferenceLibrary,
} from '../reference-library/reference-library';
import { resolveReferenceImage } from '../reference-library/protocol';
import { briefHits } from '../reference-library/brief-retrieval';
import {
  listFederated,
  listLibraryFederated,
  mergedTrees,
  type LocalCategory,
  type LocalEntryPort,
} from '../reference-library/federation';
import { LibraryCatalogService, type LibraryCategoryNode } from '@hairuibo/database-entry-core';
import { getGlobalDatabase, getSharedProjectSession } from './project-session-access';
import { trackForProfile, trackForWork } from '../reference-library/format-track';

export interface ReferenceLibraryIpcDeps {
  isTrustedSender(sender: unknown): boolean;
  host(): ReferenceLibraryHost;
  resolveTrack?(scope: ReferenceWorkScope): ReferenceFormatTrack | undefined;
  /** The user's own entries of the libraries (the Library Catalog of the app database). */
  localEntries(): Promise<LocalEntryPort | null>;
  /** Ask for the directory of the package (null: cancelled). */
  pickDirectory(sender: unknown): Promise<string | null>;
}

let sharedHost: ReferenceLibraryHost | null = null;
/** The one host of the running app: the directory is resolved from the app data and the environment. */
export function getReferenceLibraryHost(): ReferenceLibraryHost {
  sharedHost ??= new ReferenceLibraryHost({
    userDataDirectory: app.getPath('userData'),
    environment: process.env,
  });
  return sharedHost;
}

function defaultDeps(): ReferenceLibraryIpcDeps {
  return {
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    host: getReferenceLibraryHost,
    resolveTrack: (scope) => {
      if (!scope.storyId) return trackForProfile(scope.creativeProfile);
      const session = getSharedProjectSession();
      const project = session.getCurrentContext();
      if (!project) {
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, '请先打开作品所属项目');
      }
      return trackForWork(session.getDb(), project.projectId, scope);
    },
    localEntries: async () => {
      const service = new LibraryCatalogService(await getGlobalDatabase());
      const categoriesOf = (nodes: readonly LibraryCategoryNode[]): LocalCategory[] =>
        nodes.map((node) => ({
          id: node.id,
          name: node.name,
          totalEntryCount: node.totalEntryCount,
          children: categoriesOf(node.children),
        }));
      return {
        categories: (libraryKey) => categoriesOf(service.categoryTree(libraryKey)),
        list: (request) => {
          const answer = service.listEntries({
            libraryKey: request.libraryKey,
            ...(request.categoryId !== undefined ? { categoryId: request.categoryId } : {}),
            // the system's own expressions (the knowledge pack's 默认合集) are not entries of the user's: they never mix into the lists
            ...(request.libraryKey === 'EXPRESSION' ? { excludeOfficial: true } : {}),
            ...(request.query !== undefined ? { query: request.query } : {}),
            limit: request.limit,
            offset: request.offset,
          });
          return {
            total: answer.total,
            entries: answer.entries.map((entry) => ({
              id: entry.id,
              name: entry.name,
              description: entry.description,
              sourceIdentity: entry.sourceIdentity,
            })),
          };
        },
      };
    },
    pickDirectory: async (sender) => {
      const window = BrowserWindow.getAllWindows().find((item) => item.webContents === sender);
      const options = {
        title: '选择资料库数据包所在目录（含 database.db 的目录）',
        properties: ['openDirectory' as const],
      };
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  };
}

const table = oneOf(REFERENCE_TABLES);
const workScopeFields = { storyId: id, creativeProfile: oneOf(['MOVIE', 'SHORT_DRAMA']) };
const categoryPath: FieldCheck = {
  label: '分类路径',
  test: (value) =>
    Array.isArray(value) &&
    value.length <= 3 &&
    (value as unknown[]).every(
      (part) => typeof part === 'string' && part.length > 0 && part.length <= 120,
    ),
};
const libraryId = oneOf(REFERENCE_LIBRARY_IDS);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const filterList: FieldCheck = {
  label: '筛选条件',
  test: (value) =>
    Array.isArray(value) &&
    value.length <= 12 &&
    (value as unknown[]).every((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
      const record = item as Record<string, unknown>;
      return (
        Object.keys(record).every((key) => key === 'column' || key === 'values') &&
        typeof record['column'] === 'string' &&
        IDENT.test(record['column']) &&
        Array.isArray(record['values']) &&
        record['values'].length <= 200 &&
        (record['values'] as unknown[]).every(
          (v) => v === null || (typeof v === 'string' && v.length <= 200),
        )
      );
    }),
};

const entryRefs: FieldCheck = {
  label: '引用条目',
  test: (value) =>
    Array.isArray(value) &&
    value.length <= 50 &&
    (value as unknown[]).every((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
      const record = item as Record<string, unknown>;
      return (
        Object.keys(record).every((key) => key === 'table' || key === 'id') &&
        (REFERENCE_TABLES as readonly unknown[]).includes(record['table']) &&
        typeof record['id'] === 'number' &&
        Number.isSafeInteger(record['id']) &&
        record['id'] >= 1
      );
    }),
};

type Channel = keyof ReferenceLibraryIpcRequestMap & string;

function readerOf(host: ReferenceLibraryHost): ReferenceLibrary {
  const library = host.library();
  if (library === null) {
    const message = host.status().message ?? '资料库数据包不可用。';
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, message);
  }
  return library;
}

/** Register the reference library channels. Returns a disposer. */
export function registerReferenceLibraryHandlers(
  deps: ReferenceLibraryIpcDeps = defaultDeps(),
): () => void {
  let pendingDownload: Promise<ReferenceLibraryStatus> | null = null;
  let checkedUpdate: ReferenceLibrarySnapshot | null = null;
  const handle = <TChannel extends Channel>(
    channel: TChannel,
    schema: Schema,
    run: (
      host: ReferenceLibraryHost,
      request: ReferenceLibraryIpcRequestMap[TChannel],
      sender: unknown,
    ) =>
      ReferenceLibraryIpcResponseMap[TChannel] | Promise<ReferenceLibraryIpcResponseMap[TChannel]>,
  ): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, rawRequest: unknown) => {
      try {
        if (!deps.isTrustedSender(event.sender)) {
          throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID, '请求来源无效');
        }
        const request = validateRequest(rawRequest ?? {}, schema);
        return await run(
          deps.host(),
          request as unknown as ReferenceLibraryIpcRequestMap[TChannel],
          event.sender,
        );
      } catch (error) {
        throw toIpcRejection(
          error instanceof ReferenceLibraryError
            ? new HairuiboError(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, error.message)
            : error,
        );
      }
    });
  };

  const trackOf = (scope: ReferenceWorkScope) =>
    deps.resolveTrack?.(scope) ?? trackForProfile(scope.creativeProfile);

  handle(C.STATUS, {}, (host) => host.status());
  handle(C.VERIFY, {}, (host) => readerOf(host).verify());
  handle(C.CHECK_UPDATE, {}, async (host) => {
    checkedUpdate = null;
    const status = host.status();
    if (status.directorySource === 'environment') {
      throw new ReferenceLibraryError('invalid', '当前资料库由环境变量指定。');
    }
    checkedUpdate = await checkReferenceLibraryUpdate(status);
    return checkedUpdate?.version ?? null;
  });
  handle(C.DOWNLOAD, { optional: { version: text(24) } }, (host, request) => {
    const update = request.version === undefined ? undefined : checkedUpdate;
    if (request.version !== undefined && update?.version !== request.version) {
      throw new ReferenceLibraryError('invalid', '请重新检查资料库更新。');
    }
    pendingDownload ??= installReferenceLibrary(host, fetch, update ?? undefined).finally(() => {
      pendingDownload = null;
    });
    return pendingDownload;
  });
  handle(C.CATALOG, {}, (host) => ({ libraries: readerOf(host).catalog() }));
  handle(
    C.FACETS,
    { required: { table }, optional: { library: libraryId, category: categoryPath } },
    (host, r) => ({
      table: r.table,
      facets: readerOf(host).facets(
        r.table,
        r.library !== undefined ? { library: r.library, category: r.category ?? [] } : undefined,
      ),
    }),
  );
  handle(C.TREE, {}, async (host) => ({
    libraries: mergedTrees(readerOf(host).tree(), await deps.localEntries()),
  }));
  handle(
    C.ENTRIES,
    {
      required: { library: libraryId },
      optional: {
        category: categoryPath,
        table,
        source: oneOf(['all', 'builtin', 'local']),
        query: text(200),
        filters: filterList,
        page: int(0, 100_000),
        pageSize: int(1, 100),
      },
    },
    async (host, r) =>
      listLibraryFederated(
        readerOf(host),
        r.source === undefined || r.source === 'builtin' ? null : await deps.localEntries(),
        {
          library: r.library,
          ...(r.category !== undefined ? { category: r.category } : {}),
          ...(r.table !== undefined ? { table: r.table } : {}),
          ...(r.source !== undefined ? { source: r.source } : {}),
          ...(r.query !== undefined ? { query: r.query } : {}),
          ...(r.filters !== undefined ? { filters: r.filters } : {}),
          ...(r.page !== undefined ? { page: r.page } : {}),
          ...(r.pageSize !== undefined ? { pageSize: r.pageSize } : {}),
        },
      ),
  );
  handle(
    C.LIST,
    {
      required: { table },
      optional: {
        source: oneOf(['all', 'builtin', 'local']),
        query: text(200),
        filters: filterList,
        page: int(0, 100_000),
        pageSize: int(1, 100),
      },
    },
    async (host, r) =>
      listFederated(
        readerOf(host),
        r.source === undefined || r.source === 'builtin' ? null : await deps.localEntries(),
        {
          table: r.table,
          ...(r.source !== undefined ? { source: r.source } : {}),
          ...(r.query !== undefined ? { query: r.query } : {}),
          ...(r.filters !== undefined ? { filters: r.filters } : {}),
          ...(r.page !== undefined ? { page: r.page } : {}),
          ...(r.pageSize !== undefined ? { pageSize: r.pageSize } : {}),
        },
      ),
  );
  handle(C.GET, { required: { table, id: int(0, 2_000_000_000) } }, (host, r) =>
    readerOf(host).get(r.table, r.id),
  );
  handle(
    C.SEARCH,
    {
      required: { query: str(200) },
      optional: { library: libraryId, page: int(0, 100_000), pageSize: int(1, 100), ...workScopeFields },
    },
    (host, r) => {
      const track = trackOf(r);
      return readerOf(host).search({
        query: r.query,
        ...(track ? { track } : {}),
        ...(r.library !== undefined ? { library: r.library } : {}),
        ...(r.page !== undefined ? { page: r.page } : {}),
        ...(r.pageSize !== undefined ? { pageSize: r.pageSize } : {}),
      });
    },
  );
  // the 提示词's 数据库命中: the entries a brief names (the same retrieval the prompt context uses); no package → none
  handle(
    C.BRIEF_HITS,
    { required: { brief: text(4000) }, optional: { refs: entryRefs, ...workScopeFields } },
    (host, r) => briefHits(host.library(), r.brief, r.refs ?? [], trackOf(r)),
  );
  handle(C.CHOOSE_DIRECTORY, {}, async (host, _r, sender) => {
    const chosen = await deps.pickDirectory(sender);
    return chosen === null ? null : host.chooseDirectory(chosen);
  });
  handle(C.RESET_DIRECTORY, {}, (host) => host.resetDirectory());

  return () => {
    for (const channel of Object.values(C)) ipcMain.removeHandler(channel);
    sharedHost?.dispose();
  };
}

/** Must run before the app is ready: the image protocol has to be declared privileged. */
export function declareReferenceLibraryScheme(
  protocol: Pick<Protocol, 'registerSchemesAsPrivileged'>,
): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: REFERENCE_LIBRARY_PROTOCOL,
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ]);
}

/** Serve the package's images (read-only, images/ only) once the app is ready. */
export function registerReferenceLibraryProtocol(
  protocol: Pick<Protocol, 'handle'>,
  host: () => ReferenceLibraryHost = getReferenceLibraryHost,
): void {
  protocol.handle(REFERENCE_LIBRARY_PROTOCOL, (request) => {
    const target = resolveReferenceImage(request.url, host().resolveDirectory().directory);
    if (target === null) return new Response(null, { status: 404 });
    return new Response(Readable.toWeb(createReadStream(target.path)) as ReadableStream, {
      headers: {
        'Content-Type': target.contentType,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
