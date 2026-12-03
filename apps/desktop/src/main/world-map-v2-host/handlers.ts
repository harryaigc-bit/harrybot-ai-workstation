/**
 * IPC handlers of the WorldMap V2 host.
 *
 * Every request is checked in the same order: the sender is one of the application's own windows, a
 * project is open and it is the project the request names, the project is writable for writes, and only
 * then does an engine service run. The renderer supplies no path, root, authority or identity of its
 * own: Main compares tokens with its catalog and issues every grant.
 */
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { randomUUID, createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  writeSync,
  fsyncSync,
  closeSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  WORLD_MAP_V2_CHANNELS as C,
  WORLD_MAP_V2_EVENTS,
  WORLD_MAP_V2_ORIGINS,
} from '@hairuibo/ipc-contracts';
import type {
  WorldMapV2CatalogCreateRequest,
  WorldMapV2CatalogListRequest,
  WorldMapV2CatalogSavedRequest,
  WorldMapV2DeliverRequest,
  WorldMapV2DeliverResponse,
  WorldMapV2ImportedMapResponse,
  WorldMapV2Origin,
  WorldMapV2StatusView,
  WorldMapV2TemplateInstantiateRequest,
} from '@hairuibo/ipc-contracts';
import { getActiveProjectRef } from '../ipc/project-session-access';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { ProjectRuntime, type ActiveProject, type RuntimeDeps } from './runtime';
import { cleanName } from './catalog';
import { WorldMapV2ExitGuard } from './exit-guard';
import { PENDING_DIR, isPendingFile, markAdopted, readPending } from './lifecycle';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;

export interface HostHandlerDeps {
  readonly runtime: Omit<RuntimeDeps, 'sendProgress' | 'getActiveProject'>;
  readonly getActiveProject: () => ActiveProject | null;
  isTrustedSender(event: IpcMainInvokeEvent): boolean;
  /** Native folder picker of the asking window; null = cancelled. */
  chooseFolder(event: IpcMainInvokeEvent): Promise<string | null>;
  sendToRenderer(contents: WebContents, channel: string, payload: unknown): void;
  readonly exitGuard?: WorldMapV2ExitGuard;
}

function record(value: unknown, channel: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${channel}: 请求无效`);
  return value as Record<string, unknown>;
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${field} 无效`);
  return value;
}

function bytes(value: unknown, field: string, max: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length === 0 || value.length > max)
    throw new Error(`${field} 无效或过大`);
  return value;
}

/** Folder name for an export: the map's name with everything a file system refuses removed. */
export function safeFolderLabel(label: unknown): string {
  const raw = typeof label === 'string' ? label : '';
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : '世界地图';
}

export function registerWorldMapV2Host(deps: HostHandlerDeps): () => void {
  let runtime: ProjectRuntime | null = null;
  const progressTargets = new Set<WebContents>();

  const runtimeDeps = (): RuntimeDeps => ({
    ...deps.runtime,
    getActiveProject: deps.getActiveProject,
    sendProgress: (value) => {
      for (const contents of progressTargets)
        if (!contents.isDestroyed())
          deps.sendToRenderer(contents, WORLD_MAP_V2_EVENTS.PORTABILITY_PROGRESS, value);
    },
  });

  const dropRuntime = (): void => {
    runtime?.dispose();
    runtime = null;
    progressTargets.clear();
  };
  const unsubscribeClose = registerProjectCloseHook(() => {
    deps.exitGuard?.reset();
    dropRuntime();
  });

  /** Maps that arrived with a backup, export, import or duplicate become real maps of this project. */
  const adoptPending = async (rt: ProjectRuntime): Promise<void> => {
    const state = rt.storageState;
    if (rt.active.readOnly || state.kind !== 'READY') return;
    const root = rt.active.projectRoot;
    const manifest = ((): ReturnType<typeof readPending> => {
      try {
        return readPending(root);
      } catch {
        return null;
      }
    })();
    if (manifest === null) return;
    for (const entry of manifest.maps) {
      try {
        if (!isPendingFile(entry.file)) continue;
        if (state.catalog.get(rt.active.projectId, entry.worldMapId)) {
          markAdopted(root, entry); // a restore into the same project: the map is already here
          continue;
        }
        const data = readFileSync(join(root, PENDING_DIR, entry.file));
        const origin = (WORLD_MAP_V2_ORIGINS as readonly string[]).includes(entry.origin)
          ? (entry.origin as WorldMapV2Origin)
          : 'PACKAGE';
        const ids = state.catalog.create(
          rt.active.projectId,
          uuid(entry.workId, '作品标识'),
          cleanName(entry.name),
          origin,
          entry.note,
        );
        try {
          const authority = rt.systemAuthority(ids.worldMapId, ids.documentId, randomUUID());
          const done = (await rt.portability.runSystemJob(
            { kind: 'IMPORT_PACKAGE', bytes: new Uint8Array(data) },
            authority,
          )) as { revision: number };
          if (entry.meta && Number.isSafeInteger(done.revision) && done.revision >= 1) {
            try {
              state.catalog.recordSaved(
                rt.active.projectId,
                ids.worldMapId,
                done.revision,
                entry.meta,
                entry.thumbnail ? new Uint8Array(Buffer.from(entry.thumbnail, 'base64')) : null,
              );
            } catch {
              /* the card shows a placeholder until the next Save */
            }
          }
        } catch (error) {
          state.catalog.discardUnsaved(rt.active.projectId, ids.worldMapId);
          throw error;
        }
        markAdopted(root, entry);
      } catch {
        /* the package stays pending and is tried again the next time the project opens */
      }
    }
  };

  /** The runtime of the open project, rebuilt when the session changed. */
  const runtimeFor = (active: ActiveProject): ProjectRuntime => {
    if (runtime !== null && runtime.active.sessionId === active.sessionId) return runtime;
    dropRuntime();
    runtime = new ProjectRuntime(active, runtimeDeps());
    const created = runtime;
    adoption = adoptPending(created).catch(() => undefined);
    return runtime;
  };
  let adoption: Promise<void> = Promise.resolve();

  const gate = (
    event: IpcMainInvokeEvent,
    projectId: unknown,
    write: boolean,
  ): { rt: ProjectRuntime; active: ActiveProject } => {
    if (!deps.isTrustedSender(event)) throw new Error('请求来源无效');
    const active = deps.getActiveProject();
    if (active === null) throw new Error('没有打开的项目');
    if (typeof projectId !== 'string' || projectId !== active.projectId)
      throw new Error('请求的项目不是当前打开的项目');
    if (write && active.readOnly) throw new Error('当前项目为只读，无法修改世界地图');
    return { rt: runtimeFor(active), active };
  };

  const ready = (rt: ProjectRuntime) => {
    const state = rt.storageState;
    if (state.kind === 'REFUSED') throw new Error(state.reason);
    return state;
  };

  const handle = (
    channel: string,
    fn: (event: IpcMainInvokeEvent, raw: unknown) => unknown,
  ): void => ipcMain.handle(channel, async (event, raw: unknown) => fn(event, raw));

  handle(C.STATUS, async (event, raw) => {
    const r = record(raw, C.STATUS);
    const { rt, active } = gate(event, r['projectId'], false);
    await adoption;
    const state = rt.storageState;
    const view: WorldMapV2StatusView = {
      available: state.kind !== 'REFUSED',
      reason: state.kind === 'REFUSED' ? state.reason : null,
      readOnly: active.readOnly,
      generation: { offline: true, live: 'NOT_CONFIGURED' },
    };
    return view;
  });

  handle(C.CATALOG_LIST, async (event, raw) => {
    const r = record(raw, C.CATALOG_LIST) as unknown as WorldMapV2CatalogListRequest;
    const { rt } = gate(event, r.projectId, false);
    await adoption;
    const state = ready(rt);
    if (state.kind === 'EMPTY') return { maps: [] };
    return { maps: state.catalog.list(r.projectId, uuid(r.workId, '作品标识')) };
  });

  handle(C.CATALOG_CREATE, (event, raw) => {
    const r = record(raw, C.CATALOG_CREATE) as unknown as WorldMapV2CatalogCreateRequest;
    const { rt } = gate(event, r.projectId, true);
    const state = ready(rt);
    if (state.kind !== 'READY') throw new Error('世界地图存储不可用');
    if (!(WORLD_MAP_V2_ORIGINS as readonly string[]).includes(r.origin))
      throw new Error('地图来源无效');
    return state.catalog.create(
      r.projectId,
      uuid(r.workId, '作品标识'),
      r.name,
      r.origin,
      r.note ?? '',
    );
  });

  handle(C.CATALOG_SAVED, (event, raw) => {
    const r = record(raw, C.CATALOG_SAVED) as unknown as WorldMapV2CatalogSavedRequest;
    const { rt } = gate(event, r.projectId, true);
    const state = ready(rt);
    if (state.kind !== 'READY') throw new Error('世界地图存储不可用');
    state.catalog.recordSaved(
      r.projectId,
      uuid(r.worldMapId, '地图标识'),
      r.revision,
      r.meta,
      r.thumbnailPng === null ? null : bytes(r.thumbnailPng, '缩略图', 64 * 1024),
    );
    return true;
  });

  handle(C.TEMPLATE_LIST, (event, raw) => {
    const r = record(raw, C.TEMPLATE_LIST);
    const { rt } = gate(event, r['projectId'], false);
    return {
      templates: rt.library.list().map((t) => ({
        id: t.id,
        name: t.name,
        byteLength: t.byteLength,
        historyOmitted: t.historyOmitted,
      })),
    };
  });

  /** A new map in the open project from a package or template: identity first, then the worker job. */
  const createFromJob = async (
    rt: ProjectRuntime,
    state: Extract<ReturnType<typeof ready>, { kind: 'READY' }>,
    active: ActiveProject,
    event: IpcMainInvokeEvent,
    workId: string,
    name: unknown,
    origin: WorldMapV2Origin,
    job: Record<string, unknown>,
  ): Promise<WorldMapV2ImportedMapResponse> => {
    const ids = state.catalog.create(active.projectId, workId, name, origin);
    progressTargets.add(event.sender);
    try {
      const authority = rt.systemAuthority(ids.worldMapId, ids.documentId, randomUUID());
      const result = (await rt.portability.runSystemJob(job, authority)) as {
        revision: number;
        historyCount: number;
      };
      if (!Number.isSafeInteger(result.revision) || result.revision < 1)
        throw new Error('导入没有产生已保存的版本');
      return { ...ids, revision: result.revision, historyCount: result.historyCount };
    } catch (error) {
      state.catalog.discardUnsaved(active.projectId, ids.worldMapId);
      throw error;
    }
  };

  handle(C.TEMPLATE_INSTANTIATE, async (event, raw) => {
    const r = record(
      raw,
      C.TEMPLATE_INSTANTIATE,
    ) as unknown as WorldMapV2TemplateInstantiateRequest;
    const { rt, active } = gate(event, r.projectId, true);
    const state = ready(rt);
    if (state.kind !== 'READY') throw new Error('世界地图存储不可用');
    return createFromJob(
      rt,
      state,
      active,
      event,
      uuid(r.workId, '作品标识'),
      cleanName(r.name),
      'TEMPLATE',
      { kind: 'IMPORT_TEMPLATE', id: uuid(r.templateId, '模板标识') },
    );
  });

  handle(C.PACKAGE_IMPORT, async (event, raw) => {
    const r = record(raw, C.PACKAGE_IMPORT);
    const { rt, active } = gate(event, r['projectId'], true);
    const state = ready(rt);
    if (state.kind !== 'READY') throw new Error('世界地图存储不可用');
    return createFromJob(
      rt,
      state,
      active,
      event,
      uuid(r['workId'], '作品标识'),
      cleanName(r['name']),
      'PACKAGE',
      { kind: 'IMPORT_PACKAGE', bytes: bytes(r['bytes'], '地图包', MAX_PACKAGE_BYTES) },
    );
  });

  handle(C.CONNECT, (event, raw) => {
    const r = record(raw, C.CONNECT);
    const token = record(r['token'], C.CONNECT);
    const projectId = uuid(token['projectId'], '项目标识');
    const { rt, active } = gate(event, projectId, false);
    const state = ready(rt);
    if (state.kind !== 'READY') throw new Error('这个项目还没有世界地图');
    const worldMapId = uuid(token['worldMapId'], '地图标识');
    const documentId = uuid(token['documentId'], '文档标识');
    const sessionEpoch = uuid(token['sessionEpoch'], '会话标识');
    const row = state.catalog.get(projectId, worldMapId);
    if (!row || row.documentId !== documentId) throw new Error('未找到这张地图');
    if (rt.currentEpoch !== null && rt.currentEpoch !== sessionEpoch) rt.beginGrant();
    const authority = rt.authorityFor({ worldMapId, documentId, sessionEpoch });
    rt.router.grant(event.sender.id, authority, state.storage.store);
    rt.portability.grant(authority);
    rt.paging.grant({ projectId: active.projectId, worldMapId, documentId, sessionEpoch });
    progressTargets.add(event.sender);
    return true;
  });

  handle(C.DISCONNECT, (event) => {
    if (!deps.isTrustedSender(event)) throw new Error('请求来源无效');
    // Needs no open project (the connection must stay releasable after the project closed), but only the
    // window that holds the connection can release it: a disconnect from any other window changes nothing.
    if (progressTargets.delete(event.sender)) {
      runtime?.router.revoke(event.sender.id);
      runtime?.releaseGrant();
    }
    return true;
  });

  const granted = (event: IpcMainInvokeEvent): ProjectRuntime => {
    if (!deps.isTrustedSender(event)) throw new Error('请求来源无效');
    const active = deps.getActiveProject();
    if (active === null || runtime === null || runtime.active.sessionId !== active.sessionId)
      throw new Error('SENDER_REVOKED');
    return runtime;
  };

  handle(C.STORAGE, (event, raw) => {
    const rt = granted(event);
    const result = rt.router.dispatch(
      {
        id: event.sender.id,
        mainFrame: event.senderFrame === event.sender.mainFrame,
        trustedOrigin: true,
      },
      raw,
    );
    if (
      typeof raw === 'object' &&
      raw !== null &&
      (raw as { kind?: unknown }).kind === 'SAVE' &&
      rt.storageState.kind === 'READY' &&
      rt.currentMapId !== null
    )
      rt.storageState.catalog.touch(rt.currentMapId);
    return result;
  });

  handle(C.PAGING, async (event, raw) => granted(event).dispatchPaging(raw));

  handle(C.ARCHIVE_DRAFTS, (event, raw) => {
    const r = record(raw, C.ARCHIVE_DRAFTS);
    const { rt } = gate(event, r['projectId'], true);
    return rt.archiveDrafts();
  });

  handle(C.PORTABILITY, async (event, raw) => {
    const rt = granted(event);
    const result = await rt.portability.dispatch(raw);
    const kind = (raw as { kind?: unknown }).kind;
    if (kind === 'PUBLISH' && typeof result === 'object' && result !== null) {
      // The renderer gets an artifact id and file facts, never a directory path.
      const published = result as { id: string; files: unknown };
      return { id: published.id, files: published.files };
    }
    return result;
  });

  handle(C.DELIVER, async (event, raw): Promise<WorldMapV2DeliverResponse> => {
    const r = record(raw, C.DELIVER) as unknown as WorldMapV2DeliverRequest;
    const { rt } = gate(event, r.projectId, false);
    const id = uuid(r.artifactId, '导出标识');
    const directory = join(rt.artifactRoot, id);
    if (!existsSync(directory)) throw new Error('找不到这次导出的文件');
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('导出目录不安全');
    const names = readdirSync(directory);
    if (names.length === 0 || names.length > 32) throw new Error('导出内容无效');
    const files = names.map((name) => {
      if (!/^(?:scene\.(?:glb|gltf|obj|mtl)|mapping\.json|texture_\d+\.png|map\.wmv2)$/.test(name))
        throw new Error('导出内容含有不受支持的文件');
      const path = join(directory, name);
      const s = lstatSync(path);
      if (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1) throw new Error('导出文件不安全');
      return { name, data: readFileSync(path) };
    });
    const folder = await deps.chooseFolder(event);
    if (folder === null) return { status: 'CANCELLED' };
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const folderName = `${safeFolderLabel(r.label)} 导出 ${stamp}`;
    let target = join(folder, folderName);
    for (let n = 2; existsSync(target); n += 1) target = join(folder, `${folderName} (${n})`);
    mkdirSync(target);
    const written: string[] = [];
    for (const file of files) {
      const destination = join(target, file.name);
      const descriptor = openSync(destination, 'wx', 0o600);
      try {
        writeSync(descriptor, file.data);
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      const back = createHash('sha256').update(readFileSync(destination)).digest('hex');
      if (back !== createHash('sha256').update(file.data).digest('hex'))
        throw new Error('写出的文件与导出结果不一致');
      written.push(file.name);
    }
    return {
      status: 'DELIVERED',
      files: written,
      folderName: target.split(/[\\/]/).pop() ?? folderName,
    };
  });

  handle(C.DIRTY_SET, (event, raw) => {
    if (!deps.isTrustedSender(event)) throw new Error('请求来源无效');
    const r = record(raw, C.DIRTY_SET);
    deps.exitGuard?.setDirty(event.sender.id, r['dirty'] === true);
    return true;
  });
  handle(C.EXIT_DECISION, (event, raw) => {
    if (!deps.isTrustedSender(event)) throw new Error('请求来源无效');
    const r = record(raw, C.EXIT_DECISION);
    return deps.exitGuard?.decide(event.sender.id, r['allow'] === true) ?? false;
  });

  return () => {
    unsubscribeClose();
    dropRuntime();
    for (const channel of Object.values(C)) ipcMain.removeHandler(channel);
  };
}

let installedExitGuard: WorldMapV2ExitGuard | null = null;

/** Holds the main window's close / quit while the open map has unsaved changes. */
export function attachWorldMapV2ExitGuard(window: BrowserWindow): void {
  installedExitGuard?.attach(window);
}

export function defaultHostDeps(options: {
  workerFile: string;
}): HostHandlerDeps & { exitGuard: WorldMapV2ExitGuard } {
  const exitGuard = new WorldMapV2ExitGuard(app, (contents, reason) =>
    contents.send(WORLD_MAP_V2_EVENTS.EXIT_REQUEST, { reason }),
  );
  installedExitGuard = exitGuard;
  return {
    exitGuard,
    runtime: {
      // read when a project runtime is created, never while the IPC modules are composed
      get userDataPath(): string {
        return app.getPath('userData');
      },
      workerFile: options.workerFile,
      nativeBinding: '',
    },
    getActiveProject: getActiveProjectRef,
    isTrustedSender: (event) =>
      BrowserWindow.getAllWindows().some(
        (window) =>
          !window.isDestroyed() &&
          window.webContents === event.sender &&
          event.senderFrame === event.sender.mainFrame,
      ),
    chooseFolder: async (event) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const result = await (window
        ? dialog.showOpenDialog(window, {
            title: '选择导出文件夹',
            properties: ['openDirectory', 'createDirectory'],
          })
        : dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }));
      return result.canceled || result.filePaths.length === 0
        ? null
        : (result.filePaths[0] ?? null);
    },
    sendToRenderer: (contents, channel, payload) => contents.send(channel, payload),
  };
}
