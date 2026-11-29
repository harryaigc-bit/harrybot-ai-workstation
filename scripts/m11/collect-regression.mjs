// Derive final results from complete fresh process logs and exit witnesses, never predicted counts.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
for (const name of [
  'a11-workspace-final',
  'a11-core-tests',
  'a11-core-types',
  'a11-core-lint',
  'a11-final-audit',
  'a11-format-final',
  'a11-visual-final',
  'a11-post-runtime-final',
  'a11-cold-reference',
]) {
  assert.equal(Number(read(`.tmp/m11/logs/${name}.exit.txt`).trim()), 0, name);
}
const log = read('.tmp/m11/logs/a11-workspace-final.log'),
  summaries = [];
for (const line of log.split(/\r?\n/u)) {
  const pkg = /^(@hairuibo\/[^:]+):test:/u.exec(line)?.[1];
  if (!pkg) continue;
  const vitest = /\bTests\s+(\d+) passed\s+\((\d+)\)/u.exec(line);
  const native = /ℹ tests (\d+)/u.exec(line);
  if (vitest) {
    assert.equal(vitest[1], vitest[2]);
    summaries.push({
      package: pkg,
      runner: 'Vitest',
      passed: Number(vitest[1]),
      total: Number(vitest[2]),
      summary: line.trim(),
    });
  }
  if (native)
    summaries.push({
      package: pkg,
      runner: 'Node test',
      passed: Number(native[1]),
      total: Number(native[1]),
      summary: line.trim(),
    });
}
assert.ok(summaries.length >= 20);
const tasks = /Tasks:\s+(\d+) successful, (\d+) total/u.exec(log),
  cached = /Cached:\s+(\d+) cached/u.exec(log),
  elapsed = /Time:\s+([^\r\n]+)/u.exec(log);
assert.ok(tasks && cached && elapsed);
assert.equal(tasks[1], tasks[2]);
assert.equal(Number(cached[1]), 0);
const lintWarnings = log
  .split(/\r?\n/u)
  .filter((line) => /:lint:/u.test(line) && /\bwarning\b|\bwarn\b|✖.*problems/iu.test(line));
assert.deepEqual(lintWarnings, []);
const core = read('.tmp/m11/logs/a11-core-tests.log');
const coreTotal = Number(/ℹ tests (\d+)/u.exec(core)?.[1]),
  corePassed = Number(/ℹ pass (\d+)/u.exec(core)?.[1]),
  coreFailed = Number(/ℹ fail (\d+)/u.exec(core)?.[1]);
assert.ok(coreTotal > 0);
assert.equal(coreTotal, corePassed);
assert.equal(coreFailed, 0);
const runtime = JSON.parse(read('.tmp/m11/artifacts/a10-runtime-proof.json')),
  visual = JSON.parse(read('.tmp/m11/artifacts/a11-visual-runtime-proof.json')),
  audit = JSON.parse(read('.tmp/m11/artifacts/a11-final-audit.json'));
assert.ok(runtime.pass && visual.pass && audit.pass);
const result = {
  pass: true,
  observedAt: new Date().toISOString(),
  workspace: {
    exitCode: 0,
    summaries,
    total: summaries.reduce((n, summary) => n + summary.total, 0),
    passed: summaries.reduce((n, summary) => n + summary.passed, 0),
    tasks: Number(tasks[1]),
    cached: 0,
    elapsed: elapsed[1].trim(),
    lintErrors: 0,
    lintWarnings: 0,
  },
  core: {
    exitCode: 0,
    total: coreTotal,
    passed: corePassed,
    failed: coreFailed,
    sourceCommit: '2df804412b0e81545490d063aab87f96df449896',
    typecheckExit: 0,
    lintExit: 0,
  },
  runtime: {
    actualScenarios: runtime.steps.length,
    actualNativeDialogs: runtime.nativeDialogs.length,
    completedPackages: runtime.packages.length,
    pageErrors: runtime.pageErrors,
    consoleErrors: runtime.consoleErrors,
    fatalErrors: runtime.fatalErrors,
  },
  visual: {
    actualViews: visual.views.length,
    screenshots: visual.views.length * 4,
    pageErrors: visual.pageErrors,
    consoleErrors: visual.consoleErrors,
    fatalErrors: visual.fatalErrors,
  },
  audit: {
    unchangedTagObjects: audit.unchangedTagObjects,
    historicalDefinitions: audit.historicalDefinitions,
    noM11Tags: audit.noM11Tags,
  },
  liveComfyUI: 'NOT_TESTED',
  cloudExecutionImplemented: false,
  finalSealAuthorized: false,
};
writeFileSync(
  resolve(root, '.tmp/m11/artifacts/a11-regression-results.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result));
