import { createHash } from 'node:crypto';
import { closeSync, ftruncateSync, openSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkLinkService, PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { FILM_PRODUCTION_CHANNELS as C } from '@hairuibo/ipc-contracts';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
const harness = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, request: unknown) => Promise<any>>(),
  compose: vi.fn(),
  path: '', baselineRss: 0, baselineBuffers: 0, peakRss: 0, peakBuffers: 0, largestChunk: 0,
}));
vi.mock('electron', () => ({ app: { getPath: () => '' }, BrowserWindow: { getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock('../agent/runtime', () => ({ getActiveVoiceEngineCredentials: () => undefined }));
vi.mock('./project-session-access', () => ({ getActiveProjectRef: vi.fn(), getSharedProjectSession: vi.fn() }));
vi.mock('./general-library', () => ({ isGeneralRequest: () => false, runInGeneralScope: (run: () => unknown) => run() }));
vi.mock('./legacy-ipc-boundary', () => ({ legacyIpcMain: {
  handle: (channel: string, callback: (event: unknown, request: unknown) => Promise<any>) => harness.handlers.set(channel, callback),
  removeHandler: (channel: string) => harness.handlers.delete(channel),
} }));
vi.mock('../post-production/di-render-pipeline', async (original) => ({
  ...await original<typeof import('../post-production/di-render-pipeline')>(), composeSceneClipsToMp4: harness.compose,
}));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const sample = (size: number) => {
    const memory = process.memoryUsage();
    harness.peakRss = Math.max(harness.peakRss, memory.rss - harness.baselineRss);
    harness.peakBuffers = Math.max(harness.peakBuffers, memory.arrayBuffers - harness.baselineBuffers);
    harness.largestChunk = Math.max(harness.largestChunk, size);
  };
  return { ...fs,
    readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
      const result = fs.readFileSync(...args);
      if (args[0] === harness.path) sample(result.length);
      return result;
    },
    createReadStream: (...args: Parameters<typeof fs.createReadStream>) => {
      const stream = fs.createReadStream(...args);
      if (args[0] === harness.path) stream.on('data', (chunk: Buffer) => sample(chunk.length));
      return stream;
    },
  };
});
import { registerFilmProductionHandlers } from './film-production-handlers';
const work = useWorkspaceFixture();
let dispose: () => void;
let request: { projectId: string; workId: string; divisionId: string; transition: string; quality: string; clips: object[] };
beforeEach(() => {
  harness.compose.mockReset();
  harness.path = '';
  const story = new WorkLinkService(work.db).createWithCategory(work.projectId, '合成测试', 'MOVIE');
  const stories = new StoryService(work.db);
  const act = stories.createAct({ projectId: work.projectId, storyId: story.storyId, title: '第一幕' });
  const sequence = stories.createSequence({ projectId: work.projectId, actId: act.id, title: '序列' });
  const scene = stories.createScene({ projectId: work.projectId, sequenceId: sequence.id, title: '场次' });
  new PortfolioStructureSync(work.db).reconcile(work.projectId);
  request = { projectId: work.projectId, workId: story.storyId, divisionId: scene.id, transition: 'cut', quality: 'source', clips: [{}] };
  dispose = registerFilmProductionHandlers({ isTrustedSender: () => true, getProjectDb: () => work.db,
    getActiveProject: () => ({ projectId: work.projectId, sessionId: 'test', readOnly: false, projectRoot: work.root }) });
});
afterEach(() => dispose?.());
const invoke = () => harness.handlers.get(C.SCENE_COMPOSE_VIDEO)!({ sender: {} }, request);

it('hashes a 256MiB composed file through the real IPC handler with bounded memory', async () => {
  const size = 256 * 1024 * 1024;
  const expected = createHash('sha256');
  const chunk = Buffer.alloc(64 * 1024);
  for (let offset = 0; offset < size; offset += chunk.length) expected.update(chunk);
  harness.compose.mockImplementation(async (_db, _project, _root, _request, output: string) => {
    const fd = openSync(output, 'w');
    try { ftruncateSync(fd, size); } finally { closeSync(fd); }
    harness.path = output;
    const memory = process.memoryUsage();
    harness.baselineRss = memory.rss;
    harness.baselineBuffers = memory.arrayBuffers;
    harness.peakRss = harness.peakBuffers = harness.largestChunk = 0;
    return { cutId: 'test-cut', durationMs: 120000, width: 1920, height: 1080 };
  });
  const result = await invoke();
  const saved = work.db.prepare('SELECT hash_sha256 AS hash, size_bytes AS size FROM t_asset WHERE id = ?').get(result.assetId);
  expect(saved).toEqual({ hash: expected.digest('hex'), size });
  console.log(JSON.stringify({ fileBytes: size, largestChunk: harness.largestChunk,
    peakRssDelta: harness.peakRss, peakArrayBuffersDelta: harness.peakBuffers }));
  expect(harness.largestChunk).toBeLessThanOrEqual(64 * 1024);
  // V8 may retain consumed chunks until its next GC; allow 128MiB of temporary buffers,
  // while the per-read assertion enforces the actual 64KiB streaming boundary.
  expect(harness.peakBuffers).toBeLessThan(128 * 1024 * 1024);
});
