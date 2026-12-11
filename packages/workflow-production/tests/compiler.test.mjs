import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import * as api from '../src/index.ts';
import { useWorkflowFixture, prepareWorkflowSource } from './native-fixture.mjs';
import { png } from './native-media-fixture.mjs';

export function genuineTemplate(projectId, mode = 't2v') {
  return api.approveTemplateMapping(
    api.createImportedTemplate(
      projectId,
      readFileSync(
        new URL(`./fixtures/video_minimax_h3_${mode}.json.txt`, import.meta.url),
        'utf8',
      ),
      `video_minimax_h3_${mode}.json`,
    ),
    [],
  );
}
// Explicit authored compiler contracts, never production source or execution evidence.
function authored(mode = 't2v') {
  const projectId = randomUUID(),
    segmentId = randomUUID();
  const unit = (prompt, duration) => ({
    projectId,
    segmentId,
    generationSegmentId: randomUUID(),
    prompt,
    assets: [],
    package: {
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      generationMode: mode,
      duration,
      capabilityProfile: { maxSingleClipDurationSeconds: 15 },
      modelParameters: { seed: 123 },
    },
  });
  return {
    id: randomUUID(),
    selection: { projectId, mode: 'DIVISION' },
    segments: [
      {
        segmentId,
        durationSeconds: 600,
        units: [unit('不可变提示词甲', 4), unit('不可变提示词乙', 6)],
      },
    ],
    skipped: [{ segmentId: randomUUID(), reason: '尚未完成' }],
  };
}
test('compiler boundary is callable', () =>
  assert.equal(typeof api.compileWorkflowPlan, 'function'));
test('genuine H3 template emits individual UI graphs, proven duration chain and explicit provenance', () => {
  const source = authored(),
    before = JSON.stringify(source),
    template = genuineTemplate(source.selection.projectId);
  const plan = api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, true);
  assert.equal(plan.units.length, 2);
  assert.equal(JSON.stringify(source), before);
  for (const [i, unit] of plan.units.entries()) {
    assert.equal(unit.format, 'COMFYUI_UI');
    assert.equal(
      unit.graph.nodes.find((n) => n.type === 'MiniMaxH3ImageToVideo').widgets_values[0],
      source.segments[0].units[i].prompt,
    );
    assert.equal(
      unit.graph.nodes.find((n) => n.type === 'PrimitiveFloat').widgets_values[0],
      source.segments[0].units[i].package.duration,
    );
    assert.equal(unit.parameters.seed, 123);
    assert.equal(unit.parameterProvenance.seed, 'EXECUTION_PACKAGE');
    assert.equal(unit.parameterProvenance.resolutionSelection, 'TEMPLATE');
    assert.equal(unit.parameters.frames % 17, 5);
  }
  assert.ok(plan.readiness.issues.some((i) => i.code === 'DEPENDENCIES_UNVERIFIED'));
  assert.equal(template.capability, null);
});
test('mode, forged capability, changed original and cross-project templates cannot grant support', () => {
  const source = authored('rv2v'),
    template = genuineTemplate(source.selection.projectId);
  template.capability = { graphValidated: true, modelId: 'minimax_h3', generationMode: 'rv2v' };
  assert.equal(
    api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' }).readiness.canExport,
    false,
  );
  source.segments[0].units[0].package.generationMode = 't2v';
  source.segments[0].units[1].package.generationMode = 't2v';
  template.projectId = randomUUID();
  assert.equal(
    api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' }).readiness.canExport,
    false,
  );
  template.projectId = source.selection.projectId;
  template.analysis.originalJson += ' ';
  assert.equal(
    api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' }).readiness.canExport,
    false,
  );
});
test('export-only model overrides block adaptation and preserve source', () => {
  const source = authored(),
    original = JSON.stringify(source),
    templates = [genuineTemplate(source.selection.projectId)];
  for (const strategy of [
    { kind: 'UNIFORM', modelId: 'veo' },
    {
      kind: 'PER_SEGMENT',
      segments: [
        { segmentId: source.segments[0].segmentId, modelId: 'minimax_h3', generationMode: 'i2v' },
      ],
    },
  ]) {
    const plan = api.compileWorkflowPlan(source, templates, strategy);
    assert.equal(plan.readiness.canExport, false);
    assert.ok(plan.readiness.issues.some((i) => i.message.includes('需要重新适配生成内容')));
  }
  assert.equal(JSON.stringify(source), original);
});
test('unknown declared controls, missing first frame and duration quantization bounds block', () => {
  const source = authored(),
    template = genuineTemplate(source.selection.projectId);
  source.segments[0].units[0].package.modelParameters.steps = 0;
  assert.equal(
    api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' }).readiness.canExport,
    false,
  );
  delete source.segments[0].units[0].package.modelParameters.steps;
  source.segments[0].units[0].package.duration = 15;
  assert.equal(
    api.compileWorkflowPlan(source, [template], { kind: 'INHERIT' }).readiness.canExport,
    false,
  );
  const image = authored('i2v');
  assert.equal(
    api.compileWorkflowPlan(image, [genuineTemplate(image.selection.projectId, 'i2v')], {
      kind: 'INHERIT',
    }).readiness.canExport,
    false,
  );
});
const fixture = useWorkflowFixture();
test('actual adopted native packages compile or precisely report their quantization blocker', async () => {
  const seeded = await prepareWorkflowSource(fixture);
  const source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
    seeded.selection,
  );
  const plan = api.compileWorkflowPlan(source.snapshot, [genuineTemplate(fixture.projectId)], {
    kind: 'INHERIT',
  });
  assert.equal(plan.readiness.canExport, true);
  assert.equal(
    plan.units.length + plan.readiness.issues.filter((i) => i.code === 'PARAMETER_BOUNDS').length,
    source.snapshot.segments[0].units.length,
  );
  console.log(
    'ACTUAL_NATIVE_COMPILER',
    JSON.stringify({
      durations: source.snapshot.segments[0].units.map((u) => u.package.duration),
      canExport: plan.readiness.canExport,
      issues: plan.readiness.issues,
    }),
  );
  source.assertCurrent();
});

test('resolves bound first and last frame assets before validating generation asset purposes', async () => {
  const { saved, selection } = await prepareWorkflowSource(fixture);
  const { db, root, projectId } = fixture;
  const assets = new AssetRepository(db);
  const versions = new AssetVersionRepository(db);
  mkdirSync(join(root, 'assets'), { recursive: true });
  const add = (slot) => {
    const storagePath = 'assets/' + slot + '.png';
    writeFileSync(join(root, storagePath), png);
    const content = {
      mimeType: 'image/png', storagePath, sizeBytes: png.length,
      hashSha256: createHash('sha256').update(png).digest('hex'),
    };
    const asset = assets.create({ ...content, projectId, name: slot, type: 'IMAGE' });
    const version = versions.create({ ...content, assetId: asset.id, versionNumber: 1, createdByOperation: 'IMPORT' });
    assets.update(asset.id, { currentVersionId: version.id });
    return { assetId: asset.id, versionId: version.id };
  };
  const first = add('first');
  const last = add('last');
  const state = structuredClone(saved.state);
  Object.assign(state.shots[0], { firstFrameAssetId: first.assetId, firstFrameVersionId: first.versionId });
  Object.assign(state.segments[0], { lastFrameAssetId: last.assetId, lastFrameVersionId: last.versionId });
  state.generationSegments[0].assetIds.push(first.assetId, last.assetId);
  db.prepare('UPDATE t_portfolio_production SET production_json = ?, revision = revision + 1 WHERE project_id = ?')
    .run(JSON.stringify(state), projectId);

  const resolver = new api.WorkflowSourceResolver(db, root, () => {});
  const source = await resolver.resolve(selection);
  const slots = source.snapshot.segments[0].units[0].assets;
  assert.deepEqual(slots.filter(({ role }) => role === 'first_frame' || role === 'last_frame')
    .map(({ role, assetId, assetVersionId }) => [role, assetId, assetVersionId]),
    [['first_frame', first.assetId, first.versionId], ['last_frame', last.assetId, last.versionId]]);
  db.prepare('UPDATE t_asset SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), last.assetId);
  await assert.rejects(() => resolver.resolve(selection), /绑定的首帧或尾帧素材已失效/u);
});
