/**
 * Screenplay (写作台 剧本) IPC contracts — Pre-M14 G-06.
 *
 * The 36 `script:*` / `aiwriting:*` channel names were declared in M07 with no payload types and
 * no handler. This file gives 28 of them typed payloads over the existing Screenplay Engine
 * (no second engine) and classifies the other 8 explicitly instead of faking them:
 *
 * NOT SERVED (declared names are kept; nothing handles them, Preload does not expose them):
 * - `script:autosave-*` (3): autosave scheduling is owned by the editor. Every block command
 *   below is persisted immediately in one Project database transaction; there is no Main-side
 *   scheduler that could honestly "save" content it does not hold.
 * - `aiwriting:request`, `edit-proposal-create/apply/validate/reject` (5): there is no approved
 *   screenplay AI provider path (only a mock gateway exists). `aiwriting:get-capabilities`
 *   is served and answers `available: false` so the UI can hide the AI controls.
 *
 * Rules enforced by this contract: every request names the Project and must match the open
 * Project; the sender must be an application window; writes are refused for a read-only
 * Project; errors are structured with Chinese messages; no file path ever crosses (import
 * takes TEXT, export returns TEXT plus a file-name hint).
 */

import { SCREENPLAY_CHANNELS as C } from './channels';

/** Channels with a real implementation. */
export const SCREENPLAY_SERVED_CHANNELS = {
  DOCUMENT_LIST: C.SCRIPT_DOCUMENT_LIST,
  DOCUMENT_GET: C.SCRIPT_DOCUMENT_GET,
  DOCUMENT_CREATE: C.SCRIPT_DOCUMENT_CREATE,
  DOCUMENT_UPDATE: C.SCRIPT_DOCUMENT_UPDATE,
  DOCUMENT_DELETE: C.SCRIPT_DOCUMENT_DELETE,
  BLOCK_ADD: C.SCRIPT_BLOCK_ADD,
  BLOCK_UPDATE: C.SCRIPT_BLOCK_UPDATE,
  BLOCK_REMOVE: C.SCRIPT_BLOCK_REMOVE,
  BLOCK_REORDER: C.SCRIPT_BLOCK_REORDER,
  REFERENCE_ADD: C.SCRIPT_REFERENCE_ADD,
  REFERENCE_REMOVE: C.SCRIPT_REFERENCE_REMOVE,
  REFERENCE_UPDATE: C.SCRIPT_REFERENCE_UPDATE,
  VERSION_CHECKPOINT: C.SCRIPT_VERSION_CHECKPOINT,
  VERSION_RESTORE: C.SCRIPT_VERSION_RESTORE,
  VERSION_LIST: C.SCRIPT_VERSION_LIST,
  SCENE_BIND: C.SCRIPT_SCENE_BIND,
  SCENE_UNBIND: C.SCRIPT_SCENE_UNBIND,
  SCENE_GET_BINDING: C.SCRIPT_SCENE_GET_BINDING,
  SYNC_EVALUATE: C.SCRIPT_SYNC_EVALUATE,
  SYNC_APPLY: C.SCRIPT_SYNC_APPLY,
  NAVIGATOR_GET_ITEMS: C.SCRIPT_NAVIGATOR_GET_ITEMS,
  NAVIGATOR_NAVIGATE: C.SCRIPT_NAVIGATOR_NAVIGATE,
  SEARCH: C.SCRIPT_SEARCH,
  REPLACE: C.SCRIPT_REPLACE,
  METRICS_GET: C.SCRIPT_METRICS_GET,
  IMPORT: C.SCRIPT_IMPORT,
  EXPORT: C.SCRIPT_EXPORT,
  AI_WRITING_GET_CAPABILITIES: C.AI_WRITING_GET_CAPABILITIES,
} as const;

/** Declared channel names that are deliberately NOT served (see the header). */
export const SCREENPLAY_UNSERVED_CHANNELS = {
  AUTOSAVE_CONFIGURE: C.SCRIPT_AUTOSAVE_CONFIGURE,
  AUTOSAVE_GET_STATE: C.SCRIPT_AUTOSAVE_GET_STATE,
  AUTOSAVE_FORCE_SAVE: C.SCRIPT_AUTOSAVE_FORCE_SAVE,
  AI_WRITING_REQUEST: C.AI_WRITING_REQUEST,
  AI_EDIT_PROPOSAL_CREATE: C.AI_EDIT_PROPOSAL_CREATE,
  AI_EDIT_PROPOSAL_APPLY: C.AI_EDIT_PROPOSAL_APPLY,
  AI_EDIT_PROPOSAL_VALIDATE: C.AI_EDIT_PROPOSAL_VALIDATE,
  AI_EDIT_PROPOSAL_REJECT: C.AI_EDIT_PROPOSAL_REJECT,
} as const;

/** Served channels that change stored data (refused for a read-only Project). */
export const SCREENPLAY_WRITE_CHANNELS: readonly string[] = [
  C.SCRIPT_DOCUMENT_CREATE,
  C.SCRIPT_DOCUMENT_UPDATE,
  C.SCRIPT_DOCUMENT_DELETE,
  C.SCRIPT_BLOCK_ADD,
  C.SCRIPT_BLOCK_UPDATE,
  C.SCRIPT_BLOCK_REMOVE,
  C.SCRIPT_BLOCK_REORDER,
  C.SCRIPT_REFERENCE_ADD,
  C.SCRIPT_REFERENCE_REMOVE,
  C.SCRIPT_REFERENCE_UPDATE,
  C.SCRIPT_VERSION_CHECKPOINT,
  C.SCRIPT_VERSION_RESTORE,
  C.SCRIPT_SCENE_BIND,
  C.SCRIPT_SCENE_UNBIND,
  C.SCRIPT_SYNC_APPLY,
  C.SCRIPT_REPLACE,
  C.SCRIPT_IMPORT,
];

// ---- DTOs ---------------------------------------------------------------------------------

export type ScriptDocumentTypeDto =
  'MAIN' | 'ALTERNATE_DRAFT' | 'REVISION_DRAFT' | 'EPISODE_SCRIPT' | 'CUSTOM';
export type ScriptBlockTypeDto =
  | 'SCENE_HEADING'
  | 'ACTION'
  | 'CHARACTER'
  | 'DIALOGUE'
  | 'PARENTHETICAL'
  | 'TRANSITION'
  | 'SHOT'
  | 'NOTE';
export type ScriptReferenceEntityTypeDto = 'CHARACTER' | 'LOCATION' | 'ASSET' | 'PROP' | 'SCENE';
export type ScriptImportExportFormatDto = 'json' | 'fountain' | 'plain_text';
export type ScriptExportFormatDto = ScriptImportExportFormatDto | 'douyin_submission';

export interface ScriptDocumentDto {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly documentType: ScriptDocumentTypeDto;
  readonly schemaVersion: number;
  readonly contentVersion: number;
  readonly status: 'ACTIVE' | 'ARCHIVED' | 'DELETED';
  readonly currentVersionId: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ScriptBlockDto {
  readonly id: string;
  readonly documentId: string;
  readonly sceneId: string | null;
  readonly index: number;
  readonly type: ScriptBlockTypeDto;
  readonly text: string;
  readonly attrsJson: string | null;
  readonly marksJson: string | null;
  readonly metadataJson: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ScriptReferenceDto {
  readonly id: string;
  readonly documentId: string;
  readonly blockId: string | null;
  readonly entityType: ScriptReferenceEntityTypeDto;
  readonly entityId: string;
  readonly startOffset: number | null;
  readonly endOffset: number | null;
  readonly displayText: string | null;
  readonly metadataJson: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A version without its (large) snapshot. */
export interface ScriptVersionSummaryDto {
  readonly id: string;
  readonly documentId: string;
  readonly versionNumber: number;
  readonly label: string | null;
  readonly reason: string;
  readonly checksum: string;
  readonly blockCount: number;
  readonly createdAt: string;
}

export interface ScriptSyncActionDto {
  readonly type: 'BIND' | 'UNBIND' | 'CONFLICT' | 'NOOP';
  readonly sceneId: string;
  readonly sceneTitle: string | null;
  readonly blockId: string | null;
  readonly blockType: string | null;
  readonly reason: string;
}

export interface ScriptSyncEvaluationDto {
  readonly projectId: string;
  readonly storyId: string;
  readonly actions: readonly ScriptSyncActionDto[];
  readonly totalScenes: number;
  readonly totalBindings: number;
  readonly conflictCount: number;
}

export interface ScriptSyncResultDto {
  readonly applied: number;
  readonly skipped: number;
  readonly failed: number;
  readonly details: readonly {
    readonly action: ScriptSyncActionDto;
    readonly success: boolean;
    readonly message: string;
  }[];
}

export type ScriptSceneBindingStateDto = 'BOUND' | 'STORY_ONLY' | 'SCRIPT_UNBOUND' | 'CONFLICT';

export interface ScriptNavigatorItemDto {
  readonly sceneId: string;
  readonly sceneTitle: string | null;
  readonly sequenceId: string | null;
  readonly actId: string | null;
  readonly sortOrder: number;
  readonly bindingState: ScriptSceneBindingStateDto;
  readonly boundBlocks: readonly ScriptBlockDto[];
  readonly documentIds: readonly string[];
}

export interface ScriptNavigatorResultDto {
  readonly projectId: string;
  readonly storyId: string;
  readonly items: readonly ScriptNavigatorItemDto[];
  readonly totalCount: number;
  readonly boundCount: number;
  readonly storyOnlyCount: number;
  readonly scriptUnboundCount: number;
  readonly conflictCount: number;
}

export interface ScriptSearchMatchDto {
  readonly blockId: string;
  readonly blockType: ScriptBlockTypeDto;
  readonly matchStart: number;
  readonly matchEnd: number;
  readonly matchedText: string;
  readonly sceneId?: string;
}

export interface ScriptMetricsDto {
  readonly totalWordCount: number;
  readonly currentSceneWordCount: number;
  readonly dialogueWordCount: number;
  readonly actionWordCount: number;
  readonly dialogueRatio: number;
  readonly actionRatio: number;
  readonly characterDialogueCounts: Readonly<Record<string, number>>;
  readonly pageEstimate: number;
  readonly estimatedDuration: number;
}

export interface ScriptImportReportDto {
  readonly format: ScriptImportExportFormatDto;
  readonly totalBlocks: number;
  readonly blockTypeCounts: Readonly<Record<string, number>>;
  readonly unboundScenes: readonly {
    readonly blockIndex: number;
    readonly sceneHeading: string;
    readonly sceneId: string | null;
  }[];
  readonly warnings: readonly {
    readonly severity: string;
    readonly code: string;
    readonly message: string;
    readonly line?: number;
    readonly blockIndex?: number;
  }[];
  readonly hasErrors: boolean;
  /** Block-anchored references re-attached (same position, identical text) / dropped. */
  readonly referencesKept: number;
  readonly referencesDropped: number;
}

// ---- Requests -------------------------------------------------------------------------------

interface Scoped {
  readonly projectId: string;
}

export interface ScriptDocumentListRequest extends Scoped {
  readonly storyId?: string;
}
export interface ScriptDocumentGetRequest extends Scoped {
  readonly documentId: string;
}
export interface ScriptDocumentCreateRequest extends Scoped {
  readonly storyId: string;
  readonly title: string;
  readonly documentType?: ScriptDocumentTypeDto;
  readonly metadata?: string;
}
export interface ScriptDocumentUpdateRequest extends Scoped {
  readonly documentId: string;
  readonly title?: string;
  readonly documentType?: ScriptDocumentTypeDto;
  /** Only ACTIVE or ARCHIVED; deleting is its own operation. */
  readonly status?: 'ACTIVE' | 'ARCHIVED';
  readonly metadata?: string | null;
}
export interface ScriptDocumentDeleteRequest extends Scoped {
  readonly documentId: string;
  /** Must be `true`. */
  readonly confirm: boolean;
}
export interface ScriptBlockAddRequest extends Scoped {
  readonly documentId: string;
  readonly index: number;
  readonly type: ScriptBlockTypeDto;
  readonly text?: string;
  readonly sceneId?: string;
  readonly attrsJson?: string;
  readonly marksJson?: string;
  readonly metadataJson?: string;
}
export interface ScriptBlockUpdateRequest extends Scoped {
  readonly blockId: string;
  readonly index?: number;
  readonly type?: ScriptBlockTypeDto;
  readonly text?: string;
  readonly sceneId?: string | null;
  readonly attrsJson?: string | null;
  readonly marksJson?: string | null;
  readonly metadataJson?: string | null;
}
export interface ScriptBlockRemoveRequest extends Scoped {
  readonly blockId: string;
}
export interface ScriptBlockReorderRequest extends Scoped {
  readonly documentId: string;
  /** Exactly the document's block ids, in the new order. */
  readonly orderedBlockIds: readonly string[];
}
export interface ScriptReferenceAddRequest extends Scoped {
  readonly documentId: string;
  readonly blockId?: string;
  readonly entityType: ScriptReferenceEntityTypeDto;
  readonly entityId: string;
  readonly startOffset?: number;
  readonly endOffset?: number;
  readonly displayText?: string;
  readonly metadataJson?: string;
}
export interface ScriptReferenceRemoveRequest extends Scoped {
  readonly referenceId: string;
}
export interface ScriptReferenceUpdateRequest extends Scoped {
  readonly referenceId: string;
  readonly blockId?: string | null;
  readonly startOffset?: number | null;
  readonly endOffset?: number | null;
  readonly displayText?: string | null;
  readonly metadataJson?: string | null;
}
export interface ScriptVersionCheckpointRequest extends Scoped {
  readonly documentId: string;
  readonly label?: string;
}
export interface ScriptVersionRestoreRequest extends Scoped {
  readonly documentId: string;
  readonly versionId: string;
}
export interface ScriptVersionListRequest extends Scoped {
  readonly documentId: string;
}
export interface ScriptSceneBindRequest extends Scoped {
  readonly blockId: string;
  readonly sceneId: string;
  /** Move a block that is already bound to another scene (default false → refused). */
  readonly rebind?: boolean;
}
export interface ScriptSceneUnbindRequest extends Scoped {
  readonly blockId: string;
}
export interface ScriptSceneGetBindingRequest extends Scoped {
  readonly sceneId: string;
}
export interface ScriptSyncRequest extends Scoped {
  readonly storyId: string;
}
export interface ScriptNavigatorNavigateRequest extends Scoped {
  readonly sceneId: string;
}
export interface ScriptSearchRequest extends Scoped {
  readonly documentId: string;
  readonly text: string;
  readonly caseSensitive?: boolean;
  readonly wholeWord?: boolean;
  readonly scope: 'CURRENT_SCENE' | 'CURRENT_SCRIPT' | 'ALL_SCRIPTS';
  readonly sceneId?: string;
}
export type ScriptReplaceTarget =
  | {
      readonly kind: 'MATCH';
      readonly blockId: string;
      readonly matchStart: number;
      readonly matchEnd: number;
      /** The text the caller saw at that range; a stale range is refused. */
      readonly expectedText: string;
      readonly scope?: 'ALL_SCRIPTS';
    }
  | {
      readonly kind: 'ALL';
      readonly text: string;
      readonly caseSensitive?: boolean;
      readonly wholeWord?: boolean;
      readonly scope: 'CURRENT_SCENE' | 'CURRENT_SCRIPT' | 'ALL_SCRIPTS';
      readonly sceneId?: string;
    };
export interface ScriptReplaceRequest extends Scoped {
  readonly documentId: string;
  readonly replacementText: string;
  readonly target: ScriptReplaceTarget;
}
export interface ScriptMetricsGetRequest extends Scoped {
  readonly documentId: string;
  readonly currentSceneId?: string;
}
export interface ScriptImportRequest extends Scoped {
  readonly documentId: string;
  readonly format: ScriptImportExportFormatDto;
  /** The file CONTENT as text (never a path), at most 5 MiB. */
  readonly content: string;
  /** Create a restore point first (default true). */
  readonly createCheckpoint?: boolean;
}
export interface ScriptExportRequest extends Scoped {
  readonly documentId: string;
  readonly format: ScriptExportFormatDto;
}
export type ScriptAiWritingCapabilitiesRequest = Scoped;

// ---- Responses --------------------------------------------------------------------------------

export interface ScriptDocumentListResponse {
  readonly records: readonly ScriptDocumentDto[];
}
export interface ScriptDocumentFullResponse {
  readonly document: ScriptDocumentDto;
  readonly blocks: readonly ScriptBlockDto[];
  readonly references: readonly ScriptReferenceDto[];
}
export interface ScriptDocumentDeleteResponse {
  readonly unboundBlocks: number;
}
export interface ScriptRemovedResponse {
  readonly removed: boolean;
}
export interface ScriptBlockReorderResponse {
  readonly blocks: readonly ScriptBlockDto[];
}
export interface ScriptVersionListResponse {
  readonly records: readonly ScriptVersionSummaryDto[];
}
export interface ScriptVersionRestoreResponse {
  readonly document: ScriptDocumentDto;
  readonly blocks: readonly ScriptBlockDto[];
  readonly beforeRestoreVersionId: string;
  /** Block-anchored references re-attached (same position, identical text) / dropped. */
  readonly referencesKept: number;
  readonly referencesDropped: number;
}
export interface ScriptSceneBindResponse {
  readonly block: ScriptBlockDto;
  readonly previousSceneId: string | null;
}
export interface ScriptSceneUnbindResponse {
  readonly block: ScriptBlockDto;
  readonly unboundSceneId: string | null;
}
export interface ScriptSceneBindingResponse {
  readonly sceneId: string;
  readonly projectId: string;
  readonly blocks: readonly ScriptBlockDto[];
}
export interface ScriptNavigatorNavigateResponse {
  readonly item: ScriptNavigatorItemDto | null;
}
export interface ScriptSearchResponse {
  readonly records: readonly ScriptSearchMatchDto[];
}
export interface ScriptReplaceResponse {
  readonly count: number;
  readonly affectedBlockIds: readonly string[];
}
export interface ScriptExportResponse {
  readonly format: ScriptExportFormatDto;
  readonly content: string;
  readonly fileNameHint: string;
}
export interface ScriptAiWritingCapabilitiesResponse {
  /** Always false until an approved screenplay AI path exists. */
  readonly available: false;
  readonly reasonCode: 'NOT_IMPLEMENTED';
  readonly reason: string;
  readonly operations: readonly never[];
}

export interface ScreenplayIpcRequestMap {
  'hairuibo:script:document-list': ScriptDocumentListRequest;
  'hairuibo:script:document-get': ScriptDocumentGetRequest;
  'hairuibo:script:document-create': ScriptDocumentCreateRequest;
  'hairuibo:script:document-update': ScriptDocumentUpdateRequest;
  'hairuibo:script:document-delete': ScriptDocumentDeleteRequest;
  'hairuibo:script:block-add': ScriptBlockAddRequest;
  'hairuibo:script:block-update': ScriptBlockUpdateRequest;
  'hairuibo:script:block-remove': ScriptBlockRemoveRequest;
  'hairuibo:script:block-reorder': ScriptBlockReorderRequest;
  'hairuibo:script:reference-add': ScriptReferenceAddRequest;
  'hairuibo:script:reference-remove': ScriptReferenceRemoveRequest;
  'hairuibo:script:reference-update': ScriptReferenceUpdateRequest;
  'hairuibo:script:version-checkpoint': ScriptVersionCheckpointRequest;
  'hairuibo:script:version-restore': ScriptVersionRestoreRequest;
  'hairuibo:script:version-list': ScriptVersionListRequest;
  'hairuibo:script:scene-bind': ScriptSceneBindRequest;
  'hairuibo:script:scene-unbind': ScriptSceneUnbindRequest;
  'hairuibo:script:scene-get-binding': ScriptSceneGetBindingRequest;
  'hairuibo:script:sync-evaluate': ScriptSyncRequest;
  'hairuibo:script:sync-apply': ScriptSyncRequest;
  'hairuibo:script:navigator-get-items': ScriptSyncRequest;
  'hairuibo:script:navigator-navigate': ScriptNavigatorNavigateRequest;
  'hairuibo:script:search': ScriptSearchRequest;
  'hairuibo:script:replace': ScriptReplaceRequest;
  'hairuibo:script:metrics-get': ScriptMetricsGetRequest;
  'hairuibo:script:import': ScriptImportRequest;
  'hairuibo:script:export': ScriptExportRequest;
  'hairuibo:aiwriting:get-capabilities': ScriptAiWritingCapabilitiesRequest;
}

export interface ScreenplayIpcResponseMap {
  'hairuibo:script:document-list': ScriptDocumentListResponse;
  'hairuibo:script:document-get': ScriptDocumentFullResponse;
  'hairuibo:script:document-create': ScriptDocumentDto;
  'hairuibo:script:document-update': ScriptDocumentDto;
  'hairuibo:script:document-delete': ScriptDocumentDeleteResponse;
  'hairuibo:script:block-add': ScriptBlockDto;
  'hairuibo:script:block-update': ScriptBlockDto;
  'hairuibo:script:block-remove': ScriptRemovedResponse;
  'hairuibo:script:block-reorder': ScriptBlockReorderResponse;
  'hairuibo:script:reference-add': ScriptReferenceDto;
  'hairuibo:script:reference-remove': ScriptRemovedResponse;
  'hairuibo:script:reference-update': ScriptReferenceDto;
  'hairuibo:script:version-checkpoint': ScriptVersionSummaryDto;
  'hairuibo:script:version-restore': ScriptVersionRestoreResponse;
  'hairuibo:script:version-list': ScriptVersionListResponse;
  'hairuibo:script:scene-bind': ScriptSceneBindResponse;
  'hairuibo:script:scene-unbind': ScriptSceneUnbindResponse;
  'hairuibo:script:scene-get-binding': ScriptSceneBindingResponse;
  'hairuibo:script:sync-evaluate': ScriptSyncEvaluationDto;
  'hairuibo:script:sync-apply': ScriptSyncResultDto;
  'hairuibo:script:navigator-get-items': ScriptNavigatorResultDto;
  'hairuibo:script:navigator-navigate': ScriptNavigatorNavigateResponse;
  'hairuibo:script:search': ScriptSearchResponse;
  'hairuibo:script:replace': ScriptReplaceResponse;
  'hairuibo:script:metrics-get': ScriptMetricsDto;
  'hairuibo:script:import': ScriptImportReportDto;
  'hairuibo:script:export': ScriptExportResponse;
  'hairuibo:aiwriting:get-capabilities': ScriptAiWritingCapabilitiesResponse;
}
