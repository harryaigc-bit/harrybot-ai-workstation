/**
 * Opening a world: a new blank map, a saved map (reopened from its latest saved revision and promoted
 * into the paged session), or a map that starts from a terrain proposal. Every route ends in the same
 * UnifiedWorldSession the editor drives; none of them saves anything.
 */
import { AsyncPagedTerrain, defaultLayers } from '@hairuibo/world-map-core';
import type {
  BlankTerrainInput,
  TerrainSessionToken,
  TerrainSnapshot,
  WorldMapSavedRevision,
} from '@hairuibo/shared-types';
import { WorldMapDocumentSession } from '../../world-map-v2/document-session';
import { pagingAdapter } from '../../world-map-v2/paging-adapter';
import { UnifiedWorldSession } from '../../world-map-v2/unified-world-session';
import { promoteWorldSession } from '../../world-map-v2/unified-promotion';
import { encodeUnifiedRecovery } from '../../world-map-v2/unified-metadata';
import type { WorldMapHost } from './host';
import type { DisplayUnit } from './types';

export interface MapIdentity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly documentId: string;
}

export interface OpenedWorld {
  readonly session: UnifiedWorldSession;
  readonly document: AsyncPagedTerrain;
}

/** A short-lived read grant for one map (listing saved revisions, saving it as a template). */
export async function connectProbe(host: WorldMapHost, identity: MapIdentity): Promise<string> {
  const epoch = crypto.randomUUID();
  await host.connect(token(identity, crypto.randomUUID(), epoch));
  return epoch;
}

function token(identity: MapIdentity, sessionId: string, epoch: string): TerrainSessionToken {
  return {
    schemaVersion: '2.0.0',
    projectId: identity.projectId,
    worldMapId: identity.worldMapId,
    documentId: identity.documentId,
    sessionId,
    sessionEpoch: epoch,
    expectedRevision: 0,
  };
}

/** A new, empty paged world with the default semantic layers. Saved head 0. */
export async function openBlankWorld(
  host: WorldMapHost,
  input: BlankTerrainInput,
  unit?: DisplayUnit,
): Promise<OpenedWorld> {
  const epoch = crypto.randomUUID(),
    sessionId = crypto.randomUUID();
  await host.connect(token(input.identity, sessionId, epoch));
  const scope = { ...input.identity, sessionEpoch: epoch },
    adapter = pagingAdapter(host, scope);
  const layers = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  const scene = unit
    ? { ...layers, displayUnit: unit.unit, abstractUnitsPerMeter: unit.abstractUnitsPerMeter }
    : layers;
  const created = await AsyncPagedTerrain.create(input, scope, adapter, {
    residentPages: 8,
    initialExtension: await encodeUnifiedRecovery({
      version: 1,
      sessionId,
      savedRevision: 0,
      scene,
    }),
  });
  if (!created.ok) throw new Error(created.error.message);
  if (!adapter.resources) throw new Error('UNIFIED_RECOVERY_RESOURCES_REQUIRED');
  const session = new UnifiedWorldSession(created.value, host, {
    sessionId,
    scene,
    recoveryResources: { scope, resources: adapter.resources },
  });
  return { session, document: created.value };
}

/** The saved revisions of a map, oldest first, through the granted storage protocol. */
export async function listSavedRevisions(
  host: WorldMapHost,
  identity: MapIdentity,
): Promise<WorldMapSavedRevision[]> {
  const epoch = crypto.randomUUID();
  await host.connect(token(identity, crypto.randomUUID(), epoch));
  const list = (await host.request({
    kind: 'LIST',
    sessionEpoch: epoch,
  })) as WorldMapSavedRevision[];
  if (!Array.isArray(list)) throw new Error('INVALID_HISTORY');
  return list;
}

/** Reopens the latest saved revision (or the given one) and promotes it into the paged session. */
export async function openSavedWorld(
  host: WorldMapHost,
  identity: MapIdentity,
  revision?: number,
): Promise<OpenedWorld & { revision: number }> {
  const probeEpoch = crypto.randomUUID();
  await host.connect(token(identity, crypto.randomUUID(), probeEpoch));
  const list = (await host.request({
    kind: 'LIST',
    sessionEpoch: probeEpoch,
  })) as WorldMapSavedRevision[];
  const latest = list.at(-1);
  if (!latest) throw new Error('这张地图还没有已保存的版本');
  const wanted = revision ?? latest.revision;
  const snapshot = (await host.request({
    kind: 'LOAD',
    sessionEpoch: probeEpoch,
    revision: wanted,
  })) as TerrainSnapshot;
  const source = WorldMapDocumentSession.reopen(snapshot, crypto.randomUUID(), wanted);
  if (!source.ok) throw new Error(source.error.message);
  return { ...(await promote(host, source.value)), revision: wanted };
}

async function promote(host: WorldMapHost, source: WorldMapDocumentSession): Promise<OpenedWorld> {
  const t = source.state().token,
    scope = { ...t };
  await host.connect(t);
  const session = await promoteWorldSession(source, t, pagingAdapter(host, scope), host);
  return { session, document: session.authorityForWorkbench() };
}
