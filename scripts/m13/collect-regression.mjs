// Compare per-package test totals of two forced turbo logs (baseline vs candidate).
// Usage: node scripts/m13/collect-regression.mjs <baseline.log> <candidate.log>
// Writes .tmp/m13/artifacts/regression-comparison.json and prints a Markdown table.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const strip = (text) => text.replace(/\u001b\[[0-9;]*m/gu, '');

function parse(path) {
  const text = strip(readFileSync(path, 'utf8'));
  const packages = {};
  const add = (name, key, value) => {
    packages[name] ??= { passed: 0, failed: 0, skipped: 0 };
    packages[name][key] += value;
  };
  for (const line of text.split('\n')) {
    const match = /^(@hairuibo\/[\w-]+):test: (.*)$/u.exec(line);
    if (!match) continue;
    const [, name, rest] = match;
    let found = /^\s*Tests\s+(?:(\d+) failed \| )?(\d+) passed(?: \| (\d+) skipped)?/u.exec(rest);
    if (found) {
      add(name, 'failed', Number(found[1] ?? 0));
      add(name, 'passed', Number(found[2]));
      add(name, 'skipped', Number(found[3] ?? 0));
      continue;
    }
    found = /^ℹ (pass|fail|skipped) (\d+)$/u.exec(rest.trim());
    if (found)
      add(
        name,
        found[1] === 'pass' ? 'passed' : found[1] === 'fail' ? 'failed' : 'skipped',
        Number(found[2]),
      );
  }
  const summary = /Tasks:\s+(\d+) successful, (\d+) total/u.exec(text);
  const cached = /Cached:\s+(\d+) cached/u.exec(text);
  const exit = /exit (\d+) seconds (\d+)/u.exec(text);
  return {
    packages,
    tasks: summary ? { successful: Number(summary[1]), total: Number(summary[2]) } : null,
    cached: cached ? Number(cached[1]) : null,
    exit: exit ? Number(exit[1]) : null,
    seconds: exit ? Number(exit[2]) : null,
  };
}

const [baselinePath, candidatePath] = process.argv.slice(2);
const baseline = parse(resolve(baselinePath));
const candidate = parse(resolve(candidatePath));
const names = [
  ...new Set([...Object.keys(baseline.packages), ...Object.keys(candidate.packages)]),
].sort();
const rows = names.map((name) => {
  const before = baseline.packages[name] ?? { passed: 0, failed: 0, skipped: 0 };
  const after = candidate.packages[name] ?? { passed: 0, failed: 0, skipped: 0 };
  return { name, before, after, delta: after.passed - before.passed };
});
const total = (side) =>
  rows.reduce(
    (sum, row) => ({
      passed: sum.passed + row[side].passed,
      failed: sum.failed + row[side].failed,
      skipped: sum.skipped + row[side].skipped,
    }),
    { passed: 0, failed: 0, skipped: 0 },
  );
const result = {
  baseline: { ...baseline, totals: total('before') },
  candidate: { ...candidate, totals: total('after') },
  rows,
};
mkdirSync(resolve('.tmp/m13/artifacts'), { recursive: true });
writeFileSync(
  resolve('.tmp/m13/artifacts/regression-comparison.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log('| Package | Baseline passed | A08 passed | A08 failed | Δ |');
console.log('| --- | ---: | ---: | ---: | ---: |');
for (const row of rows)
  console.log(
    `| \`${row.name}\` | ${row.before.passed} | ${row.after.passed} | ${row.after.failed} | ${row.delta >= 0 ? '+' : ''}${row.delta} |`,
  );
const a = result.baseline.totals;
const b = result.candidate.totals;
console.log(
  `| **Total** | **${a.passed}** | **${b.passed}** | **${b.failed}** | **+${b.passed - a.passed}** |`,
);
console.log(
  JSON.stringify({
    baseline: {
      tasks: baseline.tasks,
      cached: baseline.cached,
      exit: baseline.exit,
      seconds: baseline.seconds,
    },
    candidate: {
      tasks: candidate.tasks,
      cached: candidate.cached,
      exit: candidate.exit,
      seconds: candidate.seconds,
    },
  }),
);
