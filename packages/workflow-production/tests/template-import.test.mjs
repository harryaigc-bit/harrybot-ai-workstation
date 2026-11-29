import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as api from '../src/index.ts';

// Small authored format/security fixtures. Never registered as supported product templates.
const ui = () => ({
  version: 0.4,
  nodes: [
    {
      id: 1,
      type: 'CLIPTextEncode',
      inputs: [],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [7] }],
      widgets_values: ['测试文本'],
    },
    {
      id: 2,
      type: 'KSampler',
      inputs: [{ name: 'positive', type: 'CONDITIONING', link: 7 }],
      outputs: [],
      widgets_values: [],
    },
  ],
  links: [[7, 1, 0, 2, 0, 'CONDITIONING']],
});
const analyze = (value) => api.analyzeWorkflowJson(JSON.stringify(value), '测试工作流.json');
test('creates a scoped versioned import registry entry with no assumed capability', () => {
  const projectId = '00000001-1000-4000-8000-000000000000';
  const first = api.createImportedTemplate(projectId, JSON.stringify(ui()), '我的模板.json');
  assert.equal(first.name, '我的模板');
  assert.equal(first.projectId, projectId);
  assert.equal(first.version, 1);
  assert.equal(first.capability, null);
  assert.deepEqual(first.mappings, []);
  const next = api.createImportedTemplate(projectId, JSON.stringify(ui()), '新版.json', first);
  assert.equal(next.id, first.id);
  assert.equal(next.version, 2);
  assert.equal(first.version, 1);
  assert.throws(() =>
    api.createImportedTemplate(
      '00000002-1000-4000-8000-000000000000',
      JSON.stringify(ui()),
      '越界.json',
      first,
    ),
  );
});
test('preserves genuine model source URLs when inventory also finds loader widget names', () => {
  const text = readFileSync(
    new URL('./fixtures/video_minimax_h3_t2v.json.txt', import.meta.url),
    'utf8',
  );
  const result = api.analyzeWorkflowJson(text, 'video_minimax_h3_t2v.json');
  assert.ok(
    result.dependencies.some(
      (item) =>
        item.kind === 'MODEL' &&
        item.name === 'minimax_h3_video_vae_fp16.safetensors' &&
        item.sourceUrl?.startsWith('https://huggingface.co/'),
    ),
  );
});
test('public import boundary exists', () =>
  assert.equal(typeof api.analyzeWorkflowJson, 'function'));
test('retains actual imported bytes, source SHA256 and UI format without conversion', () => {
  const text = '  ' + JSON.stringify(ui()) + '\n';
  const result = api.analyzeWorkflowJson(text, '测试工作流.json');
  assert.equal(result.originalJson, text);
  assert.equal(result.sourceHashSha256, createHash('sha256').update(text).digest('hex'));
  assert.equal(result.format, 'COMFYUI_UI');
  assert.deepEqual(result.claimedModels, []);
});
test('recognizes original API format with resolved links', () => {
  const result = analyze({
    1: { class_type: 'CLIPTextEncode', inputs: { text: '输入' } },
    2: { class_type: 'KSampler', inputs: { positive: ['1', 0], seed: 42 } },
  });
  assert.equal(result.format, 'COMFYUI_API');
  assert.equal(
    result.slots.some((slot) => slot.nodeId === '1'),
    true,
  );
});
test('rejects malformed JSON, primitive, empty and unknown graph formats', () => {
  for (const text of ['{', 'null', '[]', '{}', '{"example":"not a graph"}'])
    assert.throws(() => api.analyzeWorkflowJson(text, '坏文件.json'));
});
test('rejects file size, excessive nesting, unsafe names and non-JSON extension', () => {
  for (const [text, name] of [
    [' '.repeat(5 * 1024 * 1024 + 1), 'large.json'],
    ['['.repeat(80) + '0' + ']'.repeat(80), 'deep.json'],
    [JSON.stringify(ui()), '../unsafe.json'],
    [JSON.stringify(ui()), 'workflow.js'],
  ])
    assert.throws(() => api.analyzeWorkflowJson(text, name));
});
test('rejects prototype pollution and credentials without exposing their values', () => {
  for (const key of ['__proto__', 'constructor', 'api_key', 'access_token', 'Authorization']) {
    const text = JSON.stringify(ui()).replace(
      '"version":0.4',
      `"version":0.4,"${key}":"SECRET-DO-NOT-LEAK"`,
    );
    assert.throws(
      () => api.analyzeWorkflowJson(text, 'secret.json'),
      (error) => !error.message.includes('SECRET-DO-NOT-LEAK'),
    );
  }
});
test('rejects duplicate node IDs and duplicate link IDs', () => {
  const graph = ui();
  graph.nodes[1].id = 1;
  assert.throws(() => analyze(graph));
  const second = ui();
  second.links.push(second.links[0]);
  assert.throws(() => analyze(second));
});
test('rejects dangling graph links and invalid target input/output slots', () => {
  for (const [index, value] of [
    [1, 99],
    [3, 99],
    [2, 99],
    [4, 99],
  ]) {
    const graph = ui();
    graph.links[0][index] = value;
    assert.throws(() => analyze(graph));
  }
  const graph = ui();
  graph.nodes[1].inputs[0].link = 999;
  assert.throws(() => analyze(graph));
});
test('rejects dangling API links and invalid executable node definitions', () => {
  for (const value of [
    { 1: { class_type: 'KSampler', inputs: { positive: ['99', 0] } } },
    { 1: { class_type: '', inputs: {} } },
    { 1: { class_type: 'RunPython', inputs: { code: 'evil()' } } },
  ])
    assert.throws(() => analyze(value));
});
test('retains unknown external dependencies as unverified declarations', () => {
  const graph = ui();
  graph.nodes[1].type = 'ExternalCustomSampler';
  const result = analyze(graph);
  assert.ok(
    result.dependencies.some(
      (item) => item.name === 'ExternalCustomSampler' && item.installed === 'UNKNOWN',
    ),
  );
  assert.ok(!('targetLoadVerified' in result));
});
test('analyzes all fourteen byte-preserved genuine local H3 graphs without claiming runnable support', () => {
  const root = new URL('./fixtures/', import.meta.url);
  const files = readdirSync(root).filter(
    (name) => name.endsWith('.json.txt') && name !== 'provenance.json.txt',
  );
  assert.equal(files.length, 14);
  const provenance = JSON.parse(readFileSync(new URL('provenance.json.txt', root), 'utf8'));
  for (const name of files) {
    if (name === 'provenance.json.txt') continue;
    const text = readFileSync(new URL(name, root), 'utf8');
    const result = api.analyzeWorkflowJson(text, name.slice(0, -4));
    assert.equal(result.format, 'COMFYUI_UI');
    assert.equal(result.sourceHashSha256, provenance[name]);
    assert.deepEqual(result.claimedModels, []);
  }
});
