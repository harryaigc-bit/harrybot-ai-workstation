import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  actionSchema,
  boardSchema,
  type TeamAction,
  type TeamBoard,
  type TeamFile,
} from '../../shared/team';

const maxBoardBytes = 32 * 1024 * 1024;
const extensions = new Set(
  'txt md pdf doc docx xls xlsx csv json srt vtt ass fountain fdx png jpg jpeg webp tif tiff psd exr gif svg wav mp3 m4a flac aac ogg mp4 mov mkv webm avi mxf blender blend fbx glb gltf obj zip 7z otio fcpxml xml prproj drp'.split(
    ' ',
  ),
);
export function checkName(name: string): void {
  if (
    name.length > 255 ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/iu.test(name) ||
    /[\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    !extensions.has(extname(name).slice(1).toLowerCase()) ||
    /[\\/:*?"<>|\p{Cc}]/u.test(name)
  )
    throw new Error('不支持此文件名或格式，请改名或打包为 ZIP。');
}

export async function streamFile(
  source: string,
  dest: string,
): Promise<Pick<TeamFile, 'size' | 'sha256'>> {
  const info = await lstat(source);
  if (!info.isFile() || !info.size) throw new Error('请选择非空的普通文件。');
  const output = await open(dest, 'wx');
  try {
    const hash = createHash('sha256');
    const input = createReadStream(source);
    input.on('data', (chunk) => hash.update(chunk));
    await pipeline(input, output.createWriteStream());
    if (input.bytesRead !== info.size) throw new Error('文件在传输时发生变化，请重新提交。');
    return { size: info.size, sha256: hash.digest('hex') };
  } catch (error) {
    await output.close().catch(() => {});
    await rm(dest, { force: true }).catch(() => {});
    throw error;
  }
}

export async function revisionDir(root: string, revision: number): Promise<string> {
  const dir = join(root, String(revision));
  if (!(await lstat(dir)).isDirectory()) throw new Error('共享目录版本无效。');
  return dir;
}

export async function copyDelivery(root: string, file: TeamFile, dest: string): Promise<void> {
  checkName(file.name);
  const dir = await revisionDir(root, file.revision);
  const copy = await streamFile(join(dir, 'file'), dest);
  if (copy.sha256 !== file.sha256 || copy.size !== file.size) {
    await rm(dest, { force: true });
    throw new Error('文件校验失败，请联系提交人重新交付。');
  }
}

export async function readBoard(root: string): Promise<TeamBoard> {
  const names = await readdir(root);
  const rev = names.reduce(
    (last, n) => (/^[1-9]\d{0,14}$/.test(n) ? Math.max(last, Number(n)) : last),
    0,
  );
  if (!rev) throw new Error('请选择主创创建的影片文件夹。');
  const path = join(await revisionDir(root, rev), 'board.json');
  const info = await lstat(path);
  if (!info.isFile() || info.size > maxBoardBytes) throw new Error('协作记录异常。');
  const result = boardSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
  if (!result.success || result.data.revision !== rev)
    throw new Error('协作记录损坏或版本不兼容。');
  return result.data;
}

async function publish(root: string, tmp: string, board: TeamBoard): Promise<boolean> {
  const data = JSON.stringify(boardSchema.parse(board));
  if (Buffer.byteLength(data) > maxBoardBytes) throw new Error('制片记录已达容量上限。');
  await writeFile(join(tmp, 'board.json'), data);
  // A nonempty directory cannot be replaced by another rename on SMB, NTFS or POSIX.
  const target = join(root, String(board.revision));
  try {
    await rename(tmp, target);
    return true;
  } catch (error) {
    if (
      await lstat(target).then(
        (s) => s.isDirectory(),
        () => false,
      )
    )
      return false;
    throw error;
  }
}

export async function createBoard(
  root: string,
  director: string,
  name: string,
  film: Pick<TeamBoard, 'projectId' | 'workId' | 'title'>,
): Promise<TeamBoard> {
  await mkdir(root, { recursive: true });
  if ((await readdir(root)).length) throw new Error('请使用空目录创建影片。');
  const tmp = await mkdtemp(join(root, '.creating-'));
  try {
    const board = boardSchema.parse({
      ...film,
      format: 'harrybot-film-1',
      director,
      id: randomUUID(),
      revision: 1,
      members: [{ id: director, name }],
      tasks: [],
    });
    if (!(await publish(root, tmp, board))) throw new Error('影片已存在。');
    return board;
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

type Access = { type: 'access'; actor: string; name: string; allow: boolean };
function apply(
  board: TeamBoard,
  actor: string,
  action: TeamAction | Access,
  file?: TeamFile,
): void {
  if (action.type === 'access') {
    if (actor !== board.director || action.actor === actor) throw new Error('仅主创可管理成员。');
    const existing = board.members.find((m) => m.id === action.actor);
    if (
      action.allow &&
      board.members.some((m) => m.id !== action.actor && !m.revoked && m.name === action.name)
    )
      throw new Error('署名已被使用，请让成员更换署名。');
    if (existing) {
      existing.revoked = !action.allow;
      existing.full = action.allow;
    } else
      board.members.push({
        id: action.actor,
        name: action.name,
        full: action.allow,
        revoked: !action.allow,
      });
    return;
  }
  const director =
    actor === board.director || board.members.some((m) => m.id === actor && m.full && !m.revoked);
  const member = (id: string): boolean => board.members.some((m) => m.id === id && !m.revoked);
  if (action.type === 'join') {
    if (member(actor)) return;
    if (board.members.some((m) => m.name === action.name))
      throw new Error('此名字已被使用，请换一个。');
    board.members.push({ id: actor, name: action.name });
    return;
  }
  if (!member(actor)) throw new Error('请先加入团队。');
  if (['assign', 'reassign', 'review'].includes(action.type) && !director)
    throw new Error('仅主创可以派工和审核。');
  if ('owner' in action && !member(action.owner)) throw new Error('负责人不在本团队。');
  if (
    action.type === 'assign' ||
    action.type === 'start' ||
    action.type === 'submit' ||
    action.type === 'reassign'
  ) {
    const target =
      action.type === 'assign' ? action : board.tasks.find((t) => t.id === action.taskId);
    if (
      target &&
      target.sceneId &&
      board.tasks.some(
        (t) =>
          t !== target &&
          t.stage === target.stage &&
          t.sceneId === target.sceneId &&
          (!t.shotId || !target.shotId || t.shotId === target.shotId) &&
          t.owner !== (action.type === 'reassign' ? action.owner : target.owner) &&
          t.status !== 'accepted',
      )
    )
      throw new Error('这项分工已被其他成员锁定，可由主创改派。');
  }
  if (action.type === 'assign') {
    if (action.stage === '场次成片' && (!action.sceneId || action.shotId))
      throw new Error('场次成片请选择具体场次。');
    board.tasks.push({
      ...action,
      id: randomUUID(),
      revision: 0,
      status: 'assigned',
      versions: [],
      comments: [],
      referenceFile: file,
    });
    return;
  }
  const task = board.tasks.find((t) => t.id === action.taskId);
  if (!task) throw new Error('任务不存在。');
  if (action.type === 'comment') {
    task.comments.push({ author: actor, time: Date.now(), text: action.text });
    return;
  }
  if (task.revision !== action.expected) throw new Error('任务已更新，请刷新后再操作。');
  if (action.type === 'review') {
    const version = task.versions.at(-1);
    if (task.status !== 'review' || !version) throw new Error('没有待审版本。');
    if (!action.accept && !action.text) throw new Error('请填写退回原因。');
    task.status = action.accept ? 'accepted' : 'returned';
    Object.assign(version, {
      decision: task.status,
      feedback: action.text,
      reviewedAt: Date.now(),
    });
  } else {
    if (task.status === 'accepted' || task.status === 'review')
      throw new Error('已采用或待审任务不能修改。');
    if (action.type === 'reassign') {
      task.owner = action.owner;
      task.status = 'assigned';
    } else {
      if (task.owner !== actor) throw new Error('仅负责人可以提交。');
      if (action.type === 'start') task.status = 'working';
      else {
        if (!file || (task.stage === '场次成片' && extname(file.name).toLowerCase() !== '.mp4'))
          throw new Error('场次成片请提交 MP4 文件。');
        task.versions.push({ author: actor, time: Date.now(), text: action.text, file });
        task.status = 'review';
      }
    }
  }
  task.revision++;
}

export async function updateBoard(
  root: string,
  boardId: string,
  actor: string,
  input: TeamAction | Access,
  source?: string,
): Promise<TeamBoard> {
  const action = input.type === 'access' ? input : actionSchema.parse(input);
  const tmp = await mkdtemp(join(root, '.sending-'));
  try {
    let file: TeamFile | undefined;
    if (source) {
      checkName(basename(source));
      file = {
        name: basename(source),
        revision: 0,
        ...(await streamFile(source, join(tmp, 'file'))),
      };
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      const board = await readBoard(root);
      if (board.id !== boardId) throw new Error('共享目录的影片已更换，请重新加入。');
      board.revision++;
      if (file) file.revision = board.revision;
      apply(board, actor, action, file);
      if (await publish(root, tmp, board)) return board;
    }
    throw new Error('多人正在提交，请刷新后重试。');
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
