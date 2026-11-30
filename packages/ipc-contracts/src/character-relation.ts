/**
 * Character relationship IPC contracts — Pre-M14 G-08.
 *
 * Directed relations between two characters of the same Project: a short label (同盟 / 对立 /
 * 旧识 …) and a tone. Stored once in the Project database (t_char_relation); the relation
 * graph in 作品集 and the 人物关系 list in 角色库 are views of the same rows.
 *
 * Every request names the Project and must match the open Project; the sender must be an
 * application window; writes are refused for a read-only Project; errors are Chinese.
 */

export const CHARACTER_RELATION_CHANNELS = {
  LIST: 'hairuibo:character:relation-list',
  CREATE: 'hairuibo:character:relation-create',
  UPDATE: 'hairuibo:character:relation-update',
  DELETE: 'hairuibo:character:relation-delete',
} as const;

export const CHARACTER_RELATION_WRITE_CHANNELS: readonly string[] = [
  CHARACTER_RELATION_CHANNELS.CREATE,
  CHARACTER_RELATION_CHANNELS.UPDATE,
  CHARACTER_RELATION_CHANNELS.DELETE,
];

export type CharacterRelationToneDto = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';

export interface CharacterRelationDto {
  readonly id: string;
  readonly projectId: string;
  readonly fromCharacterId: string;
  readonly fromName: string;
  readonly toCharacterId: string;
  readonly toName: string;
  readonly label: string;
  readonly tone: CharacterRelationToneDto;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CharacterRelationListRequest {
  readonly projectId: string;
  /** Only relations that start or end at this character. Omit for the whole Project graph. */
  readonly characterId?: string;
}

export interface CharacterRelationCreateRequest {
  readonly projectId: string;
  readonly fromCharacterId: string;
  readonly toCharacterId: string;
  readonly label: string;
  readonly tone?: CharacterRelationToneDto;
  readonly note?: string | null;
  /** Add the reverse direction in the same transaction, with this label and the same tone and note. */
  readonly reverseLabel?: string;
}

/** Endpoints are immutable: delete and create to re-point a relation. */
export interface CharacterRelationUpdateRequest {
  readonly projectId: string;
  readonly relationId: string;
  readonly label?: string;
  readonly tone?: CharacterRelationToneDto;
  readonly note?: string | null;
}

export interface CharacterRelationDeleteRequest {
  readonly projectId: string;
  readonly relationId: string;
}

export interface CharacterRelationListResponse {
  readonly records: readonly CharacterRelationDto[];
}

export interface CharacterRelationDeleteResponse {
  readonly removed: boolean;
}

export interface CharacterRelationIpcRequestMap {
  'hairuibo:character:relation-list': CharacterRelationListRequest;
  'hairuibo:character:relation-create': CharacterRelationCreateRequest;
  'hairuibo:character:relation-update': CharacterRelationUpdateRequest;
  'hairuibo:character:relation-delete': CharacterRelationDeleteRequest;
}

export interface CharacterRelationIpcResponseMap {
  'hairuibo:character:relation-list': CharacterRelationListResponse;
  'hairuibo:character:relation-create': CharacterRelationDto;
  'hairuibo:character:relation-update': CharacterRelationDto;
  'hairuibo:character:relation-delete': CharacterRelationDeleteResponse;
}
