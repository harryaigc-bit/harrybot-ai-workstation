import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as api from '../src/index.ts';

const real = (name = 'video_minimax_h3_t2v') =>
  api.analyzeWorkflowJson(
    readFileSync(new URL(`./fixtures/${name}.json.txt`, import.meta.url), 'utf8'),
    name + '.json',
  );
// Authored graph fixtures test negative semantics and ambiguity; not production-ready templates.
const conditioning = () =>
  api.analyzeWorkflowJson(
    JSON.stringify({
      1: { class_type: 'CLIPTextEncode', inputs: { text: '正向测试' } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: '负向测试' } },
      3: { class_type: 'KSampler', inputs: { positive: ['1', 0], negative: ['2', 0], seed: 10 } },
    }),
    'conditioning.json',
  );
const choice = (slotId, role, extra = {}) => ({
  slotId,
  role,
  approvedBy: 'USER',
  evidence: '用户明确选择',
  ...extra,
});
test('protects explicitly declared negative inputs on otherwise unknown node schemas', () => {
  const analysis = api.analyzeWorkflowJson(
    JSON.stringify({
      1: { class_type: 'ExternalPromptNode', inputs: { negative_prompt: '负向', text: '正向' } },
    }),
    'external.json',
  );
  assert.throws(
    () => api.approveWorkflowMapping(analysis, [choice('1:negative_prompt', 'positive_prompt')]),
    { code: 'MAPPING_SEMANTIC' },
  );
});
test('a linked RandomNoise seed cannot be mapped as an effective literal', () => {
  const original = JSON.parse(real().originalJson);
  const node = original.nodes.find((item) => item.type === 'RandomNoise');
  const primitive = original.nodes.find((item) => item.type === 'PrimitiveFloat');
  node.inputs[0].link = 999;
  primitive.outputs[0].links = [...(primitive.outputs[0].links ?? []), 999];
  original.links.push([999, primitive.id, 0, node.id, 0, 'INT']);
  const analysis = api.analyzeWorkflowJson(JSON.stringify(original), 'linked.json');
  assert.throws(
    () =>
      api.approveWorkflowMapping(analysis, [
        choice(`${node.id}:widget_0`, 'parameter', { parameter: 'seed' }),
      ]),
    { code: 'MAPPING_LINKED' },
  );
});

test('public recognition and mapping boundaries exist', () => {
  assert.equal(typeof api.recognizeWorkflowInputs, 'function');
  assert.equal(typeof api.approveWorkflowMapping, 'function');
  assert.equal(typeof api.approveTemplateMapping, 'function');
});
test('recognizes actual H3 prompt by schema and preserves linked width/height/length', () => {
  const result = api.recognizeWorkflowInputs(real());
  const prompt = result.slots.find((slot) => slot.id === '131:widget_0');
  assert.equal(prompt.semantic, 'positive_prompt');
  assert.equal(prompt.required, true);
  assert.ok(
    result.slots
      .filter((slot) => ['131:widget_1', '131:widget_2', '131:widget_3'].includes(slot.id))
      .every((slot) => slot.linked),
  );
  const mappings = api.approveWorkflowMapping(result, []);
  assert.ok(
    mappings.some((mapping) => mapping.slotId === prompt.id && mapping.role === 'positive_prompt'),
  );
  assert.ok(!mappings.some((mapping) => mapping.slotId === '131:widget_1'));
});
test('recognizes conditioning by actual positive/negative graph connections', () => {
  const result = api.recognizeWorkflowInputs(conditioning());
  assert.equal(result.slots.find((slot) => slot.id === '1:text').semantic, 'positive_prompt');
  assert.equal(result.slots.find((slot) => slot.id === '2:text').semantic, 'negative_prompt');
  assert.throws(() => api.approveWorkflowMapping(result, [choice('2:text', 'positive_prompt')]), {
    code: 'MAPPING_SEMANTIC',
  });
  assert.throws(() => api.approveWorkflowMapping(result, [choice('1:text', 'negative_prompt')]), {
    code: 'MAPPING_SEMANTIC',
  });
});
test('ambiguous conditioning reaching both roles stays blocked', () => {
  const graph = JSON.parse(conditioning().originalJson);
  graph['3'].inputs.negative = ['1', 0];
  const analysis = api.analyzeWorkflowJson(JSON.stringify(graph), 'ambiguous.json');
  assert.throws(() => api.approveWorkflowMapping(analysis, [choice('1:text', 'positive_prompt')]), {
    code: 'MAPPING_AMBIGUOUS',
  });
});
test('rejects forged analysis, paths, linked targets, wrong types and duplicate choices', () => {
  const analysis = real();
  analysis.slots.push({ id: 'forged', path: ['evil'], valueType: 'STRING', semantic: 'UNKNOWN' });
  for (const choices of [
    [choice('forged', 'positive_prompt')],
    [choice('131:widget_1', 'parameter', { parameter: 'width' })],
    [choice('133:widget_0', 'positive_prompt')],
    [choice('131:widget_0', 'positive_prompt'), choice('131:widget_0', 'positive_prompt')],
  ])
    assert.throws(() => api.approveWorkflowMapping(analysis, choices));
});
test('unknown director widget indices are not silently zipped into prompt names', () => {
  const analysis = api.recognizeWorkflowInputs(real('minimax_h3_director_fl2v'));
  const director = analysis.slots.filter((slot) => slot.nodeId === '12');
  assert.ok(director.some((slot) => slot.semantic === 'UNKNOWN'));
  assert.throws(() => api.approveWorkflowMapping(analysis, []), { code: 'MAPPING_UNRESOLVED' });
});
test('saves versioned mapping and reuses it without changing original content', () => {
  const analysis = real();
  const template = api.createImportedTemplate(
    '00000001-1000-4000-8000-000000000000',
    analysis.originalJson,
    analysis.sourceName,
  );
  const saved = api.approveTemplateMapping(template, []);
  assert.equal(saved.version, template.version + 1);
  assert.equal(saved.analysis.sourceHashSha256, template.analysis.sourceHashSha256);
  assert.ok(saved.mappings.length > 0);
  assert.deepEqual(api.approveWorkflowMapping(saved.analysis, saved.mappings), saved.mappings);
  assert.deepEqual(template.mappings, []);
  assert.equal(saved.capability, null);
});
test('recognizes real first-frame media only through an actual LoadImage edge', () => {
  const analysis = api.recognizeWorkflowInputs(real('video_minimax_h3_i2v'));
  assert.ok(analysis.slots.some((slot) => slot.semantic === 'first_frame' && slot.required));
});
