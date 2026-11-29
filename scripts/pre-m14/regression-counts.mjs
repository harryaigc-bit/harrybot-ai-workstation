// Pre-M14 regression bookkeeping: per-package test counts of two forced turbo logs, counted once
// per package (the "Tests N passed" line of the package's own vitest run, or "ℹ pass N" of a
// node:test run), plus the delta between them.
// Usage: node scripts/pre-m14/regression-counts.mjs <baseline.log> <current.log> [out.json]
import { readFileSync, writeFileSync } from 'node:fs';

const ESC = String.fromCharCode(27);
const strip = (text) =>
  text
    .split(ESC)
    .join('')
    .replace(/\[[0-9;]*m/g, '');

function parse(path) {
  const text = strip(readFileSync(path, 'utf8'));
  const packages = new Map();
  const failed = [];
  for (const match of text.matchAll(
    /^@hairuibo\/([\w-]+):test:\s+Tests\s+(?:(\d+) failed \| )?(\d+) passed/gm,
  )) {
    packages.set(match[1], (packages.get(match[1]) ?? 0) + Number(match[3]));
    if (match[2] !== undefined) failed.push(match[1]);
  }
  for (const match of text.matchAll(/^@hairuibo\/([\w-]+):test:\s+ℹ pass (\d+)/gm)) {
    packages.set(match[1], (packages.get(match[1]) ?? 0) + Number(match[2]));
  }
  const tasks = text.match(/Tasks:\s+(\d+) successful, (\d+) total/);
  const cached = text.match(/Cached:\s+(\d+) cached, (\d+) total/);
  const exit = text.match(/^EXIT (\d+)/m);
  return {
    packages: Object.fromEntries(packages),
    total: [...packages.values()].reduce((a, b) => a + b, 0),
    failedPackages: failed,
    tasksSuccessful: tasks ? Number(tasks[1]) : null,
    tasksTotal: tasks ? Number(tasks[2]) : null,
    cached: cached ? Number(cached[1]) : null,
    exit: exit ? Number(exit[1]) : null,
  };
}

const [baselinePath, currentPath, outPath] = process.argv.slice(2);
const baseline = parse(baselinePath);
const current = parse(currentPath);
const names = [
  ...new Set([...Object.keys(baseline.packages), ...Object.keys(current.packages)]),
].sort();
const delta = names
  .map((name) => ({
    package: name,
    baseline: baseline.packages[name] ?? 0,
    current: current.packages[name] ?? 0,
    delta: (current.packages[name] ?? 0) - (baseline.packages[name] ?? 0),
  }))
  .filter((row) => row.delta !== 0);
const result = { baseline, current, delta, deltaTotal: current.total - baseline.total };
if (outPath) writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      ...result,
      baseline: { ...baseline, packages: undefined },
      current: { ...current, packages: undefined },
    },
    null,
    2,
  ),
);
