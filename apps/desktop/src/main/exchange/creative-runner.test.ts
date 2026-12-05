import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { runLocalProbe } from './creative-runner';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { CreativeFlowService } from './creative-flow-service';
import { readExchangeSnapshot } from './export-creative-pack';

describe('creative CLI process boundary', () => {
  it('starts with an argv array and never interprets failure, timeout or cancellation as completion', async () => {
    const parent = resolve(tmpdir());
    const cwd = await mkdtemp(join(parent, 'harrybot-test-creative-runner-'));
    const fresh = () => new AbortController().signal;
    try {
      await expect(runLocalProbe(process.execPath, ['-e', 'console.log(process.argv[1])', 'literal & argument'], cwd, fresh()))
        .resolves.toBe('literal & argument\n');
      await expect(runLocalProbe(process.execPath, ['-e', 'process.exit(3)'], cwd, fresh()))
        .rejects.toThrow('未成功退出');
      await expect(runLocalProbe(process.execPath, ['-e', 'setInterval(() => {}, 500)'], cwd, fresh(), 150))
        .rejects.toThrow('超时');
      const controller = new AbortController();
      const cancelled = runLocalProbe(process.execPath, ['-e', 'setInterval(() => {}, 500)'], cwd, controller.signal);
      controller.abort();
      await expect(cancelled).rejects.toThrow('已取消');
    } finally {
      if (dirname(cwd) === parent) await rm(cwd, { recursive: true, force: true });
    }
  });
});

describe('creative checkpoints', () => {
  const fixture = useWorkspaceFixture();

  it('resumes a failed phase after reopening and abandons saved output after the project revision changes', async () => {
    const { db, projectId, root } = fixture;
    const { storyId } = new WorkLinkService(db).createWithCategory(projectId, '空跑恢复样本', 'MOVIE');
    const snapshot = readExchangeSnapshot(db, projectId, storyId).snapshot;
    const directory = join(root, 'checkpoints');
    const broken = new CreativeFlowService(directory, {
      async run(stage) {
        if (stage.id === 'C03') throw new Error('fixture failure');
        return stage;
      },
    });
    const first = await broken.run(root, snapshot, 'C08');
    expect(first.stages.slice(0, 4).map(({ status }) => status)).toEqual(['SIMULATED', 'SIMULATED', 'FAILED', 'PENDING']);
    const recovered: string[] = [];
    const reopened = new CreativeFlowService(directory, {
      async run(stage) { recovered.push(stage.id); return stage; },
    });
    await reopened.run(root, snapshot, 'C08');
    expect(recovered).toEqual(['C03', 'C04', 'C05', 'C06', 'C07', 'C08']);
    new StoryService(db).updateStory(storyId, projectId, { synopsis: '作者更新' });
    const changed = readExchangeSnapshot(db, projectId, storyId).snapshot;
    expect(reopened.status(root, changed).stale).toBe(true);
    expect((await reopened.run(root, changed, 'C02')).stages[2]?.status).toBe('PENDING');
  });
});
