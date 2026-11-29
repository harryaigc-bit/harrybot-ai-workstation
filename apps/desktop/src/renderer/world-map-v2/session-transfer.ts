import {
  TERRAIN_V2_LIMITS,
  type TerrainDirtySet,
  type TerrainSnapshot,
  type TerrainV2Result,
  type SceneAsset,
} from '@hairuibo/shared-types';
import { validateTerrainSnapshot } from '@hairuibo/world-map-core';
import { historyCost, sameScope, type SessionHistoryEntry } from './session-history';

/** A detached handoff, including immutable history and the acknowledged Save baseline. */
export interface WorldSessionTransfer {
  readonly current: TerrainSnapshot;
  readonly saved: TerrainSnapshot;
  readonly savedRevision: number;
  readonly currentDraftRevision: number;
  readonly undo: readonly SessionHistoryEntry[];
  readonly redo: readonly SessionHistoryEntry[];
  readonly sessionId: string;
  readonly sessionEpoch: string;
  readonly invalidation: TerrainDirtySet;
  readonly dirty: boolean;
}

/** Retain buffer sharing inside history while severing every alias to its source session. */
export function validateWorldSessionTransfer(
  input: unknown,
): TerrainV2Result<WorldSessionTransfer> {
  try {
    return validateTransfer(input);
  } catch {
    return invalidTransfer();
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const index = (value: unknown, halo = 0): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  Math.abs(value) <= TERRAIN_V2_LIMITS.maxAbsIndex + halo;
function invalidTransfer(): TerrainV2Result<never> {
  return { ok: false, error: { code: 'INVALID_CONTRACT', message: 'Invalid session transfer' } };
}
function validInvalidation(value: unknown): boolean {
  if (!record(value)) return false;
  for (const key of ['sampleBounds', 'cellBounds']) {
    const bounds = value[key];
    if (
      bounds !== null &&
      (!record(bounds) ||
        !index(bounds['minX'], 2) ||
        !index(bounds['minY'], 2) ||
        !index(bounds['maxX'], 2) ||
        !index(bounds['maxY'], 2) ||
        bounds['minX'] > bounds['maxX'] ||
        bounds['minY'] > bounds['maxY'])
    )
      return false;
  }
  for (const key of ['ownerTileIds', 'renderTileIds']) {
    const ids = value[key];
    if (!Array.isArray(ids) || ids.length > TERRAIN_V2_LIMITS.maxHistorySamples) return false;
    const seen = new Set<string>();
    for (const id of ids) {
      if (typeof id !== 'string' || !/^-?\d{1,4},-?\d{1,4}$/.test(id) || seen.has(id)) return false;
      const coordinates = id.split(',').map(Number);
      if (coordinates.some((n) => Math.abs(n) > Math.ceil(TERRAIN_V2_LIMITS.maxAbsIndex / 256) + 1))
        return false;
      if (coordinates.join(',') !== id) return false;
      seen.add(id);
    }
  }
  return true;
}
function validSample(value: unknown): boolean {
  return (
    record(value) &&
    typeof value['valid'] === 'boolean' &&
    typeof value['elevation'] === 'number' &&
    Number.isFinite(value['elevation']) &&
    Object.is(Math.fround(value['elevation']), value['elevation']) &&
    (value['valid'] || Object.is(value['elevation'], 0))
  );
}
function validPatch(value: Record<string, unknown>): boolean {
  const changes = value['changes'];
  if (
    value['schemaVersion'] !== '2.0.0' ||
    !Array.isArray(changes) ||
    changes.length > TERRAIN_V2_LIMITS.maxCommandSamples
  )
    return false;
  const seen = new Set<string>();
  for (const change of changes) {
    if (
      !record(change) ||
      !index(change['x']) ||
      !index(change['y']) ||
      !validSample(change['before']) ||
      !validSample(change['after'])
    )
      return false;
    const key = `${change['x']},${change['y']}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function validateTransfer(input: unknown): TerrainV2Result<WorldSessionTransfer> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    !record(input) ||
    typeof input['sessionId'] !== 'string' ||
    !uuid.test(input['sessionId']) ||
    typeof input['sessionEpoch'] !== 'string' ||
    !uuid.test(input['sessionEpoch']) ||
    typeof input['savedRevision'] !== 'number' ||
    !Number.isSafeInteger(input['savedRevision']) ||
    input['savedRevision'] < 0 ||
    typeof input['currentDraftRevision'] !== 'number' ||
    !Number.isSafeInteger(input['currentDraftRevision']) ||
    input['currentDraftRevision'] < 0 ||
    typeof input['dirty'] !== 'boolean' ||
    !Array.isArray(input['undo']) ||
    !Array.isArray(input['redo']) ||
    input['undo'].length + input['redo'].length > TERRAIN_V2_LIMITS.maxHistorySamples ||
    !validInvalidation(input['invalidation']) ||
    'pendingSave' in input
  )
    return invalidTransfer();
  const transfer = input as unknown as WorldSessionTransfer;
  const entries = [...transfer.undo, ...transfer.redo];
  let samples = 0;
  for (const entry of entries) {
    if (!record(entry)) return invalidTransfer();
    if ('changes' in entry) {
      if (!Array.isArray(entry.changes)) return invalidTransfer();
      samples += entry.changes.length;
    } else if (!record(entry['before']) || !record(entry['after'])) return invalidTransfer();
  }
  if (samples > TERRAIN_V2_LIMITS.maxHistorySamples)
    return {
      ok: false,
      error: { code: 'HISTORY_LIMIT', message: 'Session transfer exceeds retained history budget' },
    };
  const snapshots = new Set([transfer.current, transfer.saved]);
  const current = validateTerrainSnapshot(transfer.current);
  if (!current.ok) return current;
  for (const entry of entries) {
    if ('changes' in entry) {
      if (!validPatch(entry as unknown as Record<string, unknown>) || !record(entry.identity))
        return invalidTransfer();
      const identity = transfer.current.terrain.identity;
      if (
        entry.identity.projectId !== identity.projectId ||
        entry.identity.worldMapId !== identity.worldMapId ||
        entry.identity.documentId !== identity.documentId
      )
        return {
          ok: false,
          error: {
            code: 'SCOPE_MISMATCH',
            message: 'Transferred history belongs to another document',
          },
        };
    } else {
      snapshots.add(entry.before);
      snapshots.add(entry.after);
    }
  }
  const assets = new Map<string, SceneAsset>();
  for (const snapshot of snapshots) {
    const checked = validateTerrainSnapshot(snapshot);
    if (!checked.ok) return checked;
    for (const asset of checked.value.scene?.assets ?? []) {
      const old = assets.get(asset.versionId);
      if (
        old &&
        (old.format !== asset.format ||
          old.bytes.length !== asset.bytes.length ||
          old.bytes.some((value, index) => value !== asset.bytes[index]))
      )
        return {
          ok: false,
          error: {
            code: 'INVALID_CONTRACT',
            message: 'Promotion blocked: history reassigns immutable AssetVersion bytes',
          },
        };
      assets.set(asset.versionId, asset);
    }
    if (!sameScope(transfer.current, checked.value))
      return {
        ok: false,
        error: {
          code: 'SCOPE_MISMATCH',
          message: 'Transferred snapshot belongs to another document',
        },
      };
  }
  const cost = historyCost(entries);
  if (cost.bytes > 32 * 1024 * 1024)
    return {
      ok: false,
      error: { code: 'HISTORY_LIMIT', message: 'Session transfer exceeds retained history budget' },
    };
  return { ok: true, value: structuredClone(transfer) };
}
