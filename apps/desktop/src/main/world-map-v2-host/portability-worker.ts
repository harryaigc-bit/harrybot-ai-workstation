/**
 * Portability worker of the production host: one bounded job in its own thread and its own SQLite
 * connection. Session jobs (package export, template add, publication) reuse the engine's operations
 * unchanged; the two jobs that create a map in the open project (package import, template instance) use
 * the identity Main chose in advance, so the saved document belongs to the real project.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import { importNativePackage } from '../../../../../packages/database/src/world-map-v2/native-package';
import { GlobalTemplateLibrary } from '../../../../../packages/database/src/world-map-v2/template-library';
import { PortabilityOperations } from '../world-map-v2/portability-operations';
import type { PortabilityWorkerPaths } from './portability-service';

interface JobInput {
  paths: PortabilityWorkerPaths;
  input: unknown;
  authority: Omit<WorldMapStorageAuthority, 'active'>;
  cancel: SharedArrayBuffer;
}
const job = workerData as JobInput;
const cancelled = new Int32Array(job.cancel),
  active = (): boolean => Atomics.load(cancelled, 0) === 0;
let database: ReturnType<typeof openStandaloneWorldMapDatabase> | null = null;
try {
  if (!active()) throw new Error('CANCELLED');
  database = openStandaloneWorldMapDatabase(
    job.paths.filename,
    job.paths.resources,
    job.paths.nativeBinding || undefined,
  );
  const signal = new Proxy(new AbortController().signal, {
    get(target, key) {
      return key === 'aborted' ? !active() : (Reflect.get(target, key, target) as unknown);
    },
  });
  const options = {
    signal,
    onProgress: (progress: unknown) => parentPort?.postMessage({ progress }),
  };
  const authority: WorldMapStorageAuthority = { ...job.authority, active };
  const request = job.input as Record<string, unknown>;
  const kind = request['kind'];
  if (kind === 'IMPORT_PACKAGE' || kind === 'IMPORT_TEMPLATE') {
    if (!authority.writable) throw new Error('READ_ONLY');
    const acknowledgments =
      kind === 'IMPORT_PACKAGE'
        ? importNativePackage(
            database.db,
            database.store,
            authority,
            request['bytes'] as Uint8Array,
            options,
          )
        : new GlobalTemplateLibrary(job.paths.libraryRoot).instantiate(
            request['id'] as string,
            database.db,
            database.store,
            authority,
            options,
          );
    const latest = acknowledgments.at(-1);
    if (!latest) throw new Error('EMPTY_IMPORT');
    parentPort?.postMessage({
      result: { revision: latest.revision, historyCount: acknowledgments.length },
    });
  } else {
    const operations = new PortabilityOperations(
      database.db,
      database.store,
      job.paths.libraryRoot,
      job.paths.artifactRoot,
      options,
    );
    operations.grant(authority);
    parentPort?.postMessage({ result: operations.dispatch(request) });
  }
} catch (error) {
  parentPort?.postMessage({ error: String(error) });
} finally {
  database?.close();
}
