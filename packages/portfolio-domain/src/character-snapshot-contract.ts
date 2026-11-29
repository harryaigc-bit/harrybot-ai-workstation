import { exact, uuid, iso, text, order, invalid, invalidOwner } from './validation-primitives';

/** Authorized narrow work projection; no biography, profiles or second character library. */
export interface WorkCharacterSnapshot {
  schemaVersion: 'hairuibo-work-character/1';
  id: string;
  projectId: string;
  workId: string;
  characterId: string;
  version: number;
  name: string;
  identity: string;
  sourceFingerprint: string;
  createdAt: string;
  portraitAssetId?: string;
  portraitAssetVersionId?: string;
  stateId?: string;
  stateName?: string;
}
export function assertWorkCharacterSnapshot(
  value: unknown,
  projectId: string,
): asserts value is WorkCharacterSnapshot {
  const data = exact(value, [
    'schemaVersion',
    'id',
    'projectId',
    'workId',
    'characterId',
    'version',
    'name',
    'identity',
    'sourceFingerprint',
    'createdAt',
    'portraitAssetId',
    'portraitAssetVersionId',
    'stateId',
    'stateName',
  ]);
  if (data['schemaVersion'] !== 'hairuibo-work-character/1') invalid();
  if (data['projectId'] !== projectId) invalidOwner();
  for (const key of ['id', 'projectId', 'workId', 'characterId']) uuid(data[key]);
  for (const key of ['portraitAssetId', 'portraitAssetVersionId', 'stateId'])
    if (data[key] !== undefined) uuid(data[key]);
  order(data['version']);
  if (data['version'] === 0) invalid();
  text(data['name'], 1000);
  text(data['identity'], 2000, true);
  text(data['sourceFingerprint'], 128);
  if (data['stateName'] !== undefined) text(data['stateName'], 1000);
  iso(data['createdAt']);
}
