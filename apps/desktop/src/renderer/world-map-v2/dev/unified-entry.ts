import { AsyncPagedTerrain, defaultLayers } from '@hairuibo/world-map-core';
import type { BlankTerrainInput, TerrainSessionToken } from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from '../document-session';
import { independentBlankInput } from '../fixtures';
import { pagingAdapter, type PagingHost } from '../paging-adapter';
import { UnifiedWorldSession } from '../unified-world-session';
import {
  promoteWorldSession,
  recoverPromotion,
  readPromotionCheckpoint,
} from '../unified-promotion';
import type { WorldSessionTransfer } from '../session-transfer';
import { encodeUnifiedRecovery } from '../unified-metadata';

export type InstallUnifiedWorld = (
  session: UnifiedWorldSession,
  document: AsyncPagedTerrain,
  host: PagingHost,
) => Promise<void>;

function host(): PagingHost {
  const connected = (window as unknown as { worldMapV2Storage?: PagingHost }).worldMapV2Storage;
  if (!connected) throw new Error('Unified world requires the isolated Electron storage host');
  return connected;
}

export async function promoteUnifiedWorld(
  source: WorldMapDocumentSession,
  saving: { saving: boolean; retryPending: boolean },
  install: InstallUnifiedWorld,
): Promise<void> {
  if (saving.saving || saving.retryPending)
    throw new Error('Finish or retry the pending Save before promotion');
  const storage = host(),
    token = source.state().token,
    scope = { ...token },
    input = source.snapshot().terrain;
  await storage.connect(token);
  // Discovery must survive process death during checkpoint upload or the first seed page.
  localStorage.setItem(
    'wmv2-last-unified-draft',
    JSON.stringify({ input, epoch: token.sessionEpoch }),
  );
  const session = await promoteWorldSession(source, token, pagingAdapter(storage, scope), storage);
  const document = session.authorityForWorkbench();
  localStorage.setItem(
    'wmv2-last-unified-draft',
    JSON.stringify({ input, epoch: token.sessionEpoch }),
  );
  await install(session, document, storage);
}

export async function openUnifiedWorld(
  install: InstallUnifiedWorld,
  input: BlankTerrainInput = {
    ...independentBlankInput(),
    bounds: { minX: -256, minY: -256, maxX: 1280, maxY: 768 },
    baseElevation: 12,
  },
  recovery?: { epoch: string },
): Promise<void> {
  const storage = host(),
    epoch = recovery?.epoch ?? crypto.randomUUID(),
    sessionId = crypto.randomUUID();
  const token: TerrainSessionToken = {
    schemaVersion: input.schemaVersion,
    ...input.identity,
    sessionId,
    sessionEpoch: epoch,
    expectedRevision: 0,
  };
  await storage.connect(token);
  const scope = { ...input.identity, sessionEpoch: epoch },
    adapter = pagingAdapter(storage, scope);
  const scene = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  if (recovery) {
    const head = await adapter.readManifest(scope);
    const journal = await adapter.resources?.readJournal(scope);
    const pendingPromotion =
      journal?.value &&
      !['PROMOTION_ACKNOWLEDGED', 'CLEANUP_ELIGIBLE'].includes(journal.value.state);
    if (!head || head.metadata?.['initialized'] === false || pendingPromotion) {
      const session = await recoverPromotion(scope, adapter, storage);
      await install(session, session.authorityForWorkbench(), storage);
      return;
    }
  }
  const result = recovery
    ? await AsyncPagedTerrain.open(scope, adapter, { residentPages: 8 })
    : await AsyncPagedTerrain.create(input, scope, adapter, {
        residentPages: 8,
        initialExtension: await encodeUnifiedRecovery({
          version: 1,
          sessionId,
          savedRevision: 0,
          scene,
        }),
      });
  if (!result.ok) throw new Error(result.error.message);
  const document = result.value;
  if (!adapter.resources) throw new Error('UNIFIED_RECOVERY_RESOURCES_REQUIRED');
  const recoveryResources = { scope, resources: adapter.resources };
  const session = recovery
    ? await UnifiedWorldSession.recover(document, storage, recoveryResources)
    : new UnifiedWorldSession(document, storage, {
        sessionId,
        scene,
        recoveryResources,
      });
  localStorage.setItem('wmv2-last-unified-draft', JSON.stringify({ input, epoch }));
  await install(session, document, storage);
}

export async function inspectPromotionRecovery(
  input: BlankTerrainInput,
  epoch: string,
): Promise<WorldSessionTransfer> {
  const storage = host(),
    scope = { ...input.identity, sessionEpoch: epoch };
  await storage.connect({
    schemaVersion: input.schemaVersion,
    ...input.identity,
    sessionId: crypto.randomUUID(),
    sessionEpoch: epoch,
    expectedRevision: 0,
  });
  return readPromotionCheckpoint(scope, pagingAdapter(storage, scope));
}
