/**
 * Runs one portability job at a time in a worker thread. A job is either session-bound (the engine's
 * package export / template add / publication for the map the editor has open) or a system job that
 * creates a map from a package or template with an identity Main issued.
 */
import { Worker } from 'node:worker_threads';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';

export interface PortabilityWorkerPaths {
  filename: string;
  resources: string;
  libraryRoot: string;
  artifactRoot: string;
  workerFile: string;
  /** Empty = the default native binding of the running application. */
  nativeBinding: string;
}

const scopeKey = (a: WorldMapStorageAuthority | null): string =>
  a ? JSON.stringify([a.projectId, a.worldMapId, a.documentId, a.sessionEpoch]) : '';

const SESSION_KINDS = ['PACKAGE_EXPORT', 'TEMPLATE_ADD', 'PUBLISH'] as const;

export class HostPortabilityService {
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
  revoke(): void {
    this.cancel();
    this.#authority = null;
  }
  cancel(): void {
    if (this.#job) Atomics.store(this.#job.cancel, 0, 1);
  }
  get busy(): boolean {
    return this.#job !== null;
  }
  /** Session-bound request from the editor (engine protocol). */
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
    if (!(SESSION_KINDS as readonly string[]).includes(String(input.kind)))
      throw new Error('INVALID_PORTABILITY_REQUEST');
    if (
      'bytes' in input &&
      (!(input.bytes instanceof Uint8Array) || input.bytes.length > 64 * 1024 * 1024)
    )
      throw new Error('PACKAGE_ARCHIVE_BUDGET');
    return this.run(input, a, true);
  }
  /** A job that writes a NEW map into the project; the authority is the identity Main just issued. */
  runSystemJob(
    input: Record<string, unknown>,
    authority: WorldMapStorageAuthority,
  ): Promise<unknown> {
    return this.run(input, authority, false);
  }
  private run(
    input: unknown,
    a: WorldMapStorageAuthority,
    sessionBound: boolean,
  ): Promise<unknown> {
    if (this.#job) return Promise.reject(new Error('PORTABILITY_JOB_BUSY'));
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
        else if (!a.active() || (sessionBound && scopeKey(this.#authority) !== scopeKey(a)))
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
