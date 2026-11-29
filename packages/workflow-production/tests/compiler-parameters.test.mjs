import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as api from '../src/index.ts';
// Authored serializer contract fixtures; these tests do not materialize or execute media.
function fixture(mode) {
  const projectId = randomUUID(),
    segmentId = randomUUID();
  const template = api.approveTemplateMapping(
    api.createImportedTemplate(
      projectId,
      readFileSync(
        new URL(`./fixtures/video_minimax_h3_${mode}.json.txt`, import.meta.url),
        'utf8',
      ),
      '真实模板.json',
    ),
    [],
  );
  const unit = {
    segmentId,
    generationSegmentId: randomUUID(),
    prompt: '契约测试',
    assets: [],
    package: {
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      generationMode: mode,
      duration: 0.9375,
      capabilityProfile: { maxSingleClipDurationSeconds: 15 },
    },
  };
  const snapshot = {
    id: randomUUID(),
    selection: { projectId, mode: 'DIVISION' },
    segments: [{ segmentId, units: [unit] }],
    skipped: [],
  };
  return { snapshot, unit, template };
}
test('adapter reproduces official Python ties-to-even round, not JavaScript half-up', () => {
  const { snapshot, template } = fixture('t2v');
  const plan = api.compileWorkflowPlan(snapshot, [template], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, true);
  assert.equal(plan.units[0].parameters.frames, 22); // Python round(22.5)=22, already 17k+5.
});
test('i2v input_image maps to the official first_frame slot and keeps original source role', () => {
  const { snapshot, unit, template } = fixture('i2v');
  unit.assets.push({
    assetVersionId: randomUUID(),
    hashSha256: '0'.repeat(64),
    mimeType: 'image/png',
    role: 'input_image',
  });
  const plan = api.compileWorkflowPlan(snapshot, [template], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, true);
  assert.equal(snapshot.segments[0].units[0].assets[0].role, 'input_image');
  assert.match(
    plan.units[0].graph.nodes.find((n) => n.type === 'LoadImage').widgets_values[0],
    /^hairuibo\/[0-9a-f-]+\/images\//u,
  );
});
test('compiler rejects oversized task expansion before allocating graph copies', () => {
  const { snapshot, unit, template } = fixture('t2v');
  snapshot.segments[0].units = Array.from({ length: 2049 }, () => ({
    ...unit,
    generationSegmentId: randomUUID(),
  }));
  const plan = api.compileWorkflowPlan(snapshot, [template], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, false);
  assert.equal(plan.units.length, 0);
  assert.ok(plan.readiness.issues.some((issue) => issue.code === 'PLAN_SIZE'));
});
test('manual mapping of an unrelated genuine model/expression widget cannot grant audited capability', () => {
  const { snapshot, template } = fixture('t2v');
  const slot = template.analysis.slots.find(
    (slot) => slot.semantic === 'UNKNOWN' && slot.valueType === 'STRING',
  );
  assert.ok(slot);
  const changed = api.approveTemplateMapping(template, [
    {
      slotId: slot.id,
      role: 'positive_prompt',
      approvedBy: 'USER',
      evidence: '测试明确的未知文本映射',
    },
  ]);
  const plan = api.compileWorkflowPlan(snapshot, [changed], { kind: 'INHERIT' });
  assert.equal(plan.readiness.canExport, false);
  assert.equal(api.inspectTemplateCapability(changed), null);
});
