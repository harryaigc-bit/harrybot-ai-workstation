import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PagingService } from './paging-service';
import type {
  DraftResource,
  DraftJournal,
} from '../../../../../packages/database/src/world-map-v2/draft-resource-types';
const scope = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
  sessionEpoch: '00000000-0000-4000-8000-000000000099',
};
async function fixture() {
  const root = resolve(process.cwd(), '../../.tmp/safety/paging-service-tests');
  await mkdir(root, { recursive: true });
  return new PagingService(await mkdtemp(resolve(root, 'case-')), () => true);
}
describe('Main-owned paging capability', () => {
  it('binds chunk and journal IPC to trusted current scope and reachable hashes', async () => {
    const service = await fixture();
    service.grant(scope);
    const send = (kind: string, fields: Record<string, unknown> = {}): Promise<unknown> =>
      service.dispatch({ kind, sessionEpoch: scope.sessionEpoch, ...fields });
    await expect(send('RESOURCE_PUT', { bytes: new Uint8Array(262145) })).rejects.toThrow('BUDGET');
    await expect(
      send('RESOURCE_PUT', { bytes: new Uint8Array([1]), path: 'C:/escape' }),
    ).rejects.toThrow('FIELDS');
    await expect(send('JOURNAL_READ', { projectId: crypto.randomUUID() })).rejects.toThrow(
      'FIELDS',
    );
    const descriptor = (await send('RESOURCE_PUT', {
      bytes: new Uint8Array([1, 2]),
    })) as DraftResource;
    expect(await send('RESOURCE_LOAD', { descriptor })).toEqual(new Uint8Array([1, 2]));
    await expect(
      send('RESOURCE_LOAD', { descriptor: { ...descriptor, hash: '0'.repeat(64) } }),
    ).rejects.toThrow('REFERENCE');
    await expect(
      send('COMMIT', {
        expected: null,
        next: 0,
        pages: [],
        metadata: { extension: { resourceRoots: [{ ...descriptor, byteLength: 1 }] } },
      }),
    ).rejects.toThrow('SIZE');
    const journal = (await send('JOURNAL_COMMIT', {
      expected: null,
      value: {
        operationId: crypto.randomUUID(),
        state: 'PREPARING',
        roots: [descriptor],
        payload: {},
      },
    })) as DraftJournal;
    expect(await send('JOURNAL_READ')).toEqual(journal);
    await expect(send('JOURNAL_COMMIT', { expected: null, value: journal.value })).rejects.toThrow(
      'CONFLICT',
    );
    service.grant({ ...scope, projectId: crypto.randomUUID() });
    await expect(send('RESOURCE_LOAD', { descriptor })).rejects.toThrow('REFERENCE');
    expect(await send('JOURNAL_READ')).toBeNull();
  });
  it('preserves the disk session quota across service restarts', async () => {
    const service = await fixture();
    for (let i = 0; i < 8; i++) {
      const s = { ...scope, sessionEpoch: crypto.randomUUID() };
      service.grant(s);
      await service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: s.sessionEpoch });
    }
    service.close();
    const reopened = new PagingService(service.root, () => true);
    reopened.grant(scope);
    await expect(
      reopened.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).rejects.toThrow('PERSISTED_SESSION_QUOTA');
  });
  it('permanently revokes pending old grants even when the same scope is resumed', async () => {
    const service = await fixture();
    service.grant(scope);
    const pending = service.dispatch({
      kind: 'COMMIT',
      sessionEpoch: scope.sessionEpoch,
      expected: null,
      next: 0,
      pages: [{ id: '0,0', bytes: new Uint8Array(327680) }],
    });
    service.grant({ ...scope, sessionEpoch: crypto.randomUUID() });
    service.grant(scope);
    await expect(pending).rejects.toThrow('REVOKED');
    expect(
      await service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).toBeNull();
  });
  it('rejects renderer paths, stale epochs and ungranted operations', async () => {
    const service = await fixture();
    await expect(
      service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).rejects.toThrow('REVOKED');
    service.grant(scope);
    await expect(
      service.dispatch({
        kind: 'READ_MANIFEST',
        sessionEpoch: scope.sessionEpoch,
        path: 'C:/escape',
      }),
    ).rejects.toThrow('FIELDS');
    await expect(
      service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: crypto.randomUUID() }),
    ).rejects.toThrow('STALE');
    expect(
      await service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).toBeNull();
    service.close();
    await expect(
      service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).rejects.toThrow('REVOKED');
  });
  it('binds descriptor identity and version and isolates project/session roots', async () => {
    const service = await fixture();
    service.grant(scope);
    const head = (await service.dispatch({
      kind: 'COMMIT',
      sessionEpoch: scope.sessionEpoch,
      expected: null,
      next: 0,
      pages: [{ id: '-1,0', bytes: new Uint8Array(327680) }],
    })) as { pages: { id: string; hash: string; version: number; byteLength: number }[] };
    const descriptor = head.pages[0]!;
    for (const invalid of [
      { ...descriptor, version: 99 },
      { ...descriptor, id: '0,0' },
      { ...descriptor, hash: '0'.repeat(64) },
    ])
      await expect(
        service.dispatch({ kind: 'LOAD', sessionEpoch: scope.sessionEpoch, descriptor: invalid }),
      ).rejects.toThrow('VERSION');
    expect(
      (
        (await service.dispatch({
          kind: 'LOAD',
          sessionEpoch: scope.sessionEpoch,
          descriptor,
        })) as Uint8Array
      ).byteLength,
    ).toBe(327680);
    service.grant({ ...scope, projectId: crypto.randomUUID(), sessionEpoch: crypto.randomUUID() });
    await expect(
      service.dispatch({ kind: 'LOAD', sessionEpoch: scope.sessionEpoch, descriptor }),
    ).rejects.toThrow('STALE');
    service.grant(scope);
    expect(
      (
        (await service.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch })) as {
          pages: unknown[];
        }
      ).pages,
    ).toHaveLength(1);
  });
});
