import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import { assertWorkCharacterSnapshot } from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';

export function remapWorkCharacterSnapshot(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  if (typeof row['snapshot_json'] !== 'string') invalid();
  const value: unknown = JSON.parse(row['snapshot_json']);
  assertWorkCharacterSnapshot(value, remap.sourceProjectId);
  const next = globalThis.structuredClone(value);
  const id = (table: string, value: string): string => {
    const mapped = remap.id(table, value);
    return typeof mapped === 'string' ? mapped : invalid();
  };
  next.projectId = remap.targetProjectId;
  next.id = id('t_portfolio_character_snapshot', next.id);
  if (next.stateId) next.stateId = id('t_character_state', next.stateId);
  next.workId = id('t_story', next.workId);
  next.characterId = id('t_character', next.characterId);
  if (next.portraitAssetId) next.portraitAssetId = id('t_asset', next.portraitAssetId);
  if (next.portraitAssetVersionId)
    next.portraitAssetVersionId = id('t_asset_version', next.portraitAssetVersionId);
  return { snapshot_json: JSON.stringify(next) };
}
function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid work character snapshot remap.',
  );
}
