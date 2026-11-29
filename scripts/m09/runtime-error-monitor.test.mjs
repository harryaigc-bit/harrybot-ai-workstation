import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createRuntimeErrorMonitor } from './runtime-error-monitor.mjs';

function fixture() {
  const page = new EventEmitter();
  const process = new EventEmitter();
  process.stderr = new EventEmitter();
  const application = new EventEmitter();
  application.process = () => process;
  application.windows = () => [page];
  const monitor = createRuntimeErrorMonitor();
  monitor.watch(application);
  return { page, process, application, monitor };
}

test('monitor spans restart windows without duplicate listeners and allows ordinary diagnostics', () => {
  const { page, process, application, monitor } = fixture();
  application.emit('window', page);
  page.emit('console', { type: () => 'warning', text: () => 'capability unknown' });
  process.stderr.emit('data', Buffer.from('HAIRUIBO_PRM_E_0008 expected read-only rejection'));
  process.emit('exit', 0);
  assert.deepEqual(monitor.assertClean(), { pageErrors: 0, consoleErrors: 0, fatalErrors: 0 });
  assert.equal(page.listenerCount('pageerror'), 1);
  const second = new EventEmitter();
  application.emit('window', second);
  second.emit('pageerror', new Error('restart failure'));
  assert.throws(() => monitor.assertClean(), /restart failure/);
});

for (const kind of ['pageerror', 'console', 'crash', 'stderr', 'exit', 'signal']) {
  test(`monitor fails acceptance on ${kind}`, () => {
    const { page, process, monitor } = fixture();
    if (kind === 'console')
      page.emit('console', { type: () => 'error', text: () => 'console failure' });
    else if (kind === 'stderr')
      process.stderr.emit('data', Buffer.from('FATAL ERROR: native failure'));
    else if (kind === 'exit') process.emit('exit', 7);
    else if (kind === 'signal') process.emit('exit', null, 'SIGSEGV');
    else page.emit(kind, new Error('renderer failure'));
    assert.throws(() => monitor.assertClean(), /Electron runtime errors/);
  });
}
