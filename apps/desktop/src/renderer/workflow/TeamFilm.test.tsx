// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeamTask, TeamView } from '../../shared/team';
import { TeamFilm } from './TeamFilm';

const request = { projectId: 'proj', sessionId: 'session', workId: 'movie' };
const props = { request, active: true, readOnly: false, work: { title: '本机作品', scenes: [] } };
const task: TeamTask = {
  id: 'task',
  owner: 'editor',
  title: '配乐交稿',
  stage: '声音',
  scope: '全片',
  status: 'working',
  revision: 1,
  brief: '钢琴',
  versions: [],
  comments: [],
};
const view: TeamView = {
  board: {
    format: 'harrybot-film-1',
    id: 'team',
    director: 'dir',
    revision: 3,
    projectId: 'p',
    workId: 'w',
    title: '春日',
    members: [
      { id: 'dir', name: '主创甲' },
      { id: 'editor', name: '剪辑乙' },
    ],
    tasks: [task],
  },
  actor: 'editor',
  folder: 'share',
  total: 0,
  received: [],
  missing: [],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('lets members submit their own task and clears team details on work changes', async () => {
  const run = vi.fn().mockResolvedValue({});
  vi.stubGlobal('hairuiboTeam', {
    lobby: async () => ({ rooms: [] }),
    read: vi.fn(async (r) => (r.workId === 'movie' ? view : null)),
    run,
  });
  const { rerender } = render(<TeamFilm {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '选择文件并交稿' }));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith({
      ...request,
      command: {
        kind: 'edit',
        boardId: 'team',
        action: { type: 'submit', taskId: 'task', expected: 1, text: '' },
      },
    }),
  );
  expect(screen.queryByText('新建任务')).toBeNull();
  rerender(<TeamFilm {...props} request={{ ...request, workId: 'new' }} />);
  expect(screen.queryByText('钢琴')).toBeNull();
  expect(await screen.findByText('加入团队')).toBeTruthy();
});
it('reviews the exact displayed version and blocks export for missing scenes', async () => {
  const run = vi.fn().mockResolvedValue({});
  const review = {
    ...task,
    status: 'review',
    revision: 4,
    versions: [
      {
        author: 'editor',
        time: 100,
        text: '第一稿',
        file: { revision: 5, name: '音乐.wav', size: 10, sha256: 'a'.repeat(64) },
      },
    ],
  };
  vi.stubGlobal('hairuiboTeam', {
    read: async () => ({
      ...view,
      actor: 'dir',
      total: 1,
      missing: ['第一场'],
      board: { ...view.board, tasks: [review] },
    }),
    run,
  });
  render(<TeamFilm {...props} />);
  expect(
    (await screen.findByRole('button', { name: '导出全片 MP4' })).hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.getByRole('button', { name: '退回修改' }).hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText('审核意见'), { target: { value: '前奏缩短' } });
  fireEvent.click(screen.getByRole('button', { name: '退回修改' }));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith({
      ...request,
      command: {
        kind: 'edit',
        boardId: 'team',
        action: { type: 'review', taskId: 'task', expected: 4, text: '前奏缩短', accept: false },
      },
    }),
  );
});
it('keeps the open task and unsent notes when another task arrives', async () => {
  let data = view;
  vi.stubGlobal('hairuiboTeam', { read: async () => data });
  render(<TeamFilm {...props} />);
  fireEvent.change(await screen.findByLabelText('交稿说明'), { target: { value: '正在整理' } });
  data = {
    ...view,
    board: { ...view.board, tasks: [task, { ...task, id: 'next', title: '新派工' }] },
  };
  fireEvent.click(screen.getByText('刷新'));
  await screen.findAllByText('新派工');
  expect(screen.getByDisplayValue('正在整理')).toBeTruthy();
});
it('offers only outline scenes for a final scene delivery', async () => {
  vi.stubGlobal('hairuiboTeam', { read: async () => ({ ...view, actor: 'dir' }) });
  const scenes = [
    { id: 'doc', title: '未关联标题', script: 'unlinked', segments: [] },
    { id: 'real', title: '正式分场', script: 'saved', segments: [] },
  ];
  render(<TeamFilm {...props} work={{ title: '本机', scenes }} />);
  fireEvent.click(await screen.findByText('新建任务'));
  fireEvent.change(screen.getByLabelText('工种'), { target: { value: '场次成片' } });
  expect(screen.queryByRole('option', { name: /未关联标题/ })).toBeNull();
  expect(screen.getByRole('option', { name: '1 · 正式分场' })).toBeTruthy();
});
it('creates a task for an existing shot with a member and a reference file', async () => {
  const run = vi.fn().mockResolvedValue({});
  vi.stubGlobal('hairuiboTeam', { read: async () => ({ ...view, actor: 'dir' }), run });
  const scene = {
    id: 'scene',
    title: '雪山',
    segments: [{ id: 'seg', order: 1, setups: [{ shotId: 'shot', order: 1, label: '近景' }] }],
  };
  render(<TeamFilm {...props} work={{ title: '本机', scenes: [scene] }} />);
  fireEvent.click(await screen.findByRole('button', { name: '新建任务' }));
  fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '主角造型' } });
  fireEvent.change(screen.getByLabelText('负责人'), { target: { value: 'editor' } });
  fireEvent.change(screen.getByLabelText('场次'), { target: { value: 'scene' } });
  fireEvent.change(screen.getByLabelText('镜头'), { target: { value: 'shot' } });
  fireEvent.click(screen.getByLabelText('附参考文件'));
  fireEvent.click(screen.getByRole('button', { name: '派发任务' }));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        command: expect.objectContaining({
          action: expect.objectContaining({
            type: 'assign',
            sceneId: 'scene',
            shotId: 'shot',
            title: '主角造型',
            owner: 'editor',
            reference: true,
          }),
        }),
      }),
    ),
  );
});
it('lists films for a new project and creates a local link only after a join request', async () => {
  const createWork = vi.fn().mockResolvedValue({ storyId: 'created' });
  const run = vi.fn().mockResolvedValue({});
  const lobby = vi.fn().mockResolvedValue({ rooms: [{ id: 'room', title: '海风', name: '阿青' }] });
  const onLinked = vi.fn();
  vi.stubGlobal('hairuiboAPI', { createWork });
  vi.stubGlobal('hairuiboTeam', { run, lobby });
  render(<TeamFilm {...props} request={{ ...request, workId: '' }} onLinked={onLinked} />);
  fireEvent.change(await screen.findByLabelText('你的署名'), { target: { value: '小夏' } });
  expect(lobby).toHaveBeenCalledWith({ projectId: 'proj', sessionId: 'session' });
  expect(createWork).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('申请加入'));
  await waitFor(() => expect(onLinked).toHaveBeenCalledWith('created'));
  expect(run).toHaveBeenCalledWith({
    ...request,
    workId: 'created',
    command: { kind: 'join', boardId: 'room', name: '小夏' },
  });
});
it('joins the discovered movie without asking for a directory', async () => {
  const run = vi.fn().mockResolvedValue({});
  vi.stubGlobal('hairuiboTeam', {
    read: async () => null,
    lobby: async () => ({ rooms: [{ id: 'room1', title: '海风', name: '阿青' }] }),
    run,
  });
  render(<TeamFilm {...props} />);
  fireEvent.change(await screen.findByLabelText('你的署名'), { target: { value: '小夏' } });
  fireEvent.click(screen.getByText('申请加入'));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith({
      ...request,
      command: { kind: 'join', boardId: 'room1', name: '小夏' },
    }),
  );
});
it('shows remote scenes, editing locks and the member history in the team view', async () => {
  const board = {
    ...view.board,
    members: [view.board.members[0], { ...view.board.members[1], full: true }],
  };
  const film = {
    scenes: [{ id: 'remote', title: '海边', script: 'saved', segments: [] }],
    history: [],
    assets: [],
    people: [],
    materials: [],
    entries: [{ key: 'a', text: '旧内容', group: '故事', label: '简介', version: 'v' }],
    locks: [{ key: 'a', actor: 'dir' }],
  };
  vi.stubGlobal('hairuiboTeam', { read: async () => ({ ...view, board, film }) });
  render(<TeamFilm {...props} />);
  await screen.findByText(/海边/);
  fireEvent.click(screen.getByText('已有创作'));
  expect(screen.getByText('主创甲 编辑中').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('提交记录'));
  expect(screen.getByText(/我的提交/)).toBeTruthy();
  fireEvent.click(screen.getByText('新建任务'));
  expect(screen.getByRole('option', { name: /海边/ })).toBeTruthy();
});
