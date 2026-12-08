import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import type * as CreativeRun from './gemini-creative-run';

const work = useWorkspaceFixture();
let output: string;
let invoke: typeof CreativeRun.invokeCreativeRun;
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
  invoke = createRequire(import.meta.url)(resolve(output, 'run.cjs')).invokeCreativeRun;
}, 60_000);
afterAll(() => { if (output) rmSync(output, { recursive: true, force: true }); });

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
