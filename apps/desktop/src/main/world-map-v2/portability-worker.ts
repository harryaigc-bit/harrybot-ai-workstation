import { parentPort, workerData } from 'node:worker_threads';
import { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { PortabilityOperations } from './portability-operations';
import type { PortabilityWorkerPaths } from './portability-service';
const input = workerData as {
  paths: PortabilityWorkerPaths;
  input: unknown;
  authority: Omit<WorldMapStorageAuthority, 'active'>;
  cancel: SharedArrayBuffer;
};
const cancelled = new Int32Array(input.cancel),
  active = (): boolean => Atomics.load(cancelled, 0) === 0;
let database: ReturnType<typeof openStandaloneWorldMapDatabase> | null = null;
try {
  if (!active()) throw new Error('CANCELLED');
  database = openStandaloneWorldMapDatabase(
    input.paths.filename,
    input.paths.resources,
    input.paths.nativeBinding,
  );
  const signal = new Proxy(new AbortController().signal, {
    get(target, key) {
      return key === 'aborted' ? !active() : (Reflect.get(target, key, target) as unknown);
    },
  });
  const operations = new PortabilityOperations(
    database.db,
    database.store,
    input.paths.libraryRoot,
    input.paths.artifactRoot,
    { signal, onProgress: (progress) => parentPort?.postMessage({ progress }) },
  );
  operations.grant({ ...input.authority, active });
  const result = operations.dispatch(input.input);
  parentPort?.postMessage({ result });
} catch (error) {
  parentPort?.postMessage({ error: String(error) });
} finally {
  database?.close();
}
