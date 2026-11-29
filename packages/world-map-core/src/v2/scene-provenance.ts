import type { WorldMapScene } from '@hairuibo/shared-types';
import { exactRecord, generationText } from './scene-generation-schema';
import { validId } from './terrain-validation';
export function validSceneProvenance(
  value: unknown,
): value is NonNullable<WorldMapScene['generation']> {
  return (
    Array.isArray(value) &&
    value.length <= 64 &&
    (value as unknown[]).every(
      (v) =>
        exactRecord(v, [
          'schemaVersion',
          'requestId',
          'provider',
          'model',
          'seed',
          'prompt',
          'liveProviderStatus',
        ]) &&
        v['schemaVersion'] === '2.5.0' &&
        validId(v['requestId']) &&
        v['provider'] === 'OFFLINE_DETERMINISTIC' &&
        v['model'] === 'offline-scene-v1' &&
        v['liveProviderStatus'] === 'NOT_CONFIGURED' &&
        generationText(v['seed'], 128) &&
        generationText(v['prompt'], 4096),
    )
  );
}
