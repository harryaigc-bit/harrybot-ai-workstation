import { resolve } from 'node:path';
import { assertPagingQuota } from './paging-quota';
import { DraftPageDiskStore } from '../../../../../packages/database/src/world-map-v2/draft-page-store';
import {
  assertDraftScope,
  assertDescriptor,
  scopeKey,
  type DraftPageScope,
  type DraftPageWrite,
  type DraftPageMaintenance,
  type DraftPageStoreOptions,
} from '../../../../../packages/database/src/world-map-v2/draft-page-types';
import {
  assertResource,
  type DraftJournalValue,
} from '../../../../../packages/database/src/world-map-v2/draft-resource-types';

/** Main owns roots and capabilities. Renderer messages contain no paths or roots. */
export class PagingService {
  private grantScope: DraftPageScope | null = null;
  private alive = true;
  private generation = 0;
  private readonly scopes = new Set<string>();
  private stores = new Map<string, { store: DraftPageDiskStore; generation: number }>();
  constructor(
    readonly root: string,
    private readonly active: () => boolean,
    private readonly storeOptions: Pick<DraftPageStoreOptions, 'fault'> = {},
  ) {}
  grant(scope: DraftPageScope): void {
    assertDraftScope(scope);
    const key = scopeKey(scope);
    if (!this.scopes.has(key) && this.scopes.size >= 8) throw new Error('PAGING_SESSION_QUOTA');
    if (!this.grantScope || scopeKey(this.grantScope) !== key) this.generation++;
    this.scopes.add(key);
    this.grantScope = { ...scope };
  }
  close(): void {
    this.alive = false;
    this.grantScope = null;
    this.stores.clear();
  }
  async dispatch(input: unknown): Promise<unknown> {
    const scope = this.grantScope;
    if (!scope || !this.alive || !this.active()) throw new Error('PAGING_REVOKED');
    if (typeof input !== 'object' || input === null || Array.isArray(input))
      throw new Error('INVALID_PAGING_REQUEST');
    const r = input as Record<string, unknown>,
      kind = r['kind'];
    if (r['sessionEpoch'] !== scope.sessionEpoch) throw new Error('STALE_EPOCH');
    const fields =
      kind === 'LOAD'
        ? ['descriptor']
        : kind === 'RESOURCE_PUT'
          ? ['bytes']
          : kind === 'RESOURCE_LOAD'
            ? ['descriptor']
            : kind === 'JOURNAL_COMMIT'
              ? ['expected', 'value']
              : kind === 'COMMIT'
                ? ['expected', 'next', 'pages', 'metadata']
                : kind === 'MAINTAIN'
                  ? ['maintenance']
                  : [];
    if (Object.keys(r).some((k) => !['kind', 'sessionEpoch', ...fields].includes(k)))
      throw new Error('INVALID_PAGING_FIELDS');
    const key = scopeKey(scope),
      generation = this.generation,
      current = (): boolean =>
        this.alive &&
        this.generation === generation &&
        this.active() &&
        this.grantScope !== null &&
        scopeKey(this.grantScope) === key;
    let retained = this.stores.get(key);
    if (!retained || retained.generation !== generation) {
      await assertPagingQuota(this.root, scope);
      if (!current()) throw new Error('PAGING_REVOKED');
      const store = new DraftPageDiskStore(
        resolve(this.root, scope.projectId, scope.worldMapId, scope.documentId, scope.sessionEpoch),
        scope,
        { ...this.storeOptions, active: current, maxDiskBytes: 64 * 1024 * 1024 },
      );
      retained = { store, generation };
      this.stores.set(key, retained);
    }
    const store = retained.store;
    let result: unknown;
    if (kind === 'READ_MANIFEST') result = await store.readManifest(scope);
    else if (kind === 'RESOURCE_PUT')
      result = await store.resources.put(scope, r['bytes'] as Uint8Array);
    else if (kind === 'RESOURCE_LOAD') {
      assertResource(r['descriptor']);
      result = await store.resources.load(scope, r['descriptor']);
    } else if (kind === 'JOURNAL_READ') result = await store.resources.readJournal(scope);
    else if (kind === 'JOURNAL_COMMIT')
      result = await store.resources.commitJournal(
        scope,
        r['expected'] as number | null,
        r['value'] as DraftJournalValue | null,
      );
    else if (kind === 'LOAD') {
      assertDescriptor(r['descriptor']);
      const descriptor = r['descriptor'];
      const head = await store.readManifest(scope);
      if (
        !head?.pages.some(
          (p) =>
            p.id === descriptor.id &&
            p.hash === descriptor.hash &&
            p.version === descriptor.version,
        )
      )
        throw new Error('PAGING_PAGE_VERSION_MISMATCH');
      result = await store.load(scope, descriptor);
    } else if (kind === 'RECOVER') result = await store.recover(scope);
    else if (kind === 'MAINTAIN')
      result = await store.maintain(scope, r['maintenance'] as DraftPageMaintenance);
    else if (kind === 'COMMIT')
      result = await store.commit(
        scope,
        r['expected'] as number | null,
        r['next'] as number,
        r['pages'] as DraftPageWrite[],
        undefined,
        r['metadata'] as Record<string, unknown> | undefined,
      );
    else throw new Error('INVALID_PAGING_OPERATION');
    if (!current()) throw new Error('PAGING_REVOKED');
    return result;
  }
}
