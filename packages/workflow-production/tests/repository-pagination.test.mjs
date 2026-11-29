import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WorkflowRepository } from '../src/index.ts';
import { useWorkflowFixture } from './native-fixture.mjs';
const fixture = useWorkflowFixture();
function failedRecord(index) {
  // Explicit pagination-contract fixture; not a completed source/export or vendor result.
  const selection = {
    projectId: fixture.projectId,
    workId: randomUUID(),
    actOrEpisodeId: randomUUID(),
    mode: 'DIVISION',
  };
  return {
    id: randomUUID(),
    projectId: fixture.projectId,
    selection,
    createdAt: new Date(Date.UTC(2026, 9, 10, 0, 0, index)).toISOString(),
    status: 'FAILED',
    strategy: { kind: 'INHERIT' },
    includedSegmentCount: 0,
    skipped: [],
    generationCount: 0,
    sourceSnapshot: {
      schemaVersion: 'hairuibo-workflow-snapshot/1',
      id: randomUUID(),
      selection,
      workKind: 'MOVIE',
      portfolioRevision: 0,
      promptRevision: 0,
      createdAt: '2026-10-10T00:00:00Z',
      segments: [],
      skipped: [],
    },
    templates: [],
    result: null,
    issues: [],
    failureReason: '明确标记的分页契约失败记录',
    locationAuthority: 'CURRENT_PROJECT',
  };
}
test('native history page only reads its bounded ordered rows; older invalid identity cannot poison another page', () => {
  const repo = new WorkflowRepository(fixture.db),
    first = failedRecord(2),
    second = failedRecord(1);
  repo.saveRecord(fixture.projectId, first);
  repo.saveRecord(fixture.projectId, second);
  fixture.db
    .prepare(
      'INSERT INTO t_workflow_export_record(id,project_id,created_at,record_json) VALUES (?,?,?,?)',
    )
    .run(
      randomUUID(),
      fixture.projectId,
      '2025-01-01',
      JSON.stringify({ ...failedRecord(0), id: randomUUID() }),
    );
  assert.deepEqual(repo.listRecords(fixture.projectId, { offset: 0, limit: 1 }), [first]);
  assert.deepEqual(repo.listRecords(fixture.projectId, { offset: 1, limit: 1 }), [second]);
  assert.deepEqual(repo.listRecords(fixture.otherId, { offset: 0, limit: 1 }), []);
  assert.throws(() => repo.listRecords(fixture.projectId, { offset: -1, limit: 1 }));
  assert.throws(() => repo.listRecords(fixture.projectId, { offset: 0, limit: 52 }));
});
test('scoped record identity fetch avoids scanning unrelated snapshots and rejects foreign ownership', () => {
  const repo = new WorkflowRepository(fixture.db),
    selected = failedRecord(1);
  repo.saveRecord(fixture.projectId, selected);
  fixture.db
    .prepare(
      'INSERT INTO t_workflow_export_record(id,project_id,created_at,record_json) VALUES (?,?,?,?)',
    )
    .run(
      randomUUID(),
      fixture.projectId,
      '2026-12-31',
      JSON.stringify({ ...failedRecord(0), id: randomUUID() }),
    );
  assert.equal(typeof repo.getRecord, 'function');
  assert.deepEqual(repo.getRecord(fixture.projectId, selected.id), selected);
  assert.equal(repo.getRecord(fixture.otherId, selected.id), null);
  assert.equal(repo.getRecord(fixture.projectId, randomUUID()), null);
});
