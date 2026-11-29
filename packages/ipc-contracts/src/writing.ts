/**
 * Writing Desk IPC contracts — Pre-M14 DEC-01 + G-11.
 *
 * World (世界观), story events and character state changes (时间线), notes (资料, 评论 / 备注) and the
 * computed overview (分析) of one 作品 (a Story of the open Project). Design:
 * `docs/pre-m14/PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`.
 *
 * Every request names the Project and must match the open Project; the sender must be an
 * application window; writes are refused for a read-only Project; errors are Chinese. The
 * Renderer can never set the `origin` of a record: everything written through these channels is
 * the author's own (`USER`), so no UI path can fabricate a model suggestion.
 */

export const WRITING_CHANNELS = {
  WORLD_LIST: 'hairuibo:writing:world-list',
  WORLD_CREATE: 'hairuibo:writing:world-create',
  WORLD_UPDATE: 'hairuibo:writing:world-update',
  WORLD_DELETE: 'hairuibo:writing:world-delete',
  WORLD_LINK_ADD: 'hairuibo:writing:world-link-add',
  WORLD_LINK_REMOVE: 'hairuibo:writing:world-link-remove',
  EVENT_LIST: 'hairuibo:writing:event-list',
  EVENT_CREATE: 'hairuibo:writing:event-create',
  EVENT_UPDATE: 'hairuibo:writing:event-update',
  EVENT_DELETE: 'hairuibo:writing:event-delete',
  EVENT_LINK_ADD: 'hairuibo:writing:event-link-add',
  EVENT_LINK_REMOVE: 'hairuibo:writing:event-link-remove',
  ARC_LIST: 'hairuibo:writing:arc-list',
  ARC_CREATE: 'hairuibo:writing:arc-create',
  ARC_UPDATE: 'hairuibo:writing:arc-update',
  ARC_DELETE: 'hairuibo:writing:arc-delete',
  NOTE_LIST: 'hairuibo:writing:note-list',
  NOTE_CREATE: 'hairuibo:writing:note-create',
  NOTE_UPDATE: 'hairuibo:writing:note-update',
  NOTE_DELETE: 'hairuibo:writing:note-delete',
  NOTE_ATTACH_ASSET: 'hairuibo:writing:note-attach-asset',
  NOTE_DETACH_ASSET: 'hairuibo:writing:note-detach-asset',
  OVERVIEW_GET: 'hairuibo:writing:overview-get',
} as const;

export const WRITING_WRITE_CHANNELS: readonly string[] = [
  WRITING_CHANNELS.WORLD_CREATE,
  WRITING_CHANNELS.WORLD_UPDATE,
  WRITING_CHANNELS.WORLD_DELETE,
  WRITING_CHANNELS.WORLD_LINK_ADD,
  WRITING_CHANNELS.WORLD_LINK_REMOVE,
  WRITING_CHANNELS.EVENT_CREATE,
  WRITING_CHANNELS.EVENT_UPDATE,
  WRITING_CHANNELS.EVENT_DELETE,
  WRITING_CHANNELS.EVENT_LINK_ADD,
  WRITING_CHANNELS.EVENT_LINK_REMOVE,
  WRITING_CHANNELS.ARC_CREATE,
  WRITING_CHANNELS.ARC_UPDATE,
  WRITING_CHANNELS.ARC_DELETE,
  WRITING_CHANNELS.NOTE_CREATE,
  WRITING_CHANNELS.NOTE_UPDATE,
  WRITING_CHANNELS.NOTE_DELETE,
  WRITING_CHANNELS.NOTE_ATTACH_ASSET,
  WRITING_CHANNELS.NOTE_DETACH_ASSET,
];

export type WritingStatusDto = 'CANONICAL' | 'DRAFT' | 'SUPERSEDED';
export type WritingOriginDto = 'USER' | 'IMPORTED' | 'AI_SUGGESTION';
export type WorldKindDto = 'RULE' | 'FACTION' | 'SETTING';
export type ArcDimensionDto =
  'EMOTION' | 'GOAL' | 'BELIEF' | 'RELATIONSHIP' | 'STATUS' | 'PHYSICAL' | 'OTHER';
export type NoteKindDto = 'RESEARCH' | 'NOTE' | 'COMMENT' | 'CONTINUITY' | 'ANALYSIS';
export type NoteAnchorTypeDto =
  'STORY' | 'SCENE' | 'BEAT' | 'CHARACTER' | 'WORLD_ENTRY' | 'EVENT' | 'SCRIPT_DOCUMENT';

// ---- World ------------------------------------------------------------------------------

export interface WorldLinkDto {
  readonly id: string;
  readonly characterId: string | null;
  readonly characterName: string | null;
  readonly locationId: string | null;
  readonly locationName: string | null;
  readonly role: string | null;
}

export interface WorldEntryDto {
  readonly revision?: string;
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: WorldKindDto;
  readonly title: string;
  readonly body: string | null;
  /** FACTION: 性质; SETTING: category (社会, 文化, 科技, 历史 …). */
  readonly subtype: string | null;
  readonly status: WritingStatusDto;
  readonly origin: WritingOriginDto;
  readonly confirmedAt: string | null;
  readonly sortOrder: number;
  readonly links: readonly WorldLinkDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WritingWorldListRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly kind?: WorldKindDto;
  readonly status?: WritingStatusDto;
  /** Superseded entries are history; they are listed only on request. */
  readonly includeSuperseded?: boolean;
}

export interface WritingWorldCreateRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: WorldKindDto;
  readonly title: string;
  readonly body?: string | null;
  readonly subtype?: string | null;
  /** Default CANONICAL (the author's own entry). */
  readonly status?: WritingStatusDto;
}

/** Fields that are not sent keep their value; null clears text. */
export interface WritingWorldUpdateRequest {
  readonly projectId: string;
  readonly entryId: string;
  /** Required for structured world-bible settings; prevents overwriting a newer saved entry. */
  readonly expectedRevision?: string;
  readonly title?: string;
  readonly body?: string | null;
  readonly subtype?: string | null;
  readonly status?: WritingStatusDto;
}

export interface WritingWorldDeleteRequest {
  readonly projectId: string;
  readonly entryId: string;
}

/** Exactly one of characterId / locationId. */
export interface WritingWorldLinkAddRequest {
  readonly projectId: string;
  readonly entryId: string;
  readonly characterId?: string;
  readonly locationId?: string;
  readonly role?: string | null;
}

export interface WritingWorldLinkRemoveRequest {
  readonly projectId: string;
  readonly linkId: string;
}

export interface WritingWorldListResponse {
  readonly records: readonly WorldEntryDto[];
}

export interface WritingRemovedResponse {
  readonly removed: boolean;
}

// ---- Events -----------------------------------------------------------------------------

export interface EventLinkDto {
  readonly id: string;
  readonly sceneId: string | null;
  readonly sceneTitle: string | null;
  readonly beatId: string | null;
  readonly characterId: string | null;
  readonly characterName: string | null;
}

export interface WritingEventDto {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly description: string | null;
  readonly consequences: string | null;
  /** 故事内时间 as the author writes it ("第三天夜", "三年前"); no date is invented. */
  readonly timeLabel: string | null;
  /** Chronological story order key (author controlled). */
  readonly chronoOrder: number;
  /** Narrative presentation order, derived from the linked scenes; null when unlinked. */
  readonly narrativeOrder: number | null;
  readonly status: WritingStatusDto;
  readonly origin: WritingOriginDto;
  readonly confirmedAt: string | null;
  readonly links: readonly EventLinkDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WritingEventListRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly status?: WritingStatusDto;
  readonly includeSuperseded?: boolean;
}

export interface WritingEventCreateRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly description?: string | null;
  readonly consequences?: string | null;
  readonly timeLabel?: string | null;
  /** Default: after the last event. */
  readonly chronoOrder?: number;
  readonly status?: WritingStatusDto;
}

export interface WritingEventUpdateRequest {
  readonly projectId: string;
  readonly eventId: string;
  readonly title?: string;
  readonly description?: string | null;
  readonly consequences?: string | null;
  readonly timeLabel?: string | null;
  readonly chronoOrder?: number;
  readonly status?: WritingStatusDto;
}

export interface WritingEventDeleteRequest {
  readonly projectId: string;
  readonly eventId: string;
}

/** Exactly one of sceneId / beatId / characterId. */
export interface WritingEventLinkAddRequest {
  readonly projectId: string;
  readonly eventId: string;
  readonly sceneId?: string;
  readonly beatId?: string;
  readonly characterId?: string;
}

export interface WritingEventLinkRemoveRequest {
  readonly projectId: string;
  readonly linkId: string;
}

export interface WritingEventListResponse {
  readonly records: readonly WritingEventDto[];
}

// ---- Character state changes ---------------------------------------------------------------

export interface ArcPointDto {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  readonly characterName: string;
  readonly dimension: ArcDimensionDto;
  readonly label: string;
  readonly description: string | null;
  readonly ordinal: number;
  readonly eventId: string | null;
  readonly eventTitle: string | null;
  readonly sceneId: string | null;
  readonly sceneTitle: string | null;
  readonly narrativeOrder: number | null;
  readonly relationId: string | null;
  readonly characterStateId: string | null;
  readonly status: WritingStatusDto;
  readonly origin: WritingOriginDto;
  readonly confirmedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WritingArcListRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId?: string;
  readonly status?: WritingStatusDto;
  readonly includeSuperseded?: boolean;
}

export interface WritingArcCreateRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  readonly label: string;
  readonly dimension?: ArcDimensionDto;
  readonly description?: string | null;
  readonly ordinal?: number;
  readonly eventId?: string | null;
  readonly sceneId?: string | null;
  /** A G-08 relation that involves this character. */
  readonly relationId?: string | null;
  /** A library CharacterState of this character. */
  readonly characterStateId?: string | null;
  readonly status?: WritingStatusDto;
}

export interface WritingArcUpdateRequest {
  readonly projectId: string;
  readonly arcId: string;
  readonly label?: string;
  readonly dimension?: ArcDimensionDto;
  readonly description?: string | null;
  readonly ordinal?: number;
  readonly eventId?: string | null;
  readonly sceneId?: string | null;
  readonly relationId?: string | null;
  readonly characterStateId?: string | null;
  readonly status?: WritingStatusDto;
}

export interface WritingArcDeleteRequest {
  readonly projectId: string;
  readonly arcId: string;
}

export interface WritingArcListResponse {
  readonly records: readonly ArcPointDto[];
}

// ---- Notes ------------------------------------------------------------------------------------

export interface NoteAttachmentDto {
  readonly referenceId: string;
  readonly assetId: string;
  readonly assetName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly role: string;
}

export interface WritingNoteDto {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: NoteKindDto;
  readonly title: string | null;
  readonly body: string;
  readonly origin: WritingOriginDto;
  readonly resolvedAt: string | null;
  readonly anchorType: NoteAnchorTypeDto;
  readonly anchorId: string | null;
  readonly attachments: readonly NoteAttachmentDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** At most one of the anchor ids. */
export interface WritingNoteAnchorRequest {
  readonly sceneId?: string;
  readonly beatId?: string;
  readonly characterId?: string;
  readonly worldEntryId?: string;
  readonly eventId?: string;
  readonly scriptDocumentId?: string;
}

export interface WritingNoteListRequest extends WritingNoteAnchorRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly kind?: NoteKindDto;
  readonly resolved?: boolean;
}

export interface WritingNoteCreateRequest extends WritingNoteAnchorRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: NoteKindDto;
  readonly title?: string | null;
  readonly body?: string;
}

export interface WritingNoteUpdateRequest {
  readonly projectId: string;
  readonly noteId: string;
  readonly title?: string | null;
  readonly body?: string;
  /** COMMENT / CONTINUITY only. */
  readonly resolved?: boolean;
}

export interface WritingNoteDeleteRequest {
  readonly projectId: string;
  readonly noteId: string;
}

export interface WritingNoteAttachAssetRequest {
  readonly projectId: string;
  readonly noteId: string;
  readonly assetId: string;
  readonly role?: 'REFERENCE' | 'ATTACHMENT';
}

export interface WritingNoteDetachAssetRequest {
  readonly projectId: string;
  readonly referenceId: string;
}

export interface WritingNoteListResponse {
  readonly records: readonly WritingNoteDto[];
}

// ---- Overview (computed, never stored) -------------------------------------------------------

export interface WritingOverviewRequest {
  readonly projectId: string;
  readonly storyId: string;
}

export interface WritingOverviewDto {
  readonly storyId: string;
  readonly acts: number;
  readonly sequences: number;
  readonly scenes: number;
  readonly beats: number;
  readonly scriptCharacters: number;
  readonly cast: number;
  readonly worldRules: number;
  readonly factions: number;
  readonly settings: number;
  readonly research: number;
  readonly events: number;
  readonly arcPoints: number;
  readonly openRemarks: number;
}

export interface WritingIpcRequestMap {
  'hairuibo:writing:world-list': WritingWorldListRequest;
  'hairuibo:writing:world-create': WritingWorldCreateRequest;
  'hairuibo:writing:world-update': WritingWorldUpdateRequest;
  'hairuibo:writing:world-delete': WritingWorldDeleteRequest;
  'hairuibo:writing:world-link-add': WritingWorldLinkAddRequest;
  'hairuibo:writing:world-link-remove': WritingWorldLinkRemoveRequest;
  'hairuibo:writing:event-list': WritingEventListRequest;
  'hairuibo:writing:event-create': WritingEventCreateRequest;
  'hairuibo:writing:event-update': WritingEventUpdateRequest;
  'hairuibo:writing:event-delete': WritingEventDeleteRequest;
  'hairuibo:writing:event-link-add': WritingEventLinkAddRequest;
  'hairuibo:writing:event-link-remove': WritingEventLinkRemoveRequest;
  'hairuibo:writing:arc-list': WritingArcListRequest;
  'hairuibo:writing:arc-create': WritingArcCreateRequest;
  'hairuibo:writing:arc-update': WritingArcUpdateRequest;
  'hairuibo:writing:arc-delete': WritingArcDeleteRequest;
  'hairuibo:writing:note-list': WritingNoteListRequest;
  'hairuibo:writing:note-create': WritingNoteCreateRequest;
  'hairuibo:writing:note-update': WritingNoteUpdateRequest;
  'hairuibo:writing:note-delete': WritingNoteDeleteRequest;
  'hairuibo:writing:note-attach-asset': WritingNoteAttachAssetRequest;
  'hairuibo:writing:note-detach-asset': WritingNoteDetachAssetRequest;
  'hairuibo:writing:overview-get': WritingOverviewRequest;
}

export interface WritingIpcResponseMap {
  'hairuibo:writing:world-list': WritingWorldListResponse;
  'hairuibo:writing:world-create': WorldEntryDto;
  'hairuibo:writing:world-update': WorldEntryDto;
  'hairuibo:writing:world-delete': WritingRemovedResponse;
  'hairuibo:writing:world-link-add': WorldEntryDto;
  'hairuibo:writing:world-link-remove': WorldEntryDto;
  'hairuibo:writing:event-list': WritingEventListResponse;
  'hairuibo:writing:event-create': WritingEventDto;
  'hairuibo:writing:event-update': WritingEventDto;
  'hairuibo:writing:event-delete': WritingRemovedResponse;
  'hairuibo:writing:event-link-add': WritingEventDto;
  'hairuibo:writing:event-link-remove': WritingEventDto;
  'hairuibo:writing:arc-list': WritingArcListResponse;
  'hairuibo:writing:arc-create': ArcPointDto;
  'hairuibo:writing:arc-update': ArcPointDto;
  'hairuibo:writing:arc-delete': WritingRemovedResponse;
  'hairuibo:writing:note-list': WritingNoteListResponse;
  'hairuibo:writing:note-create': WritingNoteDto;
  'hairuibo:writing:note-update': WritingNoteDto;
  'hairuibo:writing:note-delete': WritingRemovedResponse;
  'hairuibo:writing:note-attach-asset': WritingNoteDto;
  'hairuibo:writing:note-detach-asset': WritingNoteDto;
  'hairuibo:writing:overview-get': WritingOverviewDto;
}
