import { join } from 'node:path';
import { DraftPageFiles, isMissing } from './draft-page-files';
import {
  draftHash,
  isRecord,
  type DraftPageManifest,
  type DraftPageScope,
  type DraftPageStoreOptions,
} from './draft-page-types';
import {
  MAX_DRAFT_RESOURCE_BYTES,
  PROMOTION_STATES,
  assertResource,
  encodeJournal,
  metadataResourceRoots,
  parseJournal,
  resourceRoots,
  type DraftResource,
  type DraftJournal,
  type DraftJournalValue,
} from './draft-resource-types';

interface UploadPin {
  readonly descriptor: DraftResource;
  readonly journalGeneration: number | null;
}

/** Shares the page authority's root queue, quota and revocable scope. */
export class DraftResourceStore {
  constructor(
    private readonly files: DraftPageFiles,
    private readonly scope: DraftPageScope,
    private readonly identity: string,
    private readonly maxDiskBytes: number,
    private readonly options: DraftPageStoreOptions,
    private readonly check: (scope: DraftPageScope, signal?: AbortSignal) => void,
    private readonly locked: <T>(operation: () => Promise<T>) => Promise<T>,
    private readonly head: () => Promise<DraftPageManifest | null>,
  ) {}

  async journal(): Promise<DraftJournal | null> {
    const raw = await this.files.readRecord('journal.json');
    return raw === null ? null : parseJournal(raw, this.identity);
  }
  private async pins(): Promise<UploadPin[]> {
    const raw = await this.files.readRecord('resource-pins.json');
    const value: unknown = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(value)) {
      throw new Error('INVALID_RESOURCE_PINS');
    }
    const pins = value.map((entry: unknown): UploadPin => {
      if (
        !isRecord(entry) ||
        Object.keys(entry).some((key) => !['descriptor', 'journalGeneration'].includes(key)) ||
        (entry['journalGeneration'] !== null &&
          (typeof entry['journalGeneration'] !== 'number' ||
            !Number.isSafeInteger(entry['journalGeneration']) ||
            entry['journalGeneration'] < 0))
      ) {
        throw new Error('INVALID_RESOURCE_PINS');
      }
      assertResource(entry['descriptor']);
      return {
        descriptor: { ...entry['descriptor'] },
        journalGeneration: entry['journalGeneration'],
      };
    });
    resourceRoots(pins.map((pin) => pin.descriptor));
    return pins;
  }
  async roots(head: DraftPageManifest | null, includePins = true): Promise<DraftResource[]> {
    return [
      ...metadataResourceRoots(head?.metadata),
      ...((await this.journal())?.value?.roots ?? []),
      ...(includePins ? (await this.pins()).map((pin) => pin.descriptor) : []),
    ];
  }
  async verify(roots: readonly DraftResource[]): Promise<void> {
    for (const root of roots) {
      await this.files.readResource(root);
    }
  }
  private async publishRecord(
    name: 'resource-pins.json' | 'journal.json',
    raw: string,
    before: () => void,
  ): Promise<void> {
    if ((await this.files.usedBytes()) + Buffer.byteLength(raw) > this.maxDiskBytes) {
      throw new Error('DRAFT_DISK_BUDGET');
    }
    const staged = await this.files.stage(raw);
    before();
    await this.files.publish(staged, join(this.files.root, name), before);
  }
  async put(
    scope: DraftPageScope,
    bytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<DraftResource> {
    this.check(scope, signal);
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength < 1 ||
      bytes.byteLength > MAX_DRAFT_RESOURCE_BYTES
    ) {
      throw new Error('DRAFT_RESOURCE_BUDGET');
    }
    const copy = Uint8Array.from(bytes);
    const descriptor = { hash: draftHash(copy), byteLength: copy.byteLength };
    return this.locked(async () => {
      this.check(scope, signal);
      const pins = await this.pins();
      const generation = (await this.journal())?.generation ?? null;
      const updated = pins.filter((pin) => pin.descriptor.hash !== descriptor.hash);
      updated.push({ descriptor, journalGeneration: generation });
      resourceRoots(updated.map((pin) => pin.descriptor));
      const encoded = JSON.stringify(updated);
      let missing = false;
      try {
        await this.files.readResource(descriptor);
      } catch (error) {
        if (!isMissing(error)) {
          throw error;
        }
        missing = true;
      }
      if (
        (await this.files.usedBytes()) +
          (missing ? copy.byteLength : 0) +
          Buffer.byteLength(encoded) >
        this.maxDiskBytes
      ) {
        throw new Error('DRAFT_DISK_BUDGET');
      }
      if (missing) {
        const staged = await this.files.stage(copy);
        this.options.fault?.('resourceStaged');
        this.check(scope, signal);
        await this.files.publish(staged, join(this.files.resources, descriptor.hash), () =>
          this.check(scope, signal),
        );
        this.options.fault?.('resourcePublished');
      }
      await this.publishRecord('resource-pins.json', encoded, () => this.check(scope, signal));
      // Publication of the durable pin is the acknowledgement boundary.
      this.options.fault?.('resourcePinned');
      return descriptor;
    });
  }
  async load(
    scope: DraftPageScope,
    descriptor: DraftResource,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    this.check(scope, signal);
    assertResource(descriptor);
    const reference = { ...descriptor };
    return this.locked(async () => {
      this.check(scope, signal);
      const roots = await this.roots(await this.head());
      if (
        !roots.some(
          (root) => root.hash === reference.hash && root.byteLength === reference.byteLength,
        )
      ) {
        throw new Error('PAGING_RESOURCE_REFERENCE_MISMATCH');
      }
      const bytes = await this.files.readResource(reference);
      this.check(scope, signal);
      return bytes;
    });
  }
  async readJournal(scope: DraftPageScope, signal?: AbortSignal): Promise<DraftJournal | null> {
    this.check(scope, signal);
    return this.locked(async () => {
      this.check(scope, signal);
      const journal = await this.journal();
      await this.verify(journal?.value?.roots ?? []);
      this.check(scope, signal);
      return journal;
    });
  }
  async commitJournal(
    scope: DraftPageScope,
    expectedGeneration: number | null,
    value: DraftJournalValue | null,
    signal?: AbortSignal,
  ): Promise<DraftJournal> {
    this.check(scope, signal);
    if (
      expectedGeneration !== null &&
      (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0)
    ) {
      throw new Error('INVALID_JOURNAL_GENERATION');
    }
    const next = parseJournal(
      encodeJournal({
        schemaVersion: 1,
        scope: this.scope,
        generation: (expectedGeneration ?? -1) + 1,
        value,
      }),
      this.identity,
    );
    return this.locked(async () => {
      this.check(scope, signal);
      const current = await this.journal();
      if ((current?.generation ?? null) !== expectedGeneration) {
        throw new Error('JOURNAL_GENERATION_CONFLICT');
      }
      const previous = current?.value;
      const head = await this.head();
      if (!previous) {
        if (next.value?.state !== 'PREPARING') {
          throw new Error('INVALID_JOURNAL_TRANSITION');
        }
      } else if (next.value) {
        const oldIndex = PROMOTION_STATES.indexOf(previous.state);
        const newIndex = PROMOTION_STATES.indexOf(next.value.state);
        const superseding =
          next.value.operationId !== previous.operationId &&
          newIndex === 0 &&
          oldIndex <= 2 &&
          head?.metadata?.['initialized'] !== true;
        if (
          !superseding &&
          oldIndex >= 1 &&
          JSON.stringify(previous.payload) !== JSON.stringify(next.value.payload)
        )
          throw new Error('PROMOTION_CHECKPOINT_IMMUTABLE');
        if (
          (!superseding &&
            (next.value.operationId !== previous.operationId ||
              newIndex < oldIndex ||
              newIndex > oldIndex + 1)) ||
          previous.roots.some(
            (root) =>
              !next.value?.roots.some(
                (candidate) =>
                  candidate.hash === root.hash && candidate.byteLength === root.byteLength,
              ),
          )
        ) {
          throw new Error('INVALID_JOURNAL_TRANSITION');
        }
      } else if (previous.state !== 'PREPARING' && previous.state !== 'CLEANUP_ELIGIBLE') {
        throw new Error('JOURNAL_NOT_CLEANUP_ELIGIBLE');
      }
      const needsHead =
        previous?.state === 'CLEANUP_ELIGIBLE' ||
        (next.value !== null && PROMOTION_STATES.indexOf(next.value.state) >= 3);
      if (needsHead) {
        if (head?.metadata?.['initialized'] !== true) {
          throw new Error('JOURNAL_REQUIRES_COMMITTED_SEED');
        }
        for (const page of head.pages) {
          await this.files.readPage(page.hash);
        }
      }
      await this.verify([
        ...metadataResourceRoots(head?.metadata),
        ...(previous?.roots ?? []),
        ...(next.value?.roots ?? []),
      ]);
      this.check(scope, signal);
      await this.publishRecord('journal.json', encodeJournal(next), () => {
        this.options.fault?.('beforeJournal');
        this.check(scope, signal);
      });
      this.options.fault?.('afterJournal');
      return next;
    });
  }
  /** Only called while the shared root queue is held. Uploads cannot race GC. */
  async collect(
    head: DraftPageManifest | null,
    retained: readonly DraftPageManifest[],
    releasePins: boolean,
    expectedGeneration: number | null | undefined,
    beforeDelete: () => void,
  ): Promise<number> {
    const journal = await this.journal();
    if (
      releasePins &&
      ((journal?.generation ?? null) !== expectedGeneration ||
        (journal?.value !== null && journal !== null))
    ) {
      throw new Error('RESOURCE_PINS_NOT_RELEASABLE');
    }
    const roots = [
      ...(await this.roots(head)),
      ...retained.flatMap((manifest) => metadataResourceRoots(manifest.metadata)),
    ];
    await this.verify(roots);
    if (releasePins) {
      // A put acknowledged after this tombstone belongs to a newer upload. Its
      // generation fence survives cleanup even before its next journal CAS.
      const keptPins = (await this.pins()).filter(
        (pin) =>
          expectedGeneration === null ||
          expectedGeneration === undefined ||
          (pin.journalGeneration !== null && pin.journalGeneration >= expectedGeneration),
      );
      await this.publishRecord('resource-pins.json', JSON.stringify(keptPins), beforeDelete);
      this.options.fault?.('pinsReleased');
    }
    const keep = new Set(
      (releasePins
        ? [
            ...(await this.roots(head)),
            ...retained.flatMap((manifest) => metadataResourceRoots(manifest.metadata)),
          ]
        : roots
      ).map((root) => root.hash),
    );
    return this.files.collectPages(
      keep,
      beforeDelete,
      () => this.options.fault?.('resourceCollected'),
      this.files.resources,
    );
  }
}
