import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, cpSync, readFileSync, writeFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import * as api from '../src/index.ts';
import { useWorkflowFixture, prepareWorkflowSource } from './native-fixture.mjs';
const fixture = useWorkflowFixture();
async function prepared() {
  const seeded = await prepareWorkflowSource(fixture);
  const source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
    seeded.selection,
  );
  const template = api.approveTemplateMapping(
    api.createImportedTemplate(
      fixture.projectId,
      readFileSync(new URL('./fixtures/video_minimax_h3_t2v.json.txt', import.meta.url), 'utf8'),
      '真实H3.json',
    ),
    [],
  );
  return {
    source,
    plan: api.compileWorkflowPlan(source.snapshot, [template], { kind: 'INHERIT' }),
  };
}
test('physical native package publishes once, reopens independently and detects tamper', async () => {
  assert.equal(typeof api.writeWorkflowPackage, 'function');
  const { source, plan } = await prepared();
  const destination = join(fixture.root, 'exports');
  mkdirSync(destination);
  let committed;
  const result = await api.writeWorkflowPackage(plan, destination, source, (r) => {
    committed = r;
  });
  assert.equal(committed.exportId, plan.id);
  assert.equal(result.files.length, plan.units.length * 3 + 7);
  const copy = join(fixture.root, 'independent-copy');
  cpSync(result.location, copy, { recursive: true });
  const verified = await api.verifyWorkflowPackage(copy);
  assert.equal(verified.manifestHashSha256, result.manifestHashSha256);
  assert.equal(verified.checksumsHashSha256, result.checksumsHashSha256);
  const manifest = JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8'));
  assert.equal(manifest.snapshot.segments[0].durationSeconds, 600);
  assert.equal(manifest.units.length, 5);
  assert.equal(manifest.snapshot.skipped.length, 1);
  assert.equal(manifest.liveTargetLoad, 'NOT_TESTED');
  assert.equal(
    readdirSync(join(copy, 'workflows', plan.units[0].generationSegmentId)).includes(
      'workflow_api.json',
    ),
    false,
  );
  await assert.rejects(
    api.writeWorkflowPackage(plan, destination, source, () => {}),
    { code: 'OUTPUT_EXISTS' },
  );
  writeFileSync(join(copy, 'prompts', plan.units[0].generationSegmentId, 'prompt.txt'), '被篡改');
  await assert.rejects(api.verifyWorkflowPackage(copy), { code: 'PACKAGE_INTEGRITY' });
});
test('record failure and authority loss leave neither completed output nor staging', async () => {
  const { source, plan } = await prepared();
  const destination = join(fixture.root, 'exports');
  mkdirSync(destination);
  await assert.rejects(
    api.writeWorkflowPackage(plan, destination, source, () => {
      throw new Error('actual commit rejection');
    }),
  );
  assert.deepEqual(readdirSync(destination), []);
  const guarded = {
    ...source,
    assertCurrent: () => {
      throw new Error('actual session rejection');
    },
  };
  await assert.rejects(api.writeWorkflowPackage(plan, destination, guarded, () => {}));
  assert.deepEqual(readdirSync(destination), []);
  let reads = 0;
  const tampered = {
    ...source,
    revalidate: async () => {
      await source.revalidate();
      if (++reads === 2) {
        const staging = readdirSync(destination).find((name) => name.startsWith('.hairuibo-'));
        writeFileSync(
          join(destination, staging, 'prompts', plan.units[0].generationSegmentId, 'prompt.txt'),
          '发布前实际篡改',
        );
      }
    },
  };
  await assert.rejects(
    api.writeWorkflowPackage(plan, destination, tampered, () => {}),
    { code: 'PACKAGE_INTEGRITY' },
  );
  assert.deepEqual(readdirSync(destination), []);
});
test('writer rejects junction destinations and blocked plans before publication', async () => {
  const { source, plan } = await prepared();
  const destination = join(fixture.root, 'exports');
  mkdirSync(destination);
  const junction = join(fixture.root, 'junction');
  symlinkSync(destination, junction, 'junction');
  await assert.rejects(
    api.writeWorkflowPackage(plan, junction, source, () => {}),
    { code: 'UNSAFE_OUTPUT' },
  );
  plan.readiness.canExport = false;
  await assert.rejects(
    api.writeWorkflowPackage(plan, destination, source, () => {}),
    { code: 'EXPORT_BLOCKED' },
  );
  assert.deepEqual(readdirSync(destination), []);
});
