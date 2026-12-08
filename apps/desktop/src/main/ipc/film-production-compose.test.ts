import { createHash } from 'node:crypto';
import { closeSync, existsSync, ftruncateSync, openSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkLinkService, PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { FILM_PRODUCTION_CHANNELS as C } from '@hairuibo/ipc-contracts';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
const harness = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, request: unknown) => Promise<any>>(),
  compose: vi.fn(),
  onRead: undefined as ((path: string, size: number) => void) | undefined,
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
      stream.on('data', (chunk) => {
        if (args[0] === harness.path) sample(chunk.length);
        harness.onRead?.(String(args[0]), chunk.length);
      });
      return stream;
    },
  };
});
import { registerFilmProductionHandlers } from './film-production-handlers';
const work = useWorkspaceFixture();
let dispose: () => void;
let request: { projectId: string; workId: string; divisionId: string; transition: string; quality: string; clips: object[]; renderKey?: string };
beforeEach(() => {
  harness.compose.mockReset();
  harness.path = '';
  harness.onRead = undefined;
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

it.each([undefined, 'shared-compose'])('supersedes the prior compose for key %s without stale assets or files', async (renderKey) => {
  request.renderKey = renderKey;
  const renders: { path: string; signal: AbortSignal; finish(): void }[] = [];
  harness.compose.mockImplementation((_db, _project, _root, _request, output: string, options: { signal: AbortSignal }) => {
    writeFileSync(output, 'partial');
    return new Promise((resolve) => renders.push({ path: output, signal: options.signal,
      finish: () => { writeFileSync(output, 'finished'); resolve({ cutId: 'cut', durationMs: 1000, width: 1920, height: 1080 }); } }));
  });
  const old = invoke().then(() => false, () => true);
  const latest = invoke();
  const wasAborted = renders[0]!.signal.aborted;
  renders[1]!.finish();
  const saved = await latest;
  // Even a renderer that completes late after cancellation must never publish.
  renders[0]!.finish();
  const rejected = await old;
  expect(wasAborted).toBe(true);
  expect(rejected).toBe(true);
  expect(existsSync(renders[0]!.path)).toBe(false);
  expect(existsSync(renders[1]!.path)).toBe(true);
  expect(work.db.prepare('SELECT id FROM t_asset').all()).toEqual([{ id: saved.assetId }]);
  expect(work.db.prepare('SELECT id, is_circle_take FROM t_dailies_take').all()).toEqual([{ id: saved.takeId, is_circle_take: 1 }]);
});

it('cancels an old hash stream when a replacement compose starts', async () => {
  const outputs: string[] = [];
  harness.compose.mockImplementation(async (_db, _project, _root, _request, output: string) => {
    outputs.push(output);
    const fd = openSync(output, 'w');
    try { ftruncateSync(fd, 8 * 1024 * 1024); } finally { closeSync(fd); }
    return { cutId: 'cut', durationMs: 1000, width: 1920, height: 1080 };
  });
  let replacement: Promise<any> | undefined;
  let oldBytesRead = 0;
  harness.onRead = (path, bytes) => {
    if (path !== outputs[0]) return;
    oldBytesRead += bytes;
    replacement ??= invoke();
  };
  const rejected = await invoke().then(() => false, () => true);
  const saved = await replacement!;
  expect(rejected).toBe(true);
  expect(oldBytesRead).toBeLessThanOrEqual(2 * 64 * 1024);
  expect(existsSync(outputs[0]!)).toBe(false);
  expect(work.db.prepare('SELECT id FROM t_asset').all()).toEqual([{ id: saved.assetId }]);
  expect(work.db.prepare('SELECT id, is_circle_take FROM t_dailies_take').all()).toEqual([{ id: saved.takeId, is_circle_take: 1 }]);
});
