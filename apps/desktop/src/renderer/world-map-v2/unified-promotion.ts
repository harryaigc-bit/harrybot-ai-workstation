import {
  AsyncPagedTerrain,
  type AsyncTerrainJournal,
  type AsyncTerrainJournalValue,
  type AsyncTerrainPromotionState,
  type AsyncTerrainScope,
  type AsyncTerrainStore,
} from '@hairuibo/world-map-core';
import type { TerrainSessionToken } from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';
import { UnifiedWorldSession } from './unified-world-session';
import { decodeUnifiedRecovery, encodeUnifiedRecovery } from './unified-metadata';
import type { PagedSaveHost } from './paged-session';
import { validateWorldSessionTransfer, type WorldSessionTransfer } from './session-transfer';
import { sameUnifiedContent } from './unified-content';
import {
  prepareRecovery,
  publishRecovery,
  readRecovery,
  RECOVERY_TOTAL_BYTES,
  type RecoveryResourceContext,
} from './unified-resources';

export interface PromotionHooks {
  /** Invoked only after the corresponding durable CAS. */
  onState?(state: AsyncTerrainPromotionState, journal: AsyncTerrainJournal): void | Promise<void>;
}
function journalValue(journal: AsyncTerrainJournal): AsyncTerrainJournalValue {
  if (!journal.value) throw new Error('SOURCE_CHECKPOINT_NOT_FOUND');
  return journal.value;
}
function context(
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  signal?: AbortSignal,
): RecoveryResourceContext {
  if (!store.resources) throw new Error('PROMOTION_CHECKPOINT_STORAGE_REQUIRED');
  return { scope, resources: store.resources, ...(signal ? { signal } : {}) };
}
function checkScope(scope: AsyncTerrainScope, transfer: WorldSessionTransfer): void {
  const identity = transfer.current.terrain.identity;
  if (
    scope.projectId !== identity.projectId ||
    scope.worldMapId !== identity.worldMapId ||
    scope.documentId !== identity.documentId ||
    scope.sessionEpoch !== transfer.sessionEpoch
  )
    throw new Error('PROMOTION_SCOPE_MISMATCH');
}
async function readCheckpoint(
  journal: AsyncTerrainJournal,
  ctx: RecoveryResourceContext,
): Promise<WorldSessionTransfer> {
  return (await resolveCheckpoint(journal, ctx)).transfer;
}
async function resolveCheckpoint(
  journal: AsyncTerrainJournal,
  ctx: RecoveryResourceContext,
): Promise<{ transfer: WorldSessionTransfer; payload: Readonly<Record<string, unknown>> }> {
  if (!journal.value) throw new Error('SOURCE_CHECKPOINT_NOT_READY');
  const s = journal.scope,
    t = ctx.scope;
  if (
    s.projectId !== t.projectId ||
    s.worldMapId !== t.worldMapId ||
    s.documentId !== t.documentId ||
    s.sessionEpoch !== t.sessionEpoch
  )
    throw new Error('PROMOTION_SCOPE_MISMATCH');
  const candidates =
    journal.value.state === 'PREPARING'
      ? [journal.value.payload['prepared'], journal.value.payload['fallback']]
      : [journal.value.payload];
  let failure: unknown = new Error('SOURCE_CHECKPOINT_NOT_READY');
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const payload = candidate as Readonly<Record<string, unknown>>;
    try {
      const checked = validateWorldSessionTransfer(await readRecovery(payload['checkpoint'], ctx));
      if (!checked.ok) throw new Error(checked.error.message);
      checkScope(ctx.scope, checked.value);
      if (
        payload['sessionId'] !== checked.value.sessionId ||
        payload['draftRevision'] !== checked.value.currentDraftRevision
      )
        throw new Error('PROMOTION_CHECKPOINT_IDENTITY');
      return { transfer: checked.value, payload };
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      failure = error;
    }
  }
  throw failure;
}
/** Read-only recovery of complete source content, baseline and durable history. */
export async function readPromotionCheckpoint(
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  signal?: AbortSignal,
): Promise<WorldSessionTransfer> {
  const ctx = context(scope, store, signal),
    journal = await ctx.resources.readJournal(scope, signal);
  if (!journal) throw new Error('SOURCE_CHECKPOINT_NOT_FOUND');
  return readCheckpoint(journal, ctx);
}
async function transition(
  journal: AsyncTerrainJournal,
  state: AsyncTerrainPromotionState,
  ctx: RecoveryResourceContext,
  hooks?: PromotionHooks,
): Promise<AsyncTerrainJournal> {
  if (!journal.value) throw new Error('SOURCE_CHECKPOINT_NOT_FOUND');
  const next = await ctx.resources.commitJournal(
    ctx.scope,
    journal.generation,
    { ...journal.value, state },
    ctx.signal,
  );
  await hooks?.onState?.(state, next);
  return next;
}
async function replacement(
  transfer: WorldSessionTransfer,
  journal: AsyncTerrainJournal,
  store: AsyncTerrainStore,
  host: PagedSaveHost,
  ctx: RecoveryResourceContext,
  hooks?: PromotionHooks,
): Promise<{ session: UnifiedWorldSession; journal: AsyncTerrainJournal }> {
  let current = journal;
  const prior = await store.readManifest(ctx.scope, ctx.signal);
  let document: AsyncPagedTerrain;
  if (prior?.metadata?.['initialized'] === true) {
    const result = await AsyncPagedTerrain.open(ctx.scope, store, {}, ctx.signal);
    if (!result.ok) throw new Error(result.error.message);
    document = result.value;
  } else {
    if (
      ['PAGED_SEED_COMMITTED', 'PROMOTION_ACKNOWLEDGED', 'CLEANUP_ELIGIBLE'].includes(
        journalValue(current).state,
      )
    )
      throw new Error('PROMOTION_COMMITTED_HEAD_MISSING');
    if (prior) {
      if (
        prior.metadata?.['pagingVersion'] !== 1 ||
        prior.metadata['initialized'] !== false ||
        !store.maintain
      )
        throw new Error('INCOMPLETE_PROMOTION_RECOVERY_REQUIRED');
      await store.maintain(
        ctx.scope,
        { expectedDraftRevision: prior.draftRevision, discardIncompleteSeed: true },
        ctx.signal,
      );
    }
    if (journalValue(current).state === 'SOURCE_CHECKPOINT_READY')
      current = await transition(current, 'PAGED_SEED_PUBLISHING', ctx, hooks);
    const { scene: _scene, ...terrain } = transfer.current;
    const result = await AsyncPagedTerrain.fromSnapshotAsync(
      terrain,
      ctx.scope,
      store,
      {
        initialRevision: transfer.currentDraftRevision,
        initialExtension: journalValue(current).payload['extension'] as Record<string, unknown>,
      },
      ctx.signal,
    );
    if (!result.ok) throw new Error(result.error.message);
    document = result.value;
  }
  try {
    const data = await decodeUnifiedRecovery(document.extension(), ctx);
    const actual = {
      ...(await document.snapshotAsync(ctx.signal)),
      ...(data.scene ? { scene: data.scene } : {}),
    };
    if (
      data.sessionId !== transfer.sessionId ||
      data.savedRevision !== transfer.savedRevision ||
      document.describe().draftRevision !== transfer.currentDraftRevision ||
      !sameUnifiedContent(actual, transfer.current)
    )
      throw new Error('PROMOTION_CONTENT_MISMATCH');
    if (journalValue(current).state === 'SOURCE_CHECKPOINT_READY')
      current = await transition(current, 'PAGED_SEED_PUBLISHING', ctx, hooks);
    if (journalValue(current).state === 'PAGED_SEED_PUBLISHING')
      current = await transition(current, 'PAGED_SEED_COMMITTED', ctx, hooks);
    const session = new UnifiedWorldSession(document, host, {
      transfer,
      recoveryResources: { scope: ctx.scope, resources: ctx.resources },
    });
    if (journalValue(current).state === 'PAGED_SEED_COMMITTED')
      current = await transition(current, 'PROMOTION_ACKNOWLEDGED', ctx, hooks);
    return { session, journal: current };
  } catch (error) {
    document.close(true);
    throw error;
  }
}
/** Resume only from a verified source checkpoint, never from an incomplete seed. */
export async function recoverPromotion(
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  host: PagedSaveHost,
  signal?: AbortSignal,
  hooks?: PromotionHooks,
): Promise<UnifiedWorldSession> {
  const ctx = context(scope, store, signal);
  let journal = await ctx.resources.readJournal(scope, signal);
  if (!journal) throw new Error('SOURCE_CHECKPOINT_NOT_FOUND');
  const resolved = await resolveCheckpoint(journal, ctx);
  const transfer = resolved.transfer;
  if (journal.value?.state === 'PREPARING') {
    const checkpoint = await prepareRecovery(transfer);
    const extension = await encodeUnifiedRecovery(
      {
        version: 1,
        sessionId: transfer.sessionId,
        savedRevision: transfer.savedRevision,
        scene: transfer.current.scene,
      },
      ctx,
    );
    const extensionRoots = (extension['resourceRoots'] ?? []) as AsyncTerrainJournalValue['roots'];
    journal = await ctx.resources.commitJournal(
      scope,
      journal.generation,
      {
        ...journal.value,
        state: 'SOURCE_CHECKPOINT_READY',
        payload: { ...resolved.payload, extension },
        roots: [
          ...new Map(
            [...journal.value.roots, ...checkpoint.roots, ...extensionRoots].map((root) => [
              root.hash,
              root,
            ]),
          ).values(),
        ],
      },
      signal,
    );
  }
  const ready = await replacement(transfer, journal, store, host, ctx, hooks);
  if (journalValue(ready.journal).state === 'PROMOTION_ACKNOWLEDGED')
    await transition(ready.journal, 'CLEANUP_ELIGIBLE', { scope, resources: ctx.resources }, hooks);
  return ready.session;
}
/** Source stays locked until durable checkpoint, verified seed and acknowledgement. */
export async function promoteWorldSession(
  source: WorldMapDocumentSession,
  token: TerrainSessionToken,
  store: AsyncTerrainStore,
  host: PagedSaveHost,
  signal?: AbortSignal,
  hooks?: PromotionHooks,
): Promise<UnifiedWorldSession> {
  const locked = source.beginPromotion(token);
  if (!locked.ok) throw new Error(locked.error.message);
  const transfer = locked.value;
  let session: UnifiedWorldSession | undefined;
  try {
    if (signal?.aborted) throw new Error('PROMOTION_ABORTED');
    const scope = {
      projectId: token.projectId,
      worldMapId: token.worldMapId,
      documentId: token.documentId,
      sessionEpoch: transfer.sessionEpoch,
    };
    const ctx = context(scope, store, signal);
    checkScope(scope, transfer);
    const priorHead = await store.readManifest(scope, signal);
    const previous = await ctx.resources.readJournal(scope, signal);
    if (priorHead?.metadata?.['initialized'] === true) {
      if (!previous?.value) throw new Error('PAGED_DRAFT_ALREADY_EXISTS');
      const checkpoint = await readCheckpoint(previous, ctx);
      const captured = await prepareRecovery(transfer);
      const persisted = await prepareRecovery(checkpoint);
      if (JSON.stringify(captured.bundle) !== JSON.stringify(persisted.bundle))
        throw new Error('PROMOTION_SOURCE_CHANGED');
      const ready = await replacement(checkpoint, previous, store, host, ctx, hooks);
      session = ready.session;
      const finished = source.finishPromotion(token);
      if (!finished.ok) throw new Error(finished.error.message);
      if (ready.journal.value?.state === 'PROMOTION_ACKNOWLEDGED') {
        try {
          await transition(
            ready.journal,
            'CLEANUP_ELIGIBLE',
            { scope, resources: ctx.resources },
            hooks,
          );
        } catch {
          /* The acknowledged checkpoint remains a recovery root. */
        }
      }
      return session;
    }
    if (previous?.value && previous.value.payload['sessionId'] !== transfer.sessionId)
      throw new Error('PROMOTION_SESSION_CONFLICT');
    const checkpoint = await prepareRecovery(transfer);
    const metadata = await prepareRecovery({
      version: 1,
      sessionId: transfer.sessionId,
      savedRevision: transfer.savedRevision,
      scene: transfer.current.scene ?? null,
    });
    const roots = [
      ...new Map(
        [...(previous?.value?.roots ?? []), ...checkpoint.roots, ...metadata.roots].map((r) => [
          r.hash,
          r,
        ]),
      ).values(),
    ];
    const b = transfer.current.terrain.bounds;
    const pageBytes =
      (Math.floor(b.maxX / 256) - Math.floor(b.minX / 256) + 1) *
      (Math.floor(b.maxY / 256) - Math.floor(b.minY / 256) + 1) *
      327680;
    if (
      roots.length > 4096 ||
      roots.reduce((n, r) => n + r.byteLength, 0) + pageBytes > RECOVERY_TOTAL_BYTES
    )
      throw new Error('PROMOTION_RESOURCE_BUDGET');
    let extension: Record<string, unknown>;
    try {
      extension = await encodeUnifiedRecovery({
        version: 1,
        sessionId: transfer.sessionId,
        savedRevision: transfer.savedRevision,
        scene: transfer.current.scene,
      });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'UNIFIED_RECOVERY_METADATA_BUDGET')
        throw error;
      extension = {
        unifiedWorld: { version: 2, bundle: metadata.bundle },
        resourceRoots: metadata.roots,
      };
    }
    let fallback =
      previous?.value?.state === 'PREPARING'
        ? previous.value.payload['fallback']
        : previous?.value?.payload;
    if (previous?.value?.state === 'PREPARING') {
      try {
        fallback = (await resolveCheckpoint(previous, ctx)).payload;
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
    const value: AsyncTerrainJournalValue = {
      operationId: crypto.randomUUID(),
      state: 'PREPARING',
      roots: previous?.value?.roots ?? [],
      payload: {
        sessionId: transfer.sessionId,
        draftRevision: transfer.currentDraftRevision,
        prepared: {
          sessionId: transfer.sessionId,
          draftRevision: transfer.currentDraftRevision,
          checkpoint: checkpoint.bundle,
          extension,
          preparedRoots: roots,
        },
        ...(fallback ? { fallback } : {}),
      },
    };
    let journal = await ctx.resources.commitJournal(
      scope,
      previous?.generation ?? null,
      value,
      signal,
    );
    await hooks?.onState?.('PREPARING', journal);
    await publishRecovery(checkpoint, ctx);
    await publishRecovery(metadata, ctx);
    journal = await ctx.resources.commitJournal(
      scope,
      journal.generation,
      {
        ...value,
        state: 'SOURCE_CHECKPOINT_READY',
        roots,
        payload: {
          sessionId: transfer.sessionId,
          draftRevision: transfer.currentDraftRevision,
          checkpoint: checkpoint.bundle,
          extension,
        },
      },
      signal,
    );
    const persisted = await ctx.resources.readJournal(scope, signal);
    if (!persisted || persisted.generation !== journal.generation)
      throw new Error('PROMOTION_JOURNAL_CONFLICT');
    const verified = await readCheckpoint(persisted, ctx);
    await hooks?.onState?.('SOURCE_CHECKPOINT_READY', persisted);
    const ready = await replacement(verified, persisted, store, host, ctx, hooks);
    session = ready.session;
    const finished = source.finishPromotion(token);
    if (!finished.ok) throw new Error(finished.error.message);
    try {
      await transition(
        ready.journal,
        'CLEANUP_ELIGIBLE',
        { scope, resources: ctx.resources },
        hooks,
      );
    } catch {
      /* Retain acknowledged checkpoint. */
    }
    return session;
  } catch (error) {
    session?.dispose();
    source.cancelPromotion(token);
    throw error;
  }
}

/** Explicit collection after a user Save; only temporary resources are candidates. */
export async function cleanupPromotionRecovery(
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  signal?: AbortSignal,
): Promise<{
  removedStaging: number;
  removedPages: number;
  reclaimedBytes: number;
  discardedIncompleteSeed: boolean;
}> {
  const ctx = context(scope, store, signal);
  if (!store.maintain) throw new Error('PROMOTION_CLEANUP_UNSUPPORTED');
  const head = await store.readManifest(scope, signal);
  if (!head || head.metadata?.['initialized'] !== true)
    throw new Error('PROMOTION_COMPLETE_HEAD_REQUIRED');
  const opened = await AsyncPagedTerrain.open(scope, store, {}, signal);
  if (!opened.ok) throw new Error(opened.error.message);
  try {
    const data = await decodeUnifiedRecovery(opened.value.extension(), ctx);
    if (data.savedRevision < 1 || data.pendingSave)
      throw new Error('PROMOTION_CHECKPOINT_STILL_REQUIRED');
    // Check the entire terrain and all scene resource hashes before retiring the checkpoint.
    await opened.value.snapshotAsync(signal);
  } finally {
    opened.value.close(true);
  }
  let journal = await ctx.resources.readJournal(scope, signal);
  if (journal?.value) {
    if (journal.value.state === 'PROMOTION_ACKNOWLEDGED')
      journal = await transition(journal, 'CLEANUP_ELIGIBLE', ctx);
    if (journal.value?.state !== 'CLEANUP_ELIGIBLE') throw new Error('PROMOTION_STILL_ACTIVE');
  } else {
    // Advance the lease fence to collect abandoned uploads from the previous generation.
    journal = await ctx.resources.commitJournal(
      scope,
      journal?.generation ?? null,
      {
        operationId: crypto.randomUUID(),
        state: 'PREPARING',
        roots: [],
        payload: { cleanup: true },
      },
      signal,
    );
  }
  journal = await ctx.resources.commitJournal(scope, journal.generation, null, signal);
  return store.maintain(
    scope,
    {
      expectedDraftRevision: head.draftRevision,
      expectedJournalGeneration: journal.generation,
      releaseUploadPins: true,
    },
    signal,
  );
}

/** Explicitly abandon only a preparation that never had a complete source checkpoint.
 * The live source or immutable saved revision remains the caller's recovery source. */
export async function abandonPreparingPromotion(
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  expectedOperationId: string,
  signal?: AbortSignal,
): Promise<void> {
  const ctx = context(scope, store, signal);
  if (!store.maintain) throw new Error('PROMOTION_CLEANUP_UNSUPPORTED');
  const head = await store.readManifest(scope, signal);
  const journal = await ctx.resources.readJournal(scope, signal);
  if (
    head ||
    journal?.value?.state !== 'PREPARING' ||
    journal.value.operationId !== expectedOperationId ||
    journal.value.payload['fallback']
  )
    throw new Error('PROMOTION_CHECKPOINT_STILL_REQUIRED');
  let complete = false;
  try {
    await readCheckpoint(journal, ctx);
    complete = true;
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (complete) throw new Error('PROMOTION_CHECKPOINT_STILL_REQUIRED');
  const tombstone = await ctx.resources.commitJournal(scope, journal.generation, null, signal);
  await store.maintain(
    scope,
    {
      expectedDraftRevision: null,
      expectedJournalGeneration: tombstone.generation,
      releaseUploadPins: true,
    },
    signal,
  );
}
