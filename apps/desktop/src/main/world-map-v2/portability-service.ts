import { Worker } from 'node:worker_threads';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
const scopeKey = (a: WorldMapStorageAuthority | null): string =>
  a ? JSON.stringify([a.projectId, a.worldMapId, a.documentId, a.sessionEpoch]) : '';
export interface PortabilityWorkerPaths {
  filename: string;
  resources: string;
  libraryRoot: string;
  artifactRoot: string;
  workerFile: string;
  nativeBinding: string;
}
/** One bounded job per isolated window. Cancellation is visible while worker IO is synchronous. */
export class PortabilityService {
  #authority: WorldMapStorageAuthority | null = null;
  #job: { cancel: Int32Array; worker: Worker } | null = null;
  constructor(
    private readonly paths: PortabilityWorkerPaths,
    private readonly progress: (value: unknown) => void = () => {},
  ) {}
  grant(authority: WorldMapStorageAuthority): void {
    if (scopeKey(this.#authority) !== scopeKey(authority)) this.cancel();
    this.#authority = authority;
  }
  cancel(): void {
    if (this.#job) Atomics.store(this.#job.cancel, 0, 1);
  }
  async dispatch(input: unknown): Promise<unknown> {
    const a = this.#authority;
    if (
      !a?.active() ||
      typeof input !== 'object' ||
      input === null ||
      !('sessionEpoch' in input) ||
      input.sessionEpoch !== a.sessionEpoch ||
      !('kind' in input)
    )
      throw new Error('STALE_PORTABILITY_AUTHORITY');
    if (input.kind === 'CANCEL') {
      if (Object.keys(input).some((k) => !['kind', 'sessionEpoch'].includes(k)))
        throw new Error('INVALID_PORTABILITY_REQUEST');
      this.cancel();
      return true;
    }
    if (this.#job) throw new Error('PORTABILITY_JOB_BUSY');
    if (
      ![
        'PACKAGE_EXPORT',
        'PACKAGE_IMPORT',
        'TEMPLATE_ADD',
        'TEMPLATE_LIST',
        'TEMPLATE_COPY',
        'PUBLISH',
      ].includes(String(input.kind))
    )
      throw new Error('INVALID_PORTABILITY_REQUEST');
    if (
      'bytes' in input &&
      (!(input.bytes instanceof Uint8Array) || input.bytes.length > 64 * 1024 * 1024)
    )
      throw new Error('PACKAGE_ARCHIVE_BUDGET');
    const cancel = new Int32Array(new SharedArrayBuffer(4));
    const authority = {
      projectId: a.projectId,
      worldMapId: a.worldMapId,
      documentId: a.documentId,
      sessionEpoch: a.sessionEpoch,
      writable: a.writable,
    };
    return new Promise((resolve, reject) => {
      const worker = new Worker(this.paths.workerFile, {
          workerData: { paths: this.paths, input, authority, cancel: cancel.buffer },
        }),
        job = { worker, cancel };
      this.#job = job;
      const timeout = setTimeout(() => {
        Atomics.store(cancel, 0, 1);
        finish(new Error('PORTABILITY_TIMEOUT'));
      }, 120000);
      const finish = (error: Error | null, result?: unknown): void => {
        if (this.#job !== job) return;
        clearTimeout(timeout);
        this.#job = null;
        void worker.terminate();
        if (error) reject(error);
        else if (scopeKey(this.#authority) !== scopeKey(a) || !a.active())
          reject(new Error('STALE_PORTABILITY_RESULT'));
        else resolve(result);
      };
      worker.on('message', (message: unknown) => {
        if (typeof message !== 'object' || message === null) return;
        if ('progress' in message) {
          this.progress({ sessionEpoch: a.sessionEpoch, ...message });
          return;
        }
        if ('error' in message) finish(new Error(String(message.error)));
        else if ('result' in message) finish(null, message.result);
      });
      worker.once('error', (error) => finish(error));
      worker.once('exit', (code) => {
        if (this.#job === job) finish(new Error('PORTABILITY_WORKER_EXIT_' + code));
      });
    });
  }
}
