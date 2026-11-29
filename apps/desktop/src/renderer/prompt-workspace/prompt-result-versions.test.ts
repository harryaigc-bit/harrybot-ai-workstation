import { expect, it } from 'vitest';
import type { WorkspacePromptHistory } from '@hairuibo/prompt-domain';
import { promptResultVersions } from './prompt-result-versions';

type Version = WorkspacePromptHistory['core']['versions'][number];
const version = (id: string, plan: string, shotId: string, n: number) =>
  ({
    id,
    shotId,
    version: n,
    prompt: id,
    modelId: 'h3',
    sourceDirectorIR: { legacy: { metadata: { contentFingerprint: plan } } },
    legacyVersion: { target: { outputMode: 'native' } },
  }) as unknown as Version;

it('numbers whole results independently of the internal shot versions and patches edits into a complete snapshot', () => {
  const a = version('a', 'plan-1', 'shot-1', 5),
    b = version('b', 'plan-1', 'shot-2', 1);
  const c = version('c', 'plan-2', 'shot-1', 6),
    d = version('d', 'plan-2', 'shot-2', 2);
  const edit = version('edit', 'plan-2', 'shot-1', 7);
  const results = promptResultVersions([a, b, c, d, edit]);
  expect(results.map((r) => r.number)).toEqual([1, 2, 3]);
  expect(results.map((r) => r.versions.map((v) => v.id))).toEqual([
    ['a', 'b'],
    ['c', 'd'],
    ['edit', 'd'],
  ]);
  expect(promptResultVersions([edit, d]).map((r) => r.number)).toEqual([1]);
  expect(a.version).toBe(5);
});

it('two identical generated plans are two results, rather than one result for every changed shot', () => {
  const versions = [
    version('a', 'same', 'shot-1', 1),
    version('b', 'same', 'shot-2', 1),
    version('c', 'same', 'shot-1', 2),
    version('d', 'same', 'shot-2', 2),
  ];
  const origins = Object.fromEntries(
    versions.map((v, i) => [v.id, { resultId: i < 2 ? 'generation-1' : 'generation-2' }]),
  ) as WorkspacePromptHistory['origins'];
  expect(promptResultVersions(versions, origins).map((r) => r.versions.map((v) => v.id))).toEqual([
    ['a', 'b'],
    ['c', 'd'],
  ]);
});
