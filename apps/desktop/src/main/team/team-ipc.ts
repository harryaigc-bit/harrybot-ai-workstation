import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { app, dialog, shell } from 'electron';
import { z } from 'zod';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  teamCommandSchema,
  type TeamBoard,
  type TeamRequest,
  type TeamView,
} from '../../shared/team';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectCall,
} from '../ipc/project-scoped-ipc';
import { str, obj } from '../ipc/request-schema';
import {
  concatSceneVideosToFilmMp4,
  previewConcatSceneVideos,
} from '../post-production/di-render-pipeline';
import { checkFilm, receiveScene } from './team-delivery';
import { resolveFfmpegRuntime } from '../post-production/ffmpeg-runtime';
import { localTelaMedia } from '../tela/tela-local-install';
import { createBoard, readBoard, updateBoard, copyDelivery } from './team-store';

const linkSchema = z.object({ folder: z.string().min(1), id: z.string().uuid() });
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
    actor: await identity(home),
    title: row.title,
    short: Boolean(short),
    link,
    path,
  };
}
type Local = Pick<ProjectCall<TeamRequest>, 'db'> &
  Pick<TeamRequest, 'projectId' | 'workId'> & {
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

async function connected(
  ctx: Local,
  expected?: string,
): Promise<{ board: TeamBoard; folder: string }> {
  if (!ctx.link) throw new Error('请先连接团队。');
  const { folder, id } = ctx.link;
  const board = await readBoard(folder);
  if (
    board.id !== id ||
    (expected && expected !== id) ||
    !board.members.some((m) => m.id === ctx.actor)
  )
    throw new Error('共享目录或身份已改变，请断开后重新加入。');
  assertOriginal(ctx, board);
  return { board, folder };
}

async function read(call: ProjectCall<TeamRequest>): Promise<TeamView | null> {
  const ctx = await local(call);
  if (!ctx.link) return null;
  const { board, folder } = await connected(ctx);
  const status =
    ctx.actor === board.director
      ? await checkFilm({ ...ctx, folder }, board)
      : { received: [], missing: [], total: 0 };
  return { actor: ctx.actor, folder, board, ...status };
}

async function run(
  call: ProjectCall<TeamRequest & { command: unknown }>,
): Promise<{ cancelled?: boolean; message?: string }> {
  const cmd = teamCommandSchema.parse(call.request.command);
  const ctx = await local(call);
  const { db, projectId, workId, projectRoot, actor } = ctx;
  if (cmd.kind === 'disconnect') {
    await rm(ctx.path, { force: true });
    return {};
  }
  if (cmd.kind === 'create' || cmd.kind === 'join') {
    if (ctx.link) throw new Error('请先断开当前团队。');
    if (cmd.kind === 'create' && ctx.short) throw new Error('请在电影台作品创建团队影片。');
    const selected = (
      await dialog.showOpenDialog({
        title: cmd.kind === 'create' ? '选择共享位置，将新建影片子目录' : '选择主创发来的影片目录',
        properties: ['openDirectory'],
      })
    ).filePaths[0];
    if (!selected) return { cancelled: true };
    const folder =
      cmd.kind === 'create'
        ? join(
            selected,
            'Film-' +
              ctx.title.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').slice(0, 50) +
              '-' +
              randomUUID().slice(0, 8),
          )
        : selected;
    const board =
      cmd.kind === 'create'
        ? await createBoard(folder, actor, cmd.name, { projectId, workId, title: ctx.title })
        : await readBoard(folder);
    assertOriginal(ctx, board);
    if (!board.members.some((m) => m.id === actor))
      await updateBoard(folder, board.id, actor, { type: 'join', name: cmd.name });
    await writeFile(ctx.path, JSON.stringify({ folder, id: board.id }), { flag: 'wx' });
    return {};
  }
  const { board, folder } = await connected(ctx, cmd.boardId);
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
    let source: string | undefined;
    if (action.type === 'submit' || (action.type === 'assign' && action.reference)) {
      source = (
        await dialog.showOpenDialog({
          title: action.type === 'submit' ? '选择交付文件，多文件请打包为 ZIP' : '选择任务参考文件',
          properties: ['openFile'],
        })
      ).filePaths[0];
      if (!source) return { cancelled: true };
    }
    await updateBoard(folder, board.id, actor, action, source);
    return { message: action.type === 'submit' ? '已提交审核' : '已同步到共享目录' };
  }
  if (cmd.kind === 'save') {
    const file = board.tasks
      .flatMap((t) => [t.referenceFile, ...t.versions.map((v) => v.file)])
      .find((f) => f?.revision === cmd.revision);
    if (!file) throw new Error('找不到交付文件。');
    const result = await dialog.showSaveDialog({
      title: '另存文件，请使用新文件名',
      defaultPath: file.name,
    });
    if (!result.filePath) return { cancelled: true };
    if (extname(result.filePath).toLowerCase() !== extname(file.name).toLowerCase())
      throw new Error('请保留原文件扩展名。');
    await copyDelivery(folder, file, result.filePath);
    shell.showItemInFolder(result.filePath);
    return { message: '已校验并保存文件' };
  }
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
  shell.showItemInFolder(join(projectRoot, out.storagePath));
  return { message: '已按主项目顺序拼接 ' + out.sceneCount + ' 场，保存至 ' + out.storagePath };
}

async function report<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    if (error instanceof HairuiboError) throw error;
    const code = codeOf(error);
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

export function registerTeamHandlers(deps = defaultProjectScopedDeps()): () => void {
  const api = createProjectScopedRegistrar(deps);
  const required = { sessionId: str(255), workId: str(255) };
  api.handle(
    'hairuibo:team:read',
    { required },
    { write: false },
    (call: ProjectCall<TeamRequest>) => report(() => read(call)),
  );
  api.handle(
    'hairuibo:team:run',
    { required: { ...required, command: obj } },
    { write: true },
    (call: ProjectCall<TeamRequest & { command: unknown }>) => report(() => run(call)),
  );
  return api.dispose;
}
