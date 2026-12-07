export type CharacterIpMode = 'full_copy' | 'skeleton_link';
export type CharacterIpSameNameStrategy = 'LINK_AND_SYNC' | 'CREATE_COPY' | 'SKIP';

export const INNATE_PHYSIQUE_PROFILE_KEYS = [
  'gender',
  'height',
  'bodyType',
  'skinTone',
  'face',
  'bodyTraits',
  'voiceTimbre',
] as const;

export const OPTIONAL_STYLING_PROFILE_KEYS = [
  'features',
  'hairStyle',
  'hairColor',
  'topWear',
  'bottomWear',
  'shoes',
  'accessories',
  'props',
] as const;

export interface CharacterIpOrigin {
  readonly generalCharacterId: string;
  readonly generalCharacterName: string;
  readonly importedAt: string;
  readonly mode: CharacterIpMode;
  readonly sourceGeneralStateId?: string;
}

export interface CharacterIpAppearance {
  readonly projectId: string;
  readonly projectName?: string;
  readonly storyId?: string | null;
  readonly workTitle: string;
  readonly collectionId: string;
  readonly characterId: string;
  readonly characterName: string;
  readonly linkedAt: string;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function fromMetadata(metadata: string | null | undefined): Record<string, unknown> {
  try { return metadata ? record(JSON.parse(metadata)) : {}; } catch { return {}; }
}

export function readCharacterIpOrigin(metadata: string | null | undefined): CharacterIpOrigin | null {
  const { generalCharacterId, generalCharacterName, importedAt, mode, sourceGeneralStateId } = record(fromMetadata(metadata)['ipOrigin']);
  return typeof generalCharacterId === 'string' && generalCharacterId && typeof generalCharacterName === 'string' &&
    typeof importedAt === 'string' && (mode === 'full_copy' || mode === 'skeleton_link')
    ? {
      generalCharacterId,
      generalCharacterName,
      importedAt,
      mode,
      ...(typeof sourceGeneralStateId === 'string' && sourceGeneralStateId ? { sourceGeneralStateId } : {}),
    } : null;
}

export function withCharacterIpOrigin(metadata: string | null | undefined, origin: CharacterIpOrigin): string {
  return JSON.stringify({ ...fromMetadata(metadata), ipOrigin: origin });
}

export function withoutCharacterIpMetadata(metadata: string | null): string | null {
  const fields = fromMetadata(metadata);
  if (!('ipOrigin' in fields || 'ipAppearances' in fields)) return metadata;
  delete fields['ipOrigin'];
  delete fields['ipAppearances'];
  return JSON.stringify(fields);
}

export function readCharacterIpAppearances(metadata: string | null | undefined): CharacterIpAppearance[] {
  const entries = fromMetadata(metadata)['ipAppearances'];
  return Array.isArray(entries) ? entries.filter((entry): entry is CharacterIpAppearance => {
    const row = record(entry);
    return ['projectId', 'workTitle', 'collectionId', 'characterId', 'characterName', 'linkedAt']
      .every((key) => typeof row[key] === 'string') &&
      (row['projectName'] === undefined || typeof row['projectName'] === 'string') &&
      (row['storyId'] === null || row['storyId'] === undefined || typeof row['storyId'] === 'string');
  }) : [];
}

export function upsertCharacterIpAppearance(metadata: string | null | undefined, entry: CharacterIpAppearance): string {
  const entries = readCharacterIpAppearances(metadata);
  const same = (item: CharacterIpAppearance) => item.projectId === entry.projectId &&
    (item.storyId ?? null) === (entry.storyId ?? null) && item.characterId === entry.characterId;
  const old = entries.find(same);
  return JSON.stringify({
    ...fromMetadata(metadata),
    ipAppearances: [...entries.filter((item) => !same(item)), { ...entry, linkedAt: old?.linkedAt ?? entry.linkedAt }],
  });
}

export function removeCharacterIpAppearance(metadata: string | null | undefined, projectId: string, characterId: string): string {
  return JSON.stringify({
    ...fromMetadata(metadata),
    ipAppearances: readCharacterIpAppearances(metadata).filter((entry) =>
      entry.projectId !== projectId || entry.characterId !== characterId),
  });
}

export function readArchivedLegacyLook(metadata: string | null | undefined): boolean {
  return Boolean(fromMetadata(metadata)['archivedLegacyLook']);
}

export function withArchivedLegacyLook(metadata: string | null | undefined, archived: boolean): string {
  const fields = fromMetadata(metadata);
  if (archived) {
    return JSON.stringify({ ...fields, archivedLegacyLook: true });
  }
  if (!('archivedLegacyLook' in fields)) {
    return metadata ?? JSON.stringify(fields);
  }
  delete fields['archivedLegacyLook'];
  return JSON.stringify(fields);
}
