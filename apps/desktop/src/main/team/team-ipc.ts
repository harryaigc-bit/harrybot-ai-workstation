import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, mkdtemp, lstat, rename } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { app, dialog, shell, BrowserWindow } from 'electron';
import { z } from 'zod';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  teamCommandSchema,
  boardSchema,
  filmSnapshotSchema,
  type TeamCommand,
  type TeamLobby,
  type TeamFile,
  type TeamBoard,
  type TeamRequest,
  type TeamView,
} from '../../shared/team';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectCall,
  type ProjectScopedDeps,
} from '../ipc/project-scoped-ipc';
import { str, obj } from '../ipc/request-schema';
import {
  concatSceneVideosToFilmMp4,
  previewConcatSceneVideos,
  resolveProjectAssetFile,
} from '../post-production/di-render-pipeline';
import { checkFilm, receiveScene } from './team-delivery';
import { resolveFfmpegRuntime } from '../post-production/ffmpeg-runtime';
import { localTelaMedia } from '../tela/tela-local-install';
import {
  createBoard,
  readBoard,
  updateBoard,
  copyDelivery,
  streamFile,
  checkName,
  revisionDir,
} from './team-store';

import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { TeamNetwork, contact, peerSchema, memberId } from './team-lan';
import { TeamContent, filmFiles } from './team-content';
import { queueProjectMutation } from '../ipc/project-mutation-queue';

const remoteLink = z.object({
  id: z.string().uuid(),
  peer: peerSchema,
  token: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string(),
});
type Remote = z.infer<typeof remoteLink>;
const linkSchema = z.union([
  remoteLink,
  z.object({ folder: z.string().min(1), id: z.string().uuid(), online: z.boolean().optional() }),
]);
function visible(board: TeamBoard, actor: string): TeamBoard {
  if (actor === board.director) return board;
  return {
    ...board,
    tasks: board.tasks.map((t) => ({
      ...t,
      currentFile:
        t.status === 'accepted' || t.status === 'review' ? t.versions.at(-1)?.file : undefined,
      versions: t.versions.filter((v) => v.author === actor),
    })),
  };
}
function allowedFile(board: TeamBoard, revision: number): TeamFile {
  const file = board.tasks
    .flatMap((t) => [t.currentFile, t.referenceFile, ...t.versions.map((v) => v.file)])
    .find((f) => f?.revision === revision);
  if (!file) throw new Error('找不到可访问的文件。');
  return file;
}
function activeMember(board: TeamBoard, id: string): boolean {
  return board.members.some((m) => m.id === id && !m.revoked);
}
function incomingView(value: unknown): TeamView | null {
  if (value === null) return null;
  return z
    .object({
      board: boardSchema,
      actor: z.string().uuid(),
      film: filmSnapshotSchema,
      received: z.array(z.number()),
      missing: z.array(z.string()),
      total: z.number(),
      online: z.boolean(),
    })
    .parse(value);
}
const codeOf = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : undefined;

async function identity(home: string): Promise<string> {
  const path = join(home, 'identity');
  try {
    await writeFile(path, randomUUID(), { flag: 'wx' });
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') throw error;
  }
  return z
    .string()
    .uuid()
    .parse(await readFile(path, 'utf8'));
}

async function local(call: ProjectCall<TeamRequest>): Promise<Local> {
  const {
    db,
    project,
    request: { sessionId, workId, projectId },
  } = call;
  if (sessionId !== project.sessionId) throw new Error('项目已切换，请刷新。');
  const row = db
    .prepare('SELECT title FROM t_story WHERE project_id=? AND id=? AND deleted_at IS NULL')
    .get(projectId, workId) as { title: string } | undefined;
  if (!row) throw new Error('未找到当前作品。');
  const short = db
    .prepare(
      "SELECT 1 FROM t_work_link WHERE project_id=? AND story_id=? AND category='SHORT_DRAMA'",
    )
    .get(projectId, workId);
  const home = join(app.getPath('userData'), 'team-film');
  await mkdir(home, { recursive: true });
  const path = join(
    home,
    createHash('sha256')
      .update(JSON.stringify([projectId, workId]))
      .digest('hex') + '.json',
  );
  const link = await readFile(path, 'utf8').then(
    (s) => linkSchema.parse(JSON.parse(s)),
    (error) => {
      if (codeOf(error) === 'ENOENT') return null;
      throw error;
    },
  );
  return {
    db,
    projectId,
    workId,
    projectRoot: project.projectRoot,
    home,
    sessionId,
    actor: await identity(home),
    title: row.title,
    short: Boolean(short),
    link,
    path,
  };
}
type Local = Pick<ProjectCall<TeamRequest>, 'db'> &
  Pick<TeamRequest, 'projectId' | 'workId'> & {
    home: string;
    sessionId: string;
    projectRoot: string;
    actor: string;
    title: string;
    short: boolean;
    link: z.infer<typeof linkSchema> | null;
    path: string;
  };

function assertOriginal(ctx: Local, board: TeamBoard): void {
  if (
    ctx.actor === board.director &&
    (ctx.projectId !== board.projectId || ctx.workId !== board.workId)
  )
    throw new Error('主创请从创建团队的原作品重新连接。');
}

type LocalBoard = Local & { folder: string };
type Pending = { id: string; name: string; address: string; last: number };
type Result = { message?: string; cancelled?: boolean };

async function chooseSource(cmd: TeamCommand): Promise<string | null | undefined> {
  if (
    cmd.kind !== 'edit' ||
    !(cmd.action.type === 'submit' || (cmd.action.type === 'assign' && cmd.action.reference))
  )
    return undefined;
  return (
    (await dialog.showOpenDialog({ title: '选择要提交的文件', properties: ['openFile'] }))
      .filePaths[0] ?? null
  );
}

function fileInfo(
  view: TeamView,
  cmd: Extract<TeamCommand, { kind: 'asset' | 'save' }>,
): Pick<TeamFile, 'name' | 'size' | 'sha256'> {
  const item =
    cmd.kind === 'save'
      ? allowedFile(view.board, cmd.revision)
      : view.film?.assets.find((a) => a.id === cmd.assetId);
  if (!item) throw new Error('文件不存在或已更新。');
  checkName(item.name);
  return item;
}
const wire = z.union([
  z.object({ kind: z.literal('sync'), name: z.string().trim().min(1).max(50) }),
  teamCommandSchema,
]);

class TeamService {
  private paused = new Set<string>();
  private nets = new Map<string, TeamNetwork>();
  private rooms = new Map<string, { content: TeamContent; pending: Map<string, Pending> }>();
  constructor(
    private deps: ProjectScopedDeps,
    private loopback: boolean,
  ) {}
  close(): void {
    for (const net of this.nets.values()) net.close();
    this.nets.clear();
    this.rooms.clear();
  }
  private net(ctx: Pick<Local, 'home'>): TeamNetwork {
    let net = this.nets.get(ctx.home);
    if (!net) {
      net = new TeamNetwork(this.loopback);
      this.nets.set(ctx.home, net);
    }
    return net;
  }
  private room(id: string): { content: TeamContent; pending: Map<string, Pending> } {
    let room = this.rooms.get(id);
    if (!room) {
      room = { content: new TeamContent(), pending: new Map() };
      this.rooms.set(id, room);
    }
    for (const [key, item] of room.pending)
      if (item.last < Date.now() - 45000) room.pending.delete(key);
    return room;
  }
  private active(ctx: Local): boolean {
    const project = this.deps.getActiveProject();
    return (
      !!project &&
      !project.readOnly &&
      project.projectId === ctx.projectId &&
      project.sessionId === ctx.sessionId &&
      ctx.db.open
    );
  }
  private async base(ctx: Local): Promise<{ host: LocalBoard; board: TeamBoard; online: boolean }> {
    if (!ctx.link || !('folder' in ctx.link)) throw new Error('请先创建团队。');
    const board = await readBoard(ctx.link.folder);
    if (board.id !== ctx.link.id || !activeMember(board, ctx.actor))
      throw new Error('团队已更换或权限已撤回。');
    assertOriginal(ctx, board);
    return { host: { ...ctx, folder: ctx.link.folder }, board, online: !!ctx.link.online };
  }
  private async view(
    ctx: LocalBoard,
    board: TeamBoard,
    actor: string,
    online: boolean,
  ): Promise<TeamView> {
    const host = ctx.actor === board.director;
    const owner = actor === board.director;
    const room = this.room(board.id);
    return {
      actor,
      board: visible(board, actor),
      online,
      ...(owner ? { folder: ctx.folder, pending: [...room.pending.values()] } : {}),
      ...(host ? await checkFilm(ctx, board) : { received: [], missing: [], total: 0 }),
      ...(host ? { film: room.content.snapshot(ctx, board, actor) } : {}),
    };
  }
  async lobby(ctx: Pick<Local, 'home' | 'link'>): Promise<TeamLobby> {
    const net = this.net(ctx);
    await net.listen();
    return {
      rooms: net.list(),
      waiting: ctx.link && 'peer' in ctx.link ? ctx.link.peer.title : undefined,
    };
  }
  async read(ctx: Local): Promise<TeamView | null> {
    if (!ctx.link) return null;
    if ('peer' in ctx.link) return this.remote(ctx, ctx.link);
    const { host, board, online } = await this.base(ctx);
    if (online && !this.paused.has(board.id) && board.director === ctx.actor && this.active(ctx)) {
      try {
        await this.publish(host, board);
      } catch {
        return {
          ...(await this.view(host, board, ctx.actor, false)),
          offlineReason: '无法开启共享，请检查局域网连接或端口占用后重试。',
        };
      }
    }
    return this.view(host, board, ctx.actor, online && !this.paused.has(board.id));
  }
  private async remote(ctx: Local, link: Remote): Promise<TeamView | null> {
    const net = this.net(ctx);
    await net.listen();
    const peer = net.resolve(link.id, link.peer);
    const view = incomingView(await contact(peer, link.token, { kind: 'sync', name: link.name }));
    if (view && (view.board.id !== link.id || view.actor !== memberId(link.token)))
      throw new Error('连接身份不匹配。');
    return view;
  }
  private async publish(ctx: LocalBoard, board: TeamBoard): Promise<void> {
    const id = board.id;
    if (board.director !== ctx.actor || !this.active(ctx))
      throw new Error('请从主创项目开启协作。');
    const room = this.room(id);
    const name = board.members.find((m) => m.id === ctx.actor)?.name ?? '主创';
    const active = (): boolean =>
      !this.paused.has(id) && this.active(ctx) && this.rooms.get(id) === room;
    await this.net(ctx).share(
      ctx.home,
      { id, name, title: board.title },
      async ({ token, input, body, fileName, address }) => {
        const cmd = wire.parse(input);
        const actor = memberId(token);
        const latest = await readBoard(ctx.folder);
        if (latest.id !== id || !active() || actor === latest.director)
          throw new Error('团队已离线。');
        const member = latest.members.find((m) => m.id === actor);
        if (member?.revoked) throw new Error('主创已拒绝或撤回权限。');
        if (!member?.full) {
          if (cmd.kind !== 'sync') throw new Error('请等待主创批准。');
          this.room(id);
          if (room.pending.size >= 50 && !room.pending.has(actor))
            throw new Error('申请人数已达上限。');
          room.pending.set(actor, { id: actor, name: cmd.name, address, last: Date.now() });
          return { json: null };
        }
        if (cmd.kind === 'sync') return { json: await this.view(ctx, latest, actor, true) };
        if (
          !('boardId' in cmd) ||
          cmd.boardId !== id ||
          cmd.kind === 'join' ||
          cmd.kind === 'access' ||
          cmd.kind === 'share'
        )
          throw new Error('仅主创可以管理连接。');
        if (cmd.kind === 'asset' || cmd.kind === 'save') {
          if (cmd.kind === 'asset') {
            const asset = filmFiles(ctx).find((a) => a.id === cmd.assetId);
            if (!asset) throw new Error('该素材不属于当前影片。');
            return {
              path: resolveProjectAssetFile(ctx.db, ctx.projectId, ctx.projectRoot, asset.id, null),
            };
          }
          const file = allowedFile(visible(latest, actor), cmd.revision);
          const path = join(await revisionDir(ctx.folder, file.revision), 'file');
          if (!(await lstat(path)).isFile()) throw new Error('文件无效。');
          return { path };
        }
        let dir: string | undefined;
        try {
          let source: string | undefined;
          if (fileName) {
            if (
              cmd.kind !== 'edit' ||
              !(
                cmd.action.type === 'submit' ||
                (cmd.action.type === 'assign' && cmd.action.reference)
              )
            )
              throw new Error('不支持该文件。');
            checkName(fileName);
            const size = Number(body.headers['content-length']);
            if (
              !Number.isSafeInteger(size) ||
              size < 1 ||
              size > 32 * 1024 ** 3 ||
              body.headers['transfer-encoding']
            )
              throw new Error('文件大小无效或大于 32 GB。');
            dir = await mkdtemp(join(ctx.home, 'upload-'));
            source = join(dir, fileName);
            await pipeline(body, createWriteStream(source, { flags: 'wx' }));
          }
          return {
            json: await queueProjectMutation(ctx.projectId, async () => {
              const current = await readBoard(ctx.folder);
              if (
                !active() ||
                current.id !== id ||
                !current.members.some((m) => m.id === actor && m.full && !m.revoked)
              )
                throw new Error('协作已停止。');
              return execute(ctx, current, actor, cmd, room.content, source);
            }),
          };
        } finally {
          if (dir) await rm(dir, { recursive: true, force: true });
        }
      },
      active,
    );
  }
  async run(ctx: Local, cmd: TeamCommand): Promise<Result> {
    const { link, actor, workId, projectId, title } = ctx;
    if (!this.active(ctx)) throw new Error('项目已切换，请刷新。');
    const net = this.net(ctx);
    if (cmd.kind === 'disconnect') {
      if (link && 'folder' in link && link.online) throw new Error('请先暂停共享。');
      await rm(ctx.path, { force: true });
      return {};
    }
    if (cmd.kind === 'create' || cmd.kind === 'join') {
      if (link) throw new Error('请先断开当前连接。');
      if (cmd.kind === 'create') {
        if (ctx.short) throw new Error('请从电影台作品创建团队。');
        const folder = join(ctx.home, 'film-' + randomUUID());
        const board = await createBoard(folder, actor, cmd.name, { workId, projectId, title });
        const info = { folder, id: board.id, online: true };
        await writeFile(ctx.path, JSON.stringify(info), { flag: 'wx' });
        await this.publish({ ...ctx, link: info, folder }, board);
        return { message: '已开启局域网协作，等待队员申请。' };
      }
      const peer = net.resolve(cmd.boardId);
      const info = { peer, id: peer.id, token: randomBytes(32).toString('hex'), name: cmd.name };
      await this.remote(ctx, info);
      await writeFile(ctx.path, JSON.stringify(info), { flag: 'wx', mode: 0o600 });
      return { message: '申请已发出，等待主创批准。' };
    }
    if (!link || cmd.boardId !== link.id) throw new Error('影片已切换。');
    const source = await chooseSource(cmd);
    if (source === null) return { cancelled: true };
    if (!this.active(ctx)) throw new Error('项目已切换，请重新选择文件。');
    if (cmd.kind === 'asset' || cmd.kind === 'save') {
      const view = await this.read(ctx);
      if (!view) throw new Error('请先加入团队。');
      const file = fileInfo(view, cmd);
      const dest = (
        await dialog.showSaveDialog({ title: '另存文件，请使用新文件名', defaultPath: file.name })
      ).filePath;
      if (!dest) return { cancelled: true };
      if (!this.active(ctx)) throw new Error('项目已切换，请重新选择文件。');
      if (extname(dest).toLowerCase() !== extname(file.name).toLowerCase())
        throw new Error('请保留文件扩展名。');
      if ('peer' in link)
        await contact(net.resolve(link.id, link.peer), link.token, cmd, undefined, {
          dest,
          ...file,
        });
      else if (cmd.kind === 'save')
        await copyDelivery(link.folder, allowedFile(view.board, cmd.revision), dest);
      else {
        const path = resolveProjectAssetFile(ctx.db, projectId, ctx.projectRoot, cmd.assetId, null);
        const copy = await streamFile(path, dest);
        if (copy.sha256 !== file.sha256) {
          await rm(dest, { force: true });
          throw new Error('素材已更改，请刷新。');
        }
      }
      shell.showItemInFolder(dest);
      return { message: '已校验并保存文件。' };
    }
    if ('peer' in link) {
      await net.listen();
      const result = await contact(net.resolve(link.id, link.peer), link.token, cmd, source);
      return z.object({ message: z.string().optional() }).parse(result);
    }
    const { host, board } = await this.base(ctx);
    const room = this.room(board.id);
    if (cmd.kind === 'share') {
      if (actor !== board.director) throw new Error('仅主创可开启协作。');
      const stop = (): void => {
        this.paused.add(board.id);
        net.hide(board.id);
        this.rooms.delete(board.id);
        if (ctx.db.open) room.content.clear(ctx.db, board.id);
      };
      if (cmd.enabled) {
        this.paused.delete(board.id);
        try {
          await this.publish(host, board);
        } catch (error) {
          stop();
          throw error;
        }
      } else stop();
      const temp = ctx.path + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(temp, JSON.stringify({ ...link, online: cmd.enabled }), {
          flag: 'wx',
          mode: 0o600,
        });
        await rename(temp, ctx.path);
      } catch (error) {
        if (cmd.enabled) stop();
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
      }
      return {};
    }
    if (cmd.kind === 'access') {
      if (actor !== board.director) throw new Error('仅主创可以管理成员。');
      const person =
        room.pending.get(cmd.actor) ??
        (!cmd.allow && board.members.find((m) => m.id === cmd.actor && !m.revoked));
      if (!person) throw new Error('申请已过期。');
      await updateBoard(host.folder, board.id, actor, {
        type: 'access',
        actor: cmd.actor,
        name: person.name,
        allow: cmd.allow,
      });
      if (!cmd.allow) {
        net.cancel(board.id, cmd.actor);
        room.content.clear(ctx.db, board.id, cmd.actor);
      }
      room.pending.delete(cmd.actor);
      return {};
    }
    if (actor !== board.director && cmd.kind !== 'edit')
      throw new Error('请通过局域网申请加入团队。');
    return execute(host, board, actor, cmd, room.content, source);
  }
}
async function execute(
  ctx: LocalBoard,
  board: TeamBoard,
  actor: string,
  cmd: TeamCommand,
  content: TeamContent,
  source?: string,
): Promise<Result> {
  const { db, projectId, workId, folder, projectRoot } = ctx;
  if (cmd.kind === 'lock' || cmd.kind === 'write') {
    const documentId = content.edit(ctx, actor, cmd);
    if (cmd.kind === 'write') {
      for (const win of BrowserWindow.getAllWindows())
        if (!win.isDestroyed())
          win.webContents.send('hairuibo:agent:writing-changed', {
            projectId,
            storyId: workId,
            documentId,
          });
    }
    return {};
  }
  if (cmd.kind === 'edit') {
    const action = cmd.action;
    if (action.type === 'join') throw new Error('请通过加入团队入口连接。');
    if (
      action.type === 'assign' &&
      action.stage === '场次成片' &&
      !previewConcatSceneVideos(db, projectId, workId).scenes.some(
        (s) => s.sceneId === action.sceneId,
      )
    )
      throw new Error('请先在主项目大纲中建立并选择正式分场。');
    await updateBoard(folder, board.id, actor, action, source);
    return { message: '已同步影片' };
  }
  if (cmd.kind !== 'receive' && cmd.kind !== 'export') throw new Error('不支持该操作。');
  if (cmd.kind === 'receive') {
    await receiveScene({ ...ctx, folder }, board, cmd.taskId, cmd.expected);
    return { message: '已收片并设为该场当前采用版本，旧版仍保留。' };
  }
  const userDataPath = app.getPath('userData');
  let customFfmpegPath: string | undefined;
  if (!resolveFfmpegRuntime({ userDataPath }).found) {
    const binary = await readFile(join(userDataPath, 'tela-runtime', 'config.json'), 'utf8')
      .then(
        (raw) => z.object({ localBinaryPath: z.string() }).parse(JSON.parse(raw)).localBinaryPath,
      )
      .catch(() => '');
    if (binary) customFfmpegPath = localTelaMedia(userDataPath, binary, 'ffmpeg') ?? undefined;
  }
  await checkFilm({ ...ctx, folder }, board, true);
  const out = await concatSceneVideosToFilmMp4(
    db,
    projectId,
    projectRoot,
    workId,
    { title: ctx.title + '_团队全片' },
    { userDataPath, customFfmpegPath },
  );
  if (actor === board.director) shell.showItemInFolder(join(projectRoot, out.storagePath));
  return { message: '已按主项目顺序拼接 ' + out.sceneCount + ' 场，保存至 ' + out.storagePath };
}

async function report<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    if (error instanceof HairuiboError) throw error;
    const code = codeOf(error);
    if (['ECONNRESET', 'ECONNREFUSED', 'EHOSTUNREACH', 'ETIMEDOUT'].includes(String(code)))
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
        '主创暂时离线，正在等待重连。',
      );
    const message =
      code === 'EEXIST'
        ? '目标已存在，请使用新文件名。'
        : code === 'ENOSPC'
          ? '存储空间不足。'
          : code
            ? '无法访问文件，请检查共享目录、文件和读写权限。'
            : error instanceof Error &&
                !(error instanceof z.ZodError) &&
                /^[\u4e00-\u9fff]/.test(error.message)
              ? error.message
              : '请检查输入内容与共享目录的记录格式。';
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, message);
  }
}

export function registerTeamHandlers(
  deps = defaultProjectScopedDeps(),
  loopback = process.env['HAIRUIBO_TEAM_TEST_LOOPBACK'] === '1',
): () => void {
  const api = createProjectScopedRegistrar(deps);
  const service = new TeamService(deps, loopback);
  const required = { sessionId: str(255), workId: str(255) };
  api.handle(
    'hairuibo:team:lobby',
    { required: { sessionId: str(255) }, optional: { workId: str(255) } },
    { write: false },
    (call: ProjectCall<TeamRequest>) =>
      report(async () => {
        if (call.request.sessionId !== call.project.sessionId)
          throw new Error('项目已切换，请刷新。');
        return service.lobby(
          call.request.workId
            ? await local(call)
            : { home: join(app.getPath('userData'), 'team-film'), link: null },
        );
      }),
  );
  api.handle(
    'hairuibo:team:resume',
    { required: { sessionId: str(255) } },
    { write: false },
    async (call: ProjectCall<Omit<TeamRequest, 'workId'>>) => {
      if (call.project.readOnly || call.request.sessionId !== call.project.sessionId) return;
      const works = call.db
        .prepare('SELECT id FROM t_story WHERE project_id=? AND deleted_at IS NULL')
        .all(call.project.projectId) as { id: string }[];
      for (const { id } of works) {
        const ctx = await local({ ...call, request: { ...call.request, workId: id } });
        if (ctx.link && 'folder' in ctx.link && ctx.link.online)
          await service.read(ctx).catch(() => undefined);
      }
    },
  );
  api.handle(
    'hairuibo:team:read',
    { required },
    { write: false },
    (call: ProjectCall<TeamRequest>) => report(async () => service.read(await local(call))),
  );
  api.handle(
    'hairuibo:team:run',
    { required: { ...required, command: obj } },
    { write: true },
    (call: ProjectCall<TeamRequest & { command: unknown }>) =>
      report(async () =>
        service.run(await local(call), teamCommandSchema.parse(call.request.command)),
      ),
  );
  return () => {
    service.close();
    api.dispose();
  };
}
