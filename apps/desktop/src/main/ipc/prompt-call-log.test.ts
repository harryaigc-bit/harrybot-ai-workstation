import { expect, it } from 'vitest';
import { PromptCallLog } from './prompt-call-log';

it('records the lines of a generation in order and reports where it stands', () => {
  const log = new PromptCallLog();
  expect(log.read('r1')).toEqual({ requestId: 'r1', status: 'unknown', entries: [] });
  log.begin('r1');
  log.add('r1', { level: 'info', text: '第 1 次模型调用' });
  log.add('r1', { level: 'ok', text: '第 1 次 · 已返回' });
  expect(log.read('r1')).toMatchObject({ status: 'running' });
  expect(log.read('r1').entries.map((entry) => entry.text)).toEqual([
    '第 1 次模型调用',
    '第 1 次 · 已返回',
  ]);
  log.finish('r1', 'done');
  expect(log.read('r1').status).toBe('done');
  expect(Date.parse(log.read('r1').entries[0]?.at ?? '')).not.toBeNaN();
});

it('ignores lines for a generation that was never begun, and hands out copies', () => {
  const log = new PromptCallLog();
  log.add('nope', { level: 'info', text: 'x' });
  expect(log.read('nope').status).toBe('unknown');
  log.begin('r');
  log.add('r', { level: 'info', text: 'a' });
  const view = log.read('r');
  view.entries[0]!.text = 'changed';
  expect(log.read('r').entries[0]?.text).toBe('a');
});

it('keeps only the latest generations, bounded lines and bounded text', () => {
  const log = new PromptCallLog();
  for (let index = 0; index < 12; index += 1) log.begin('run-' + index);
  expect(log.read('run-0').status).toBe('unknown');
  expect(log.read('run-11').status).toBe('running');
  for (let index = 0; index < 400; index += 1) log.add('run-11', { level: 'info', text: 'l' });
  expect(log.read('run-11').entries).toHaveLength(300);
  log.begin('long');
  log.add('long', { level: 'info', text: 'x'.repeat(5000) });
  expect(log.read('long').entries[0]?.text.length).toBe(600);
  log.clear();
  expect(log.read('long').status).toBe('unknown');
});
