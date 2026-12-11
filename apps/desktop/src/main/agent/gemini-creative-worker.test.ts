import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { build } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import type * as CreativeRun from './gemini-creative-run';

const work = useWorkspaceFixture();
let output: string;
let invoke: typeof CreativeRun.invokeCreativeRun;
let invokeWork: typeof CreativeRun.invokeCreativeWorkInWorker;
beforeAll(async () => {
  const base = resolve('../../.tmp/creative-worker-tests');
  mkdirSync(base, { recursive: true });
  output = mkdtempSync(resolve(base, 'case-'));
  const worker = resolve('src/main/agent/gemini-creative-worker.ts');
  await build({ configFile: false, logLevel: 'error', build: {
    outDir: output, minify: false,
    lib: { entry: { run: resolve('src/main/agent/gemini-creative-run.ts'),
      ...(existsSync(worker) ? { 'gemini-creative-worker': worker } : {}) }, formats: ['cjs'],
      fileName: (_format, name) => `${name}.cjs` },
    rollupOptions: { external: ['better-sqlite3', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)] },
  } });
  const bundle = createRequire(import.meta.url)(resolve(output, 'run.cjs')) as typeof CreativeRun;
  invoke = bundle.invokeCreativeRun;
  invokeWork = bundle.invokeCreativeWorkInWorker;
}, 60_000);
afterAll(() => { if (output) rmSync(output, { recursive: true, force: true }); });

it('serializes direct MCP save and read across a contended SQLite write lock', async () => {
  const owner = randomUUID();
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 10);
  // Simulate a different DB connection holding the project write lock.
  const blocker = new Database(work.db.name);
  blocker.exec('BEGIN IMMEDIATE');
  const release = setTimeout(() => blocker.exec('COMMIT'), 450);
  const call = (tool: string, input: Record<string, unknown>) =>
    invokeWork(work.db, work.projectId, owner, false, tool, input, null, () => undefined);
  try {
    const saved = call('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: 'MCP 并发写入', platform: 'MOVIE' },
      patches: { briefPatch: { synopsis: '故事从海边开始。' } },
    });
    const listing = call('get_creative_work', {});
    const [result, directory] = await Promise.all([saved, listing]);
    expect(result).toMatchObject({ saved: true, storyId: expect.any(String) });
    expect(directory).toMatchObject({ works: expect.arrayContaining([expect.objectContaining({ title: 'MCP 并发写入' })]) });
    expect(ticks).toBeGreaterThan(15);
  } finally {
    clearTimeout(release);
    clearInterval(timer);
    blocker.close();
  }
});

it('keeps the main event loop responsive throughout a slow atomic apply', async () => {
  const id = randomUUID();
  const start = await invoke(work.db, work.projectId, id, false, { action: 'start', jobId: id,
    title: '线程测试', platform: 'MOVIE', requirements: '保存创作步骤', characterCount: 0, sceneCount: 1 });
  // A real SQLite trigger makes the transaction CPU-heavy without timing mocks.
  work.db.exec(`CREATE TRIGGER slow_story_insert AFTER INSERT ON t_story BEGIN
    SELECT sum(x) FROM (WITH RECURSIVE numbers(x) AS
      (VALUES(1) UNION ALL SELECT x + 1 FROM numbers WHERE x < 2000000) SELECT x FROM numbers);
    END;`);
  let ticks = 0;
  let maxGap = 0;
  let last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); maxGap = Math.max(maxGap, now - last); last = now; ticks++; }, 5);
  const began = performance.now();
  try {
    const result = await invoke(work.db, work.projectId, id, false, { action: 'submit', jobId: id,
      operationId: start.step?.operationId, patches: {
        briefPatch: { synopsis: '船夫决定渡河。' },
        worldBiblePatch: { spacetimeBackground: '雨夜', socialDailyLife: '摆渡', powerOrder: '船主',
          specialMechanics: '无', conflictPressure: '大雨', audiovisualTone: '低光', continuityHardRules: ['一盏灯'] },
      } });
    maxGap = Math.max(maxGap, performance.now() - last);
    console.log(JSON.stringify({ ticks, maxGapMs: maxGap, elapsedMs: performance.now() - began }));
    expect(result.job?.storyId).toBeTruthy();
    expect(ticks).toBeGreaterThan(5);
    expect(maxGap).toBeLessThan(200);
    expect(work.db.prepare('SELECT count(*) AS n FROM t_story WHERE id = ?').get(result.job!.storyId)).toEqual({ n: 1 });
    await expect(Promise.resolve().then(() => invoke(work.db, work.projectId, id, false,
      { action: 'next', jobId: randomUUID() }))).rejects.toMatchObject({ code: 'GEMINI_RUN_INVALID' });
  } finally { clearInterval(timer); }
});
