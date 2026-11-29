import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { CharacterService, CharacterAssetService } from '@hairuibo/character-core';
import {
  AssetRepository,
  AssetReferenceService,
  AssetVersionRepository,
} from '@hairuibo/asset-core';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { WorkCharacterSnapshot } from '@hairuibo/portfolio-domain';

export type CharacterSnapshotProjection = Pick<
  WorkCharacterSnapshot,
  | 'name'
  | 'identity'
  | 'sourceFingerprint'
  | 'portraitAssetId'
  | 'portraitAssetVersionId'
  | 'stateId'
  | 'stateName'
>;
export function assertPortfolioAssets(
  db: Database.Database,
  projectId: string,
  ids: readonly string[],
): void {
  const assets = new AssetRepository(db);
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => {
      const asset = assets.findByIdAndProject(id, projectId);
      return !asset || asset.lifecycleState !== 'ACTIVE' || asset.deletedAt !== null;
    })
  )
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
      'Asset is unavailable in this project scope.',
    );
}
export function assertCharacterState(
  db: Database.Database,
  projectId: string,
  characterId: string,
  stateId?: string,
): void {
  if (stateId && new CharacterService(db).getState(projectId, stateId).characterId !== characterId)
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      'State belongs to another character.',
    );
}
export function readCharacterProjection(
  db: Database.Database,
  projectId: string,
  characterId: string,
  stateId?: string,
): CharacterSnapshotProjection {
  const source = new CharacterService(db).getCharacter(projectId, characterId);
  if (source.archiveStatus === 'ARCHIVED')
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
      'Canonical character is archived.',
    );
  const references = new AssetReferenceService(db);
  assertCharacterState(db, projectId, characterId, stateId);
  const chosen = stateId ?? source.defaultStateId;
  const profile = stateId
    ? new CharacterService(db).getEffectiveProfile(projectId, characterId, stateId)
    : null;
  const portrait = new CharacterAssetService(db, references).resolvePortrait(projectId, chosen);
  const portraitId =
    portrait?.assetId ??
    references.list(projectId, undefined, 'CHARACTER_STATE', chosen, 'AVATAR').references[0]
      ?.assetId ??
    (chosen !== source.defaultStateId
      ? references.list(
          projectId,
          undefined,
          'CHARACTER_STATE',
          source.defaultStateId,
          'FACE_CLOSEUP',
        ).references[0]?.assetId
      : undefined);
  const asset = portraitId
    ? new AssetRepository(db).findByIdAndProject(portraitId, projectId)
    : null;
  const version = asset?.currentVersionId
    ? new AssetVersionRepository(db).findById(asset.currentVersionId)
    : null;
  const available = asset?.lifecycleState === 'ACTIVE' && !asset.deletedAt;
  const identitySummary = [source.roleLabel, source.identity].filter(Boolean).join(' · ');
  const projection = {
    name: source.name,
    identity: identitySummary,
    ...(profile ? { stateId: profile.stateId, stateName: profile.stateName } : {}),
    ...(asset && available ? { portraitAssetId: asset.id } : {}),
    ...(asset && available && version?.assetId === asset.id
      ? { portraitAssetVersionId: version.id }
      : {}),
  };
  return {
    ...projection,
    sourceFingerprint: createHash('sha256')
      .update(
        JSON.stringify({
          name: source.name,
          identity: identitySummary,
          portraitHash: available ? asset.hashSha256 : null,
          portraitVersionHash: available ? (version?.hashSha256 ?? null) : null,
          ...(profile
            ? {
                stateId: profile.stateId,
                ageLabel: profile.ageLabel,
                fields: profile.profileFields,
                notes: profile.appearanceNotes ?? null,
              }
            : {}),
        }),
      )
      .digest('hex'),
  };
}
