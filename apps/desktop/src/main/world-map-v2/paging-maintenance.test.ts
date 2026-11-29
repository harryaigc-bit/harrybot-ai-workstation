import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PagingService } from './paging-service';

const scope = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
  sessionEpoch: '00000000-0000-4000-8000-000000000099',
};
async function fixture() {
  const base = resolve(process.cwd(), '../../.tmp/unified/paging-maintenance');
  await mkdir(base, { recursive: true });
  return new PagingService(await mkdtemp(resolve(base, 'case-')), () => true);
}

describe('Main controlled draft maintenance capability', () => {
  it('requires current epoch, CAS and dedicated roots while preserving saved resources', async () => {
    const service = await fixture();
    service.grant(scope);
    const commit = (expected: number | null, next: number, value: number, initialized = true) =>
      service.dispatch({
        kind: 'COMMIT',
        sessionEpoch: scope.sessionEpoch,
        expected,
        next,
        pages: [
          { id: '0,0', bytes: new Uint8Array(327680).fill(value), expectedVersion: expected },
        ],
        metadata: { pagingVersion: 1, initialized },
      });
    await commit(null, 0, 1);
    await commit(0, 1, 2);
    const request = {
      kind: 'MAINTAIN',
      sessionEpoch: scope.sessionEpoch,
      maintenance: { expectedDraftRevision: 1 },
    };
    await expect(service.dispatch({ ...request, path: 'C:/saved-resource-store' })).rejects.toThrow(
      'FIELDS',
    );
    await expect(
      service.dispatch({
        ...request,
        maintenance: { ...request.maintenance, root: 'C:/saved-resource-store' },
      }),
    ).rejects.toThrow('MAINTENANCE');
    await expect(
      service.dispatch({ ...request, sessionEpoch: crypto.randomUUID() }),
    ).rejects.toThrow('STALE');
    await expect(
      service.dispatch({ ...request, maintenance: { expectedDraftRevision: 0 } }),
    ).rejects.toThrow('REVISION_CONFLICT');
    // A saved resource directory is deliberately outside the Main draft root.
    const saved = resolve(service.root, '..', `${crypto.randomUUID()}-saved-resource`);
    await writeFile(saved, 'saved revision bytes');
    expect(await service.dispatch(request)).toMatchObject({
      removedPages: 1,
      discardedIncompleteSeed: false,
    });
    expect(await readFile(saved, 'utf8')).toBe('saved revision bytes');
    await expect(
      service.dispatch({
        ...request,
        maintenance: { expectedDraftRevision: 1, discardIncompleteSeed: true },
      }),
    ).rejects.toThrow('NOT_INCOMPLETE');
    service.close();
    await expect(service.dispatch(request)).rejects.toThrow('REVOKED');
  });

  it('allows an explicit incomplete-seed discard and reseed after service restart', async () => {
    const service = await fixture();
    service.grant(scope);
    await service.dispatch({
      kind: 'COMMIT',
      sessionEpoch: scope.sessionEpoch,
      expected: null,
      next: 0,
      pages: [{ id: '0,0', bytes: new Uint8Array(327680) }],
      metadata: { pagingVersion: 1, initialized: false },
    });
    service.close();
    const restarted = new PagingService(service.root, () => true);
    restarted.grant(scope);
    expect(
      await restarted.dispatch({
        kind: 'MAINTAIN',
        sessionEpoch: scope.sessionEpoch,
        maintenance: { expectedDraftRevision: 0, discardIncompleteSeed: true },
      }),
    ).toMatchObject({ removedPages: 1, discardedIncompleteSeed: true });
    expect(
      await restarted.dispatch({ kind: 'READ_MANIFEST', sessionEpoch: scope.sessionEpoch }),
    ).toBeNull();
    expect(
      await restarted.dispatch({
        kind: 'COMMIT',
        sessionEpoch: scope.sessionEpoch,
        expected: null,
        next: 0,
        pages: [{ id: '0,0', bytes: new Uint8Array(327680).fill(2) }],
        metadata: { pagingVersion: 1, initialized: true },
      }),
    ).toMatchObject({ draftRevision: 0 });
  });
});
