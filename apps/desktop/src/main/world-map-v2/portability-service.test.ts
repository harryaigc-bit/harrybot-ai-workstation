import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
const fakes = vi.hoisted(() => ({
  workers: [] as { emit: (kind: string, value: unknown) => boolean; cancel: SharedArrayBuffer }[],
}));
vi.mock('node:worker_threads', () => ({
  Worker: class extends EventEmitter {
    readonly cancel: SharedArrayBuffer;
    constructor(_path: string, options: { workerData: { cancel: SharedArrayBuffer } }) {
      super();
      this.cancel = options.workerData.cancel;
      fakes.workers.push(this);
    }
    terminate(): Promise<number> {
      return Promise.resolve(0);
    }
  },
}));
import { PortabilityService } from './portability-service';
const paths = {
  filename: 'unused',
  resources: 'unused',
  libraryRoot: 'unused',
  artifactRoot: 'unused',
  workerFile: 'unused',
  nativeBinding: 'unused',
};
const authority = () => ({
  projectId: crypto.randomUUID(),
  worldMapId: crypto.randomUUID(),
  documentId: crypto.randomUUID(),
  sessionEpoch: crypto.randomUUID(),
  writable: true,
  active: () => true,
});
describe('background portability scope and cancellation', () => {
  it('cancels and rejects a cross-project reply even when an epoch is incorrectly reused', async () => {
    const service = new PortabilityService(paths),
      a = authority();
    service.grant(a);
    const pending = service.dispatch({
        kind: 'PACKAGE_EXPORT',
        sessionEpoch: a.sessionEpoch,
        currentOnly: false,
      }),
      worker = fakes.workers.at(-1);
    if (!worker) throw new Error('worker');
    service.grant({ ...a, projectId: crypto.randomUUID() });
    expect(Atomics.load(new Int32Array(worker.cancel), 0)).toBe(1);
    worker.emit('message', { result: new Uint8Array([1]) });
    await expect(pending).rejects.toThrow('STALE_PORTABILITY_RESULT');
  });
  it('permits reconnecting the same exact scope and forwards scoped progress and completed results', async () => {
    const progress = vi.fn(),
      service = new PortabilityService(paths, progress),
      a = authority();
    service.grant(a);
    const pending = service.dispatch({ kind: 'TEMPLATE_LIST', sessionEpoch: a.sessionEpoch }),
      worker = fakes.workers.at(-1);
    if (!worker) throw new Error('worker');
    service.grant({ ...a });
    worker.emit('message', { progress: { completed: 1, total: 2 } });
    worker.emit('message', { result: [] });
    expect(await pending).toEqual([]);
    expect(progress).toHaveBeenCalledWith({
      sessionEpoch: a.sessionEpoch,
      progress: { completed: 1, total: 2 },
    });
  });
  it('delivers cancellation without accepting caller paths or starting a second overlapping worker', async () => {
    const service = new PortabilityService(paths),
      a = authority();
    service.grant(a);
    const pending = service.dispatch({
        kind: 'PACKAGE_EXPORT',
        sessionEpoch: a.sessionEpoch,
        currentOnly: false,
      }),
      worker = fakes.workers.at(-1);
    if (!worker) throw new Error('worker');
    await expect(
      service.dispatch({ kind: 'TEMPLATE_LIST', sessionEpoch: a.sessionEpoch }),
    ).rejects.toThrow('BUSY');
    expect(await service.dispatch({ kind: 'CANCEL', sessionEpoch: a.sessionEpoch })).toBe(true);
    expect(Atomics.load(new Int32Array(worker.cancel), 0)).toBe(1);
    worker.emit('message', { error: 'PACKAGE_CANCELLED' });
    await expect(pending).rejects.toThrow('CANCELLED');
    await expect(
      service.dispatch({ kind: 'CANCEL', sessionEpoch: a.sessionEpoch, path: 'C:/real' }),
    ).rejects.toThrow('INVALID_PORTABILITY_REQUEST');
  });
});
