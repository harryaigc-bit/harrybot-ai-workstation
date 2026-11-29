import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { WorkflowRepository, verifyWorkflowPackage } from '../src/index.ts';
const config = JSON.parse(
  readFileSync(resolve('../../.tmp/m11/artifacts/a10-runtime-config.json'), 'utf8'),
);
const proof = JSON.parse(
  readFileSync(resolve('../../.tmp/m11/artifacts/a10-runtime-proof.json'), 'utf8'),
);
assert.equal(proof.pass, true);
assert.equal(proof.nativeDialogSubstitution, false);
const projects = [];
const appDatabases = [];
for (const [scope, directory] of [
  [DATABASE_SCOPES.APP_REGISTRY, 'registry'],
  [DATABASE_SCOPES.GLOBAL, 'data'],
]) {
  const client = new DatabaseClient({ scope, directoryPath: join(config.userData, directory) });
  client.connect();
  try {
    const db = client.getDb();
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(
      db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 't_workflow_%'").get().n,
      0,
    );
    appDatabases.push({ scope, integrity: 'ok', foreignKeyErrors: 0, workflowTables: 0 });
  } finally {
    client.disconnect();
  }
}
for (const project of config.projects) {
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: project.root,
  });
  client.connect();
  try {
    const db = client.getDb();
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(
      db.prepare('SELECT * FROM t_portfolio_production WHERE project_id=?').all(project.id),
      project.portfolioRows,
    );
    assert.deepEqual(
      db.prepare('SELECT * FROM t_prompt_workspace WHERE project_id=?').all(project.id),
      project.promptRows,
    );
    const records = new WorkflowRepository(db).listRecords(project.id);
    assert.equal(records.length, project.image ? 1 : 2);
    for (const record of records) {
      assert.equal(record.status, 'COMPLETED');
      assert.equal(record.projectId, project.id);
      const expected = proof.packages.find((pkg) => pkg.exportId === record.result.exportId);
      assert.ok(expected);
      for (const location of [expected.location, expected.cleanCopy]) {
        const verified = await verifyWorkflowPackage(location);
        assert.equal(verified.manifestHashSha256, record.result.manifestHashSha256);
        assert.equal(verified.checksumsHashSha256, record.result.checksumsHashSha256);
      }
    }
    projects.push({
      projectId: project.id,
      integrity: 'ok',
      foreignKeyErrors: 0,
      portfolioUnchanged: true,
      promptUnchanged: true,
      records: records.length,
      savedTemplates: new WorkflowRepository(db).listTemplates(project.id).length,
    });
  } finally {
    client.disconnect();
  }
}
const result = {
  pass: true,
  projects,
  appDatabases,
  nativeOwnerAndPackageReopen: true,
  cleanCopyHashes: true,
  liveComfyUI: 'NOT_TESTED',
  testOnly: true,
};
writeFileSync(
  resolve('../../.tmp/m11/artifacts/a10-native-runtime-audit.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result));
