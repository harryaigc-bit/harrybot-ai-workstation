import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { StoryService } from '@hairuibo/story-engine';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';
import { ProjectRepository } from '@hairuibo/project-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import type { TeamApi } from '../../shared/team';
import { registerTeamHandlers } from './team-ipc';

const fake = vi.hoisted(() => ({ home: '', folder: '', output: '', handlers: new Map() }));
vi.mock('electron', () => ({
  app: { getPath: () => fake.home },
  shell: {
    showItemInFolder: (path: string) => {
      fake.output = path;
    },
  },
  dialog: { showOpenDialog: async () => ({ filePaths: [fake.folder] }) },
  ipcMain: {
    handle: (key: string, fn: unknown) => fake.handlers.set(key, fn),
    removeHandler: (key: string) => fake.handlers.delete(key),
  },
}));

it('connects two local profiles with different projects, restores their roles and fences stale sessions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'film-ipc-'));
  const db = new Database(':memory:');
  new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  const projectId = new ProjectRepository(db).create({
    name: '本机',
    type: 'MOVIE',
    storagePath: root,
  }).id;
  const work = (name: string) =>
    new WorkLinkService(db).createWithCategory(projectId, name, 'MOVIE').storyId;
  const primary = { projectId, sessionId: 'local', workId: work('电影') };
  const other = { ...primary, workId: work('工作副本') };
  let readOnly = false;
  const dispose = registerTeamHandlers({
    isTrustedSender: () => true,
    getProjectDb: () => db,
    getActiveProject: () => ({ ...primary, readOnly, projectRoot: root }),
  });
  const api: TeamApi = {
    read: (r) => fake.handlers.get('hairuibo:team:read')({}, r),
    run: (r) => fake.handlers.get('hairuibo:team:run')({}, r),
  };
  try {
    fake.home = join(root, 'director');
    fake.folder = root;
    await api.run({ ...primary, command: { kind: 'create', name: '导演' } });
    const first = await api.read(primary);
    expect(first!.actor).toBe(first!.board.director);
    expect(await api.read(other)).toBeNull();
    fake.home = join(root, 'artist');
    fake.folder = first!.folder;
    await api.run({ ...other, command: { kind: 'join', name: '美术' } });
    const member = await api.read(other);
    expect(member!.actor).not.toBe(first!.actor);
    expect(member!.board.members).toHaveLength(2);
    const bin = process.env['TEAM_FFMPEG_BIN'];
    if (bin) {
      const stories = new StoryService(db);
      const actId = stories.createAct({ projectId, storyId: primary.workId, title: '开场' }).id;
      const sequenceId = stories.createSequence({ projectId, actId, title: '海边' }).id;
      const boardId = first!.board.id;
      const director = join(root, 'director');
      const artist = join(root, 'artist');
      await mkdir(join(director, 'tela-runtime'));
      await writeFile(
        join(director, 'tela-runtime', 'config.json'),
        JSON.stringify({ localBinaryPath: join(bin, 'tela.exe') }),
      );
      for (const [i, color] of ['red', 'blue'].entries()) {
        fake.home = director;
        const sceneId = stories.createScene({
          projectId,
          sequenceId,
          title: color,
          sortOrder: i,
        }).id;
        await api.run({
          ...primary,
          command: {
            kind: 'edit',
            boardId,
            action: {
              type: 'assign',
              owner: member!.actor,
              title: color,
              scope: color,
              brief: '',
              sceneId,
              stage: '场次成片',
            },
          },
        });
        fake.home = artist;
        const taskId = (await api.read(other))!.board.tasks[i]!.id;
        fake.folder = join(root, color + '.mp4');
        execFileSync(
          join(bin, 'ffmpeg.exe'),
          [
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=c=' + color + ':s=320x240:r=25:d=1',
            '-c:v',
            'libx264',
            fake.folder,
          ],
          { windowsHide: true },
        );
        await api.run({
          ...other,
          command: {
            kind: 'edit',
            boardId,
            action: { type: 'submit', taskId, expected: 0, text: color },
          },
        });
        fake.home = director;
        await api.run({
          ...primary,
          command: {
            kind: 'edit',
            boardId,
            action: { type: 'review', taskId, expected: 1, text: '', accept: true },
          },
        });
        await api.run({ ...primary, command: { kind: 'receive', boardId, taskId, expected: 2 } });
      }
      await api.run({ ...primary, command: { kind: 'export', boardId } });
      const duration = execFileSync(
        join(bin, 'ffprobe.exe'),
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', fake.output],
        { windowsHide: true },
      );
      expect(Number(duration.toString())).toBeCloseTo(2, 1);
      fake.home = artist;
    }
    await expect(api.read({ ...other, sessionId: 'stale' })).rejects.toThrow();
    readOnly = true;
    await expect(api.run({ ...other, command: { kind: 'disconnect' } })).rejects.toThrow();
    readOnly = false;
    await api.run({ ...other, command: { kind: 'disconnect' } });
    expect(await api.read(other)).toBeNull();
    fake.home = join(root, 'director');
    expect((await api.read(primary))!.board.members).toHaveLength(2);
  } finally {
    dispose();
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
