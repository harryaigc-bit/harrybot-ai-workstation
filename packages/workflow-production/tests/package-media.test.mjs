import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as api from '../src/index.ts';
import { useWorkflowFixture } from './native-fixture.mjs';
import { prepareNativeImageSource, png } from './native-media-fixture.mjs';
const fixture = useWorkflowFixture();
test('actual canonical i2v source materializes exact image bytes and refuses buffer/file tampering or deletion', async () => {
  const seeded = await prepareNativeImageSource(fixture);
  const source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
    seeded.selection,
  );
  assert.equal(source.snapshot.segments[0].units[0].assets[0].role, 'input_image');
  const template = api.approveTemplateMapping(
    api.createImportedTemplate(
      fixture.projectId,
      readFileSync(new URL('./fixtures/video_minimax_h3_i2v.json.txt', import.meta.url), 'utf8'),
      '真实图生视频.json',
    ),
    [],
  );
  const plan = api.compileWorkflowPlan(source.snapshot, [template], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, true, JSON.stringify(plan.readiness));
  const destination = join(fixture.root, 'exports');
  mkdirSync(destination);
  const result = await api.writeWorkflowPackage(plan, destination, source, () => {});
  assert.equal(result.files.filter((f) => f.path.startsWith('inputs/')).length, 1);
  const material = source.snapshot.segments[0].units[0].assets[0];
  const manifest = JSON.parse(readFileSync(join(result.location, 'manifest.json'), 'utf8'));
  assert.equal(manifest.materials[0].path, `inputs/${api.workflowAssetPath(material)}`);
  assert.equal(manifest.materials[0].role, 'input_image');
  assert.equal(
    manifest.materials[0].comfyUIInput,
    `hairuibo/${plan.id}/${api.workflowAssetPath(material)}`,
  );
  assert.deepEqual(
    readFileSync(join(result.location, 'inputs', api.workflowAssetPath(material))),
    png,
  );
  const graph = JSON.parse(
    readFileSync(
      join(result.location, 'workflows', plan.units[0].generationSegmentId, 'workflow.json'),
      'utf8',
    ),
  );
  assert.equal(
    graph.nodes.find((n) => n.type === 'LoadImage').widgets_values[0],
    `hairuibo/${plan.id}/${api.workflowAssetPath(material)}`,
  );
  await api.verifyWorkflowPackage(result.location);
  const next = api.compileWorkflowPlan(source.snapshot, [template], { kind: 'INHERIT' });
  source.media.get(material.assetVersionId)[0] = 0;
  await assert.rejects(
    api.writeWorkflowPackage(next, destination, source, () => {}),
    { code: 'MEDIA_INTEGRITY' },
  );
  source.media.get(material.assetVersionId)[0] = png[0];
  writeFileSync(seeded.mediaPath, Buffer.alloc(png.length));
  await assert.rejects(api.writeWorkflowPackage(next, destination, source, () => {}));
  unlinkSync(seeded.mediaPath);
  await assert.rejects(api.writeWorkflowPackage(next, destination, source, () => {}));
  assert.deepEqual(readdirSync(destination), [`工作流-${plan.id}`]);
});
