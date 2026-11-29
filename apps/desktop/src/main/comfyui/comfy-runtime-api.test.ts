import { describe, expect, it } from 'vitest';
import { classifyPromptRejection } from './comfy-runtime-api';
import { apiPromptCarries, parseApiPrompt, parseQueueReadback } from './comfy-runtime-scripts';

describe('ComfyUI prompt rejection mapping', () => {
  it('maps missing node types and missing model files to MODEL_MISSING', () => {
    expect(
      classifyPromptRejection({
        error: {
          type: 'invalid_prompt',
          message: 'Cannot execute because node MiniMaxH3ImageToVideo does not exist.',
        },
        node_errors: {},
      }).code,
    ).toBe('MODEL_MISSING');
    const model = classifyPromptRejection({
      error: {
        type: 'prompt_outputs_failed_validation',
        message: 'Prompt outputs failed validation',
      },
      node_errors: {
        '4': {
          class_type: 'CheckpointLoaderSimple',
          errors: [
            {
              type: 'value_not_in_list',
              message: 'Value not in list',
              extra_info: { input_name: 'ckpt_name' },
            },
          ],
        },
      },
    });
    expect(model.code).toBe('MODEL_MISSING');
    expect(model.detail).toContain('CheckpointLoaderSimple');
  });

  it('maps other validation errors to WORKFLOW_INVALID and the rest to RUNTIME_REJECTED', () => {
    expect(
      classifyPromptRejection({
        error: { type: 'prompt_outputs_failed_validation', message: 'failed' },
        node_errors: {
          '3': {
            class_type: 'KSampler',
            errors: [{ type: 'required_input_missing', message: 'Required input is missing' }],
          },
        },
      }).code,
    ).toBe('WORKFLOW_INVALID');
    expect(
      classifyPromptRejection({ error: { type: 'prompt_no_outputs', message: '' } }).code,
    ).toBe('WORKFLOW_INVALID');
    expect(classifyPromptRejection(null).code).toBe('RUNTIME_REJECTED');
  });
});

describe('ComfyUI API prompt parsing', () => {
  it('accepts only node id → { class_type, inputs } objects', () => {
    expect(parseApiPrompt({ '1': { class_type: 'A', inputs: { text: 'x' } } })).toEqual({
      '1': { class_type: 'A', inputs: { text: 'x' } },
    });
    expect(parseApiPrompt({})).toBeNull();
    expect(parseApiPrompt({ '1': { class_type: 1, inputs: {} } })).toBeNull();
    expect(parseApiPrompt({ '1': { class_type: 'A' } })).toBeNull();
    expect(parseApiPrompt([])).toBeNull();
  });

  it('requires a confirmed native open of exactly the source nodes', () => {
    const base = {
      status: 'QUEUED',
      name: 'n',
      activeName: 'n',
      openCountBefore: 1,
      openCountAfter: 2,
      nodeIds: ['2'],
      output: { '2': { class_type: 'A', inputs: { text: '提示词' } } },
      promptId: 'abc-1',
    };
    const ok = parseQueueReadback(base, ['2']);
    expect(ok.confirmed).toBe(true);
    expect(ok.status === 'QUEUED' && apiPromptCarries(ok.output, '提示词')).toBe(true);
    expect(parseQueueReadback({ ...base, openCountAfter: 1 }, ['2']).confirmed).toBe(false);
    expect(parseQueueReadback({ ...base, activeName: 'other' }, ['2']).confirmed).toBe(false);
    expect(parseQueueReadback({ ...base, nodeIds: ['2', '3'] }, ['2']).confirmed).toBe(false);
    expect(parseQueueReadback({ status: 'UNSUPPORTED' }, ['2']).status).toBe('UNSUPPORTED');
    expect(parseQueueReadback({ ...base, output: 'x' }, ['2']).status).toBe('CONVERT_FAILED');
    expect(parseQueueReadback({ ...base, promptId: '../x' }, ['2'])).toMatchObject({
      promptId: null,
    });
  });
});
