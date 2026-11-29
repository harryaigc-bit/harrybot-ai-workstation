import { join } from 'node:path';
import { DraftPageFiles, isMissing } from './draft-page-files';
import { DraftResourceStore } from './draft-resource-store';
import { metadataResourceRoots } from './draft-resource-types';
import {
  DRAFT_PAGE_BYTES,
  MAX_DRAFT_DISK_BYTES,
  MAX_DRAFT_PAGES,
  MAX_DRAFT_MANIFEST_BYTES,
  assertDescriptor,
  assertPageId,
  draftHash,
  encodeManifest,
  isRecord,
  parseDraftManifest,
  scopeKey,
  type DraftPageDescriptor,
  type DraftPageManifest,
  type DraftPageScope,
  type DraftPageStoreOptions,
  type DraftPageWrite,
  type DraftPageMaintenance,
  type DraftPageMaintenanceResult,
} from './draft-page-types';

// Main owns the only writer process. Shared root queues also serialize separate
// adapter instances; the persisted head remains the authoritative CAS value.
const rootQueues = new Map<string, Promise<void>>();

export class DraftPageDiskStore {
  private readonly files: DraftPageFiles;
  private readonly identity: string;
  private readonly boundScope: DraftPageScope;
  private readonly maxDiskBytes: number;
  private initialized = false;
  readonly resources: DraftResourceStore;

  constructor(
    root: string,
    scope: DraftPageScope,
    private readonly options: DraftPageStoreOptions = {},
  ) {
    this.identity = scopeKey(scope);
    this.boundScope = { ...scope };
    this.files = new DraftPageFiles(root, scope);
    this.maxDiskBytes = options.maxDiskBytes ?? MAX_DRAFT_DISK_BYTES;
    if (
      !Number.isSafeInteger(this.maxDiskBytes) ||
      this.maxDiskBytes < 1 ||
      this.maxDiskBytes > MAX_DRAFT_DISK_BYTES
    )
      throw new Error('INVALID_DRAFT_DISK_BUDGET');
    this.resources = new DraftResourceStore(
      this.files,
      this.boundScope,
      this.identity,
      this.maxDiskBytes,
      options,
      (s, signal) => this.check(s, signal),
      (operation) => this.locked(operation),
      () => this.head(),
    );
  }
  private check(scope: DraftPageScope, signal?: AbortSignal): void {
    if (scopeKey(scope) !== this.identity) throw new Error('SCOPE_MISMATCH');
    if (signal?.aborted) throw new Error('DRAFT_ABORTED');
    if (this.options.active && !this.options.active()) throw new Error('DRAFT_REVOKED');
  }
  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? this.files.root.toLowerCase() : this.files.root;
    const previous = rootQueues.get(key) ?? Promise.resolve();
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => held);
    rootQueues.set(key, queued);
    await previous;
    try {
      if (!this.initialized) {
        await this.files.initialize();
        this.initialized = true;
      }
      await this.files.assertSafe();
      return await operation();
    } finally {
      release();
      if (rootQueues.get(key) === queued) rootQueues.delete(key);
    }
  }
  private async head(): Promise<DraftPageManifest | null> {
    const raw = await this.files.readHead();
    return raw === null ? null : parseDraftManifest(raw, this.identity);
  }
  async readManifest(
    scope: DraftPageScope,
    signal?: AbortSignal,
  ): Promise<DraftPageManifest | null> {
    this.check(scope, signal);
    return this.locked(async () => {
      this.check(scope, signal);
      const manifest = await this.head();
      this.check(scope, signal);
      return manifest;
    });
  }
  /** Descriptors originate in trusted Main manifests/history, never renderer paths.
   * Historical descriptors remain readable until explicit maintenance omits them. */
  async load(
    scope: DraftPageScope,
    descriptor: DraftPageDescriptor,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    this.check(scope, signal);
    assertDescriptor(descriptor);
    const reference = { ...descriptor };
    return this.locked(async () => {
      this.check(scope, signal);
      const bytes = await this.files.readPage(reference.hash);
      this.check(scope, signal);
      return bytes;
    });
  }
  async commit(
    scope: DraftPageScope,
    expectedDraftRevision: number | null,
    nextDraftRevision: number,
    pages: readonly DraftPageWrite[],
    signal?: AbortSignal,
    metadata?: Readonly<Record<string, unknown>>,
  ): Promise<DraftPageManifest> {
    this.check(scope, signal);
    if (
      !Number.isSafeInteger(nextDraftRevision) ||
      nextDraftRevision < 0 ||
      (expectedDraftRevision !== null &&
        (!Number.isSafeInteger(expectedDraftRevision) || expectedDraftRevision < 0)) ||
      nextDraftRevision !== (expectedDraftRevision === null ? 0 : expectedDraftRevision + 1)
    )
      throw new Error('INVALID_DRAFT_REVISION');
    if (pages.length > MAX_DRAFT_PAGES) throw new Error('DRAFT_PAGE_BUDGET');
    const ids = new Set<string>();
    const copied = pages.map((page) => {
      assertPageId(page.id);
      if (ids.has(page.id)) throw new Error('DUPLICATE_PAGE');
      ids.add(page.id);
      if (!(page.bytes instanceof Uint8Array) || page.bytes.byteLength !== DRAFT_PAGE_BYTES)
        throw new Error('PAGE_SIZE');
      if (
        page.expectedVersion !== undefined &&
        page.expectedVersion !== null &&
        (!Number.isSafeInteger(page.expectedVersion) || page.expectedVersion < 0)
      )
        throw new Error('INVALID_PAGE_VERSION');
      return { ...page, bytes: Uint8Array.from(page.bytes) };
    });
    // Snapshot metadata before any asynchronous work, just like page bytes.
    const supplied = encodeManifest({
      schemaVersion: 1,
      scope: this.boundScope,
      draftRevision: nextDraftRevision,
      pages: [],
      ...(metadata === undefined ? {} : { metadata }),
    });
    const copiedMetadata = parseDraftManifest(supplied, this.identity).metadata;
    let replacementIds: Set<string> | undefined;
    if (copiedMetadata?.['pageSetReplacement'] === true) {
      const layout = copiedMetadata['layout'];
      if (
        copiedMetadata['pagingVersion'] !== 1 ||
        copiedMetadata['initialized'] !== true ||
        !isRecord(layout) ||
        !Array.isArray(layout['pageIds']) ||
        layout['pageIds'].length < 1 ||
        layout['pageIds'].length > MAX_DRAFT_PAGES
      )
        throw new Error('INVALID_DRAFT_PAGE_REPLACEMENT');
      replacementIds = new Set<string>();
      for (const id of layout['pageIds']) {
        assertPageId(id);
        if (replacementIds.has(id)) throw new Error('DUPLICATE_PAGE');
        replacementIds.add(id);
      }
      for (const page of copied) {
        if (!replacementIds.has(page.id)) throw new Error('INVALID_DRAFT_PAGE_REPLACEMENT');
      }
    }
    return this.locked(async () => {
      this.check(scope, signal);
      const current = await this.head();
      if ((current?.draftRevision ?? null) !== expectedDraftRevision)
        throw new Error('DRAFT_REVISION_CONFLICT');
      const descriptors = new Map(current?.pages.map((page) => [page.id, page]));
      const publications = new Map<string, Uint8Array>();
      for (const page of copied) {
        const previous = descriptors.get(page.id);
        if (
          page.expectedVersion !== undefined &&
          page.expectedVersion !== (previous?.version ?? null)
        )
          throw new Error('PAGE_VERSION_CONFLICT');
        const version = (previous?.version ?? -1) + 1;
        if (!Number.isSafeInteger(version)) throw new Error('INVALID_PAGE_VERSION');
        const hash = draftHash(page.bytes);
        descriptors.set(page.id, { id: page.id, hash, version, byteLength: DRAFT_PAGE_BYTES });
        publications.set(hash, page.bytes);
      }
      if (replacementIds) {
        for (const id of replacementIds) {
          if (!descriptors.has(id)) throw new Error('MISSING_REPLACEMENT_PAGE');
        }
        for (const id of descriptors.keys()) {
          if (!replacementIds.has(id)) descriptors.delete(id);
        }
      }
      if (descriptors.size > MAX_DRAFT_PAGES) throw new Error('DRAFT_PAGE_BUDGET');
      const next: DraftPageManifest = {
        schemaVersion: 1,
        scope: { ...this.boundScope },
        draftRevision: nextDraftRevision,
        pages: [...descriptors.values()].sort((left, right) => left.id.localeCompare(right.id)),
        ...((copiedMetadata ?? current?.metadata) === undefined
          ? {}
          : { metadata: copiedMetadata ?? current?.metadata }),
      };
      const encoded = encodeManifest(next);
      await this.resources.verify(metadataResourceRoots(next.metadata));
      const missing = new Map<string, Uint8Array>();
      for (const [hash, bytes] of publications) {
        try {
          await this.files.readPage(hash);
        } catch (error) {
          if (!isMissing(error)) throw error;
          missing.set(hash, bytes);
        }
      }
      const additional = missing.size * DRAFT_PAGE_BYTES + Buffer.byteLength(encoded);
      if ((await this.files.usedBytes()) + additional > this.maxDiskBytes)
        throw new Error('DRAFT_DISK_BUDGET');
      for (const [hash, bytes] of missing) {
        this.check(scope, signal);
        const staged = await this.files.stage(bytes);
        this.options.fault?.('staged');
        this.check(scope, signal);
        await this.files.publish(staged, join(this.files.pages, hash), () =>
          this.check(scope, signal),
        );
        this.options.fault?.('pagePublished');
      }
      this.check(scope, signal);
      const stagedHead = await this.files.stage(encoded);
      this.options.fault?.('beforeHead');
      this.check(scope, signal);
      await this.files.publish(stagedHead, join(this.files.root, 'head.json'), () =>
        this.check(scope, signal),
      );
      // After the atomic head publication the operation committed. Cancellation
      // cannot turn that acknowledgement into an apparent failed transaction.
      this.options.fault?.('afterHead');
      return next;
    });
  }
  async recover(scope: DraftPageScope, signal?: AbortSignal): Promise<{ removedStaging: number }> {
    this.check(scope, signal);
    return this.locked(async () => {
      this.check(scope, signal);
      const current = await this.head();
      await this.resources.verify(await this.resources.roots(current));
      for (const descriptor of current?.pages ?? []) {
        this.check(scope, signal);
        await this.files.readPage(descriptor.hash);
      }
      this.check(scope, signal);
      const removedStaging = await this.files.cleanStaging(() => this.check(scope, signal));
      // No page GC: undo/history may retain old immutable descriptors. Both
      // retained and crash-orphaned pages count against the hard disk quota.
      return { removedStaging };
    });
  }
  /** Explicit temporary-draft maintenance. Callers retain every manifest needed
   * by undo/history. This never traverses the saved revision/resource store. */
  async maintain(
    scope: DraftPageScope,
    request: DraftPageMaintenance,
    signal?: AbortSignal,
  ): Promise<DraftPageMaintenanceResult> {
    this.check(scope, signal);
    const input: unknown = request;
    if (
      !isRecord(input) ||
      Object.keys(input).some(
        (key) =>
          ![
            'expectedDraftRevision',
            'retainedManifests',
            'discardIncompleteSeed',
            'releaseUploadPins',
            'expectedJournalGeneration',
          ].includes(key),
      ) ||
      (input['expectedDraftRevision'] !== null &&
        (typeof input['expectedDraftRevision'] !== 'number' ||
          !Number.isSafeInteger(input['expectedDraftRevision']) ||
          input['expectedDraftRevision'] < 0)) ||
      (input['discardIncompleteSeed'] !== undefined &&
        typeof input['discardIncompleteSeed'] !== 'boolean') ||
      (input['releaseUploadPins'] !== undefined &&
        typeof input['releaseUploadPins'] !== 'boolean') ||
      (input['expectedJournalGeneration'] !== undefined &&
        input['expectedJournalGeneration'] !== null &&
        (typeof input['expectedJournalGeneration'] !== 'number' ||
          !Number.isSafeInteger(input['expectedJournalGeneration']) ||
          input['expectedJournalGeneration'] < 0)) ||
      (input['retainedManifests'] !== undefined && !Array.isArray(input['retainedManifests']))
    )
      throw new Error('INVALID_DRAFT_MAINTENANCE');
    const expected = request.expectedDraftRevision;
    const discard = request.discardIncompleteSeed === true;
    const manifests = request.retainedManifests ?? [];
    if (manifests.length > MAX_DRAFT_PAGES) throw new Error('DRAFT_RETENTION_BUDGET');
    let retainedBytes = 0;
    const retained = manifests.map((manifest) => {
      const encoded = encodeManifest(manifest);
      retainedBytes += Buffer.byteLength(encoded);
      if (retainedBytes > MAX_DRAFT_MANIFEST_BYTES) throw new Error('DRAFT_RETENTION_BUDGET');
      return parseDraftManifest(encoded, this.identity);
    });
    return this.locked(async () => {
      this.check(scope, signal);
      const current = await this.head();
      if ((current?.draftRevision ?? null) !== expected) throw new Error('DRAFT_REVISION_CONFLICT');
      if (
        discard &&
        current &&
        !(current.metadata?.['pagingVersion'] === 1 && current.metadata['initialized'] === false)
      )
        throw new Error('DRAFT_NOT_INCOMPLETE_SEED');
      const keep = new Set<string>();
      for (const manifest of [...retained, ...(!discard && current ? [current] : [])]) {
        for (const descriptor of manifest.pages) keep.add(descriptor.hash);
      }
      // Fail closed before any deletion if a retained resource is missing or
      // corrupt, or the temporary root contains unexpected files/links.
      const beforeBytes = await this.files.usedBytes();
      for (const hash of keep) {
        this.check(scope, signal);
        await this.files.readPage(hash);
      }
      // Keep the old head's resource roots until its removal is durable; a crash
      // during collection must never leave that head pointing to missing bytes.
      await this.resources.collect(
        current,
        retained,
        request.releaseUploadPins === true,
        request.expectedJournalGeneration,
        () => this.check(scope, signal),
      );
      this.check(scope, signal);
      if (discard && current) {
        // Remove the incomplete head first. A process crash then leaves a clean
        // absent seed plus harmless orphan blobs, which maintenance can retry.
        await this.files.discardHead(() => this.check(scope, signal));
        this.options.fault?.('headDiscarded');
      }
      const removedStaging = await this.files.cleanStaging(() => this.check(scope, signal));
      const removedPages = await this.files.collectPages(
        keep,
        () => this.check(scope, signal),
        () => this.options.fault?.('pageCollected'),
      );
      return {
        removedStaging,
        removedPages,
        reclaimedBytes: beforeBytes - (await this.files.usedBytes()),
        discardedIncompleteSeed: discard && current !== null,
      };
    });
  }
}
