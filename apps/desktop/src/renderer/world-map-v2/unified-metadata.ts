import type { WorldMapScene } from '@hairuibo/shared-types';
import { validateScene } from '@hairuibo/world-map-core';
import {
  prepareRecovery,
  publishRecovery,
  readRecovery,
  type RecoveryResourceContext,
} from './unified-resources';

export interface UnifiedRecovery {
  version: 1;
  sessionId: string;
  savedRevision: number;
  scene: WorldMapScene | undefined;
  pendingSave?: { operationId: string; expectedHead: number };
}
function encodeBytes(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
async function digest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
/** Recovery is a temporary draft, with independently verified exact AssetVersion bytes. */
export async function encodeUnifiedRecovery(
  value: UnifiedRecovery,
  context?: RecoveryResourceContext,
): Promise<Record<string, unknown>> {
  const checked = validateScene(value.scene);
  if (!checked.ok) throw new Error(checked.error.message);
  if (
    context &&
    checked.value.assets.reduce((n, asset) => n + asset.bytes.length, 0) > 256 * 1024
  ) {
    const prepared = await prepareRecovery({ ...value, scene: value.scene ? checked.value : null });
    await publishRecovery(prepared, context);
    return { unifiedWorld: { version: 2, bundle: prepared.bundle }, resourceRoots: prepared.roots };
  }
  const scene = value.scene
    ? {
        ...checked.value,
        assets: checked.value.assets.map((a) => ({ ...a, bytes: encodeBytes(a.bytes) })),
      }
    : null;
  const payload = JSON.stringify({ ...value, scene, undoRecovery: 'SESSION_LOCAL' });
  if (new TextEncoder().encode(payload).byteLength > 512 * 1024) {
    if (!context) throw new Error('UNIFIED_RECOVERY_METADATA_BUDGET');
    const prepared = await prepareRecovery({ ...value, scene: value.scene ? checked.value : null });
    await publishRecovery(prepared, context);
    return { unifiedWorld: { version: 2, bundle: prepared.bundle }, resourceRoots: prepared.roots };
  }
  return { unifiedWorld: { payload, sha256: await digest(payload) } };
}
export async function decodeUnifiedRecovery(
  extension: Readonly<Record<string, unknown>>,
  context?: RecoveryResourceContext,
): Promise<UnifiedRecovery> {
  const descriptor = extension['unifiedWorld'] as
    { version?: unknown; bundle?: unknown } | undefined;
  if (descriptor?.version === 2) {
    if (!context) throw new Error('UNIFIED_RECOVERY_RESOURCES_REQUIRED');
    const decoded = (await readRecovery(descriptor.bundle, context)) as
      (Omit<UnifiedRecovery, 'version'> & { version: unknown }) | null;
    // Reuse the v1 envelope/scene checks without embedding large asset bytes in JSON.
    if (
      decoded?.version !== 1 ||
      typeof decoded.sessionId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(decoded.sessionId) ||
      !Number.isSafeInteger(decoded.savedRevision) ||
      decoded.savedRevision < 0
    )
      throw new Error('INVALID_UNIFIED_RECOVERY');
    const scene = validateScene(decoded.scene ?? undefined);
    if (!scene.ok) throw new Error(scene.error.message);
    const pending = decoded.pendingSave;
    if (
      pending &&
      (typeof pending.operationId !== 'string' ||
        !/^[0-9a-f-]{36}$/i.test(pending.operationId) ||
        !Number.isSafeInteger(pending.expectedHead) ||
        pending.expectedHead < 0)
    )
      throw new Error('INVALID_RECOVERY_SAVE_JOURNAL');
    return {
      version: 1,
      sessionId: decoded.sessionId,
      savedRevision: decoded.savedRevision,
      scene: decoded.scene ? scene.value : undefined,
      ...(pending ? { pendingSave: pending } : {}),
    };
  }
  const stored = extension['unifiedWorld'] as { payload?: unknown; sha256?: unknown } | undefined;
  if (
    !stored ||
    typeof stored.payload !== 'string' ||
    typeof stored.sha256 !== 'string' ||
    new TextEncoder().encode(stored.payload).byteLength > 512 * 1024 ||
    (await digest(stored.payload)) !== stored.sha256
  )
    throw new Error('UNIFIED_RECOVERY_HASH');
  const record = (value: unknown): Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw new Error('INVALID_UNIFIED_RECOVERY');
    return value as Record<string, unknown>;
  };
  const parsed = record(JSON.parse(stored.payload) as unknown);
  if (
    parsed['version'] !== 1 ||
    typeof parsed['sessionId'] !== 'string' ||
    !/^[0-9a-f-]{36}$/i.test(parsed['sessionId']) ||
    typeof parsed['savedRevision'] !== 'number' ||
    !Number.isSafeInteger(parsed['savedRevision']) ||
    parsed['savedRevision'] < 0
  )
    throw new Error('INVALID_UNIFIED_RECOVERY');
  let input: Record<string, unknown> | undefined;
  if (parsed['scene'] !== null && parsed['scene'] !== undefined) {
    const source = record(parsed['scene']),
      assets = source['assets'];
    if (!Array.isArray(assets)) throw new Error('INVALID_UNIFIED_RECOVERY');
    input = {
      ...source,
      assets: assets.map((value: unknown) => {
        const asset = record(value);
        if (typeof asset['bytes'] !== 'string') throw new Error('INVALID_UNIFIED_RECOVERY');
        return { ...asset, bytes: Uint8Array.from(atob(asset['bytes']), (c) => c.charCodeAt(0)) };
      }),
    };
  }
  const scene = validateScene(input);
  if (!scene.ok) throw new Error(scene.error.message);
  let pendingSave: UnifiedRecovery['pendingSave'];
  if (parsed['pendingSave'] !== undefined) {
    const pending = record(parsed['pendingSave']);
    if (
      typeof pending['operationId'] !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(pending['operationId']) ||
      typeof pending['expectedHead'] !== 'number' ||
      !Number.isSafeInteger(pending['expectedHead']) ||
      pending['expectedHead'] < 0
    )
      throw new Error('INVALID_RECOVERY_SAVE_JOURNAL');
    pendingSave = { operationId: pending['operationId'], expectedHead: pending['expectedHead'] };
  }
  return {
    version: 1,
    sessionId: parsed['sessionId'],
    savedRevision: parsed['savedRevision'],
    scene: input ? scene.value : undefined,
    ...(pendingSave ? { pendingSave } : {}),
  };
}
