import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkName, createBoard, readBoard, updateBoard, copyDelivery } from './team-store';

it('accepts ordinary production files and rejects reserved or misleading names', () => {
  expect(() => checkName('场次一.mp4')).not.toThrow();
  for (const name of ['NUL.txt', 'con .mp4', 'LPT1.zip', 'foo\u202egnp.txt', 'dir/file.mp4'])
    expect(() => checkName(name)).toThrow();
});
const director = randomUUID();
const editor = randomUUID();
let root: string;
let file: string;
let boardId: string;
let taskId: string;
const assign = {
  type: 'assign',
  title: '第二场剪辑',
  stage: '剪辑',
  owner: editor,
  brief: '保留环境声',
  sceneId: 's2',
  scope: '第二场',
} as const;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'harry-team-'));
  file = join(root, '样片.mp4');
  boardId = (
    await createBoard(root, director, '导演', { projectId: 'p', workId: 'w', title: '海岸' })
  ).id;
  await writeFile(file, 'version 1');
  await updateBoard(root, boardId, editor, { type: 'join', name: '阿明' });
  taskId = (await updateBoard(root, boardId, director, assign)).tasks[0]!.id;
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it('preserves concurrent comments from separate clients and ignores unfinished publications', async () => {
  await Promise.all(
    [editor, director].map((actor) =>
      updateBoard(root, boardId, actor, { type: 'comment', taskId, text: actor }),
    ),
  );
  const board = await readBoard(root);
  expect(board.tasks[0]!.comments.map((c) => c.text).sort()).toEqual([editor, director].sort());
  expect(board.members).toHaveLength(2);
});
it('retains both versions across revision requests and refuses stale review', async () => {
  const first = { type: 'submit', taskId, expected: 0, text: '初稿' } as const;
  await updateBoard(root, boardId, editor, first, file);
  const approve = { type: 'review', taskId, expected: 1, accept: true, text: '' } as const;
  await expect(updateBoard(root, boardId, editor, approve)).rejects.toThrow('主创');
  await updateBoard(root, boardId, director, { ...approve, accept: false, text: '再短一点' });
  await writeFile(file, 'version 2');
  await updateBoard(root, boardId, editor, { ...first, expected: 2, text: '二稿' }, file);
  await expect(updateBoard(root, boardId, director, approve)).rejects.toThrow('更新');
  const board = await updateBoard(root, boardId, director, { ...approve, expected: 3 });
  const task = board.tasks[0]!;
  expect(task.status).toBe('accepted');
  expect(task.versions).toHaveLength(2);
  expect(task.versions[0]!.feedback).toBe('再短一点');
  const out = join(root, '下载.mp4');
  await copyDelivery(root, task.versions[0]!.file, out);
  expect(await readFile(out, 'utf8')).toBe('version 1');
  await expect(copyDelivery(root, task.versions[1]!.file, out)).rejects.toThrow();
  expect(await readFile(out, 'utf8')).toBe('version 1');
});
it('blocks impersonation, wrong boards and invalid transitions', async () => {
  await expect(updateBoard(root, boardId, editor, assign)).rejects.toThrow('主创');
  await expect(
    updateBoard(root, boardId, director, { type: 'submit', taskId, expected: 0, text: '' }, file),
  ).rejects.toThrow('负责人');
  await expect(updateBoard(root, randomUUID(), director, assign)).rejects.toThrow('影片');
  await expect(
    updateBoard(root, boardId, director, {
      type: 'review',
      taskId,
      expected: 0,
      text: '',
      accept: true,
    }),
  ).rejects.toThrow('待审');
});
it('rejects tampered files without leaving a partial local copy', async () => {
  const board = await updateBoard(
    root,
    boardId,
    editor,
    { type: 'submit', taskId, expected: 0, text: '' },
    file,
  );
  const delivery = board.tasks[0]!.versions[0]!.file;
  await writeFile(join(root, String(delivery.revision), 'file'), 'version X');
  const out = join(root, '本地.mp4');
  await expect(copyDelivery(root, delivery, out)).rejects.toThrow('校验');
  await expect(readFile(out)).rejects.toMatchObject({ code: 'ENOENT' });
});
