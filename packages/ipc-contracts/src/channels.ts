/**
 * IPC Channel Definitions
 *
 * All IPC channel names are defined here as a single source of truth.
 * Channel naming convention: hairuibo:<domain>:<action>
 *
 * Only channels listed here are allowed in the IPC whitelist.
 * Any channel not in this list must be rejected by both Main and Preload.
 */

// ---- App Domain Channels ----
import { PROMPT_CHANNELS } from './prompt-workspace';
import { REFERENCE_LIBRARY_CHANNELS } from './reference-library';
import { PORTFOLIO_CHANNELS } from './portfolio';
import { WORKFLOW_CHANNELS } from './workflow';
import { COMFYUI_CHANNELS } from './comfyui';
import { EXECUTION_CHANNELS } from './execution';
import { SETTINGS_CHANNELS } from './settings';
import { CHARACTER_RELATION_CHANNELS } from './character-relation';
import { STORY_PROFILE_CHANNELS } from './story-profile';
import { WORK_CHANNELS } from './work';
import { WORK_ENTRY_CHANNELS } from './work-entry';
import { WRITING_CHANNELS } from './writing';
import { WORKSPACE_CHANNELS } from './workspace';
import { ASSET_VERSION_BYTES_CHANNELS } from './asset-version-bytes';
import { LIBRARY_CHANNELS } from './library';
import { WORLD_MAP_V2_CHANNELS } from './world-map-v2';
import { FILM_PRODUCTION_CHANNELS } from './film-production';

export const APP_CHANNELS = {
  GET_VERSION: 'hairuibo:app:get-version',
} as const;

// ---- Project Domain Channels (M03) ----

export const PROJECT_CHANNELS = {
  // Lifecycle
  CREATE: 'hairuibo:project:create',
  OPEN: 'hairuibo:project:open',
  CLOSE: 'hairuibo:project:close',
  SWITCH: 'hairuibo:project:switch',
  RENAME: 'hairuibo:project:rename',
  ARCHIVE: 'hairuibo:project:archive',
  UNARCHIVE: 'hairuibo:project:unarchive',
  DELETE: 'hairuibo:project:delete',

  // Session
  GET_CURRENT_CONTEXT: 'hairuibo:project:get-current-context',
  GET_CURRENT_PROJECT_ID: 'hairuibo:project:get-current-project-id',

  // Registry
  LIST_RECENT: 'hairuibo:project:list-recent',
  RESOLVE_ROOT: 'hairuibo:project:resolve-root',
  REMOVE_REGISTRATION: 'hairuibo:project:remove-registration',
  BATCH_HEALTH_CHECK: 'hairuibo:project:batch-health-check',

  // Health
  HEALTH_CHECK: 'hairuibo:project:health-check',

  // Operations
  DUPLICATE: 'hairuibo:project:duplicate',
  REBIND: 'hairuibo:project:rebind',
  RELOCATE: 'hairuibo:project:relocate',

  // Backup & Restore
  BACKUP: 'hairuibo:project:backup',
  RESTORE: 'hairuibo:project:restore',

  // Export & Import
  EXPORT: 'hairuibo:project:export',
  IMPORT: 'hairuibo:project:import',

  // Secure project entry (Pre-M14 G-02): Main-owned paths, no path in or out
  CREATE_WITH_DIALOG: 'hairuibo:project:create-with-dialog',
  LIST: 'hairuibo:project:list',
  OPEN_BY_ID: 'hairuibo:project:open-by-id',
  // Works of the other registered projects (read-only catalog for the 作品集; no path in or out)
  LIST_WORKS: 'hairuibo:project:list-works',
  // Main-owned location picker (Pre-M14 G-02 residual): returns an opaque one-time grant
  PICK_PATH: 'hairuibo:project:pick-path',
} as const;

// ---- Asset Domain Channels (M04) ----

export const ASSET_CHANNELS = {
  READ_MODEL: 'hairuibo:asset:read-model',
  // Asset CRUD
  GET: 'hairuibo:asset:get',
  LIST: 'hairuibo:asset:list',
  UPDATE: 'hairuibo:asset:update',

  // Import & Replace
  IMPORT: 'hairuibo:asset:import',
  REPLACE: 'hairuibo:asset:replace',

  // Version
  RESTORE_VERSION: 'hairuibo:asset:restore-version',

  // Health & Repair
  GET_HEALTH: 'hairuibo:asset:get-health',
  RELINK: 'hairuibo:asset:relink',

  // Delete & Recycle
  RECYCLE: 'hairuibo:asset:recycle',
  RESTORE_FROM_RECYCLE: 'hairuibo:asset:restore-from-recycle',
  FORCE_DELETE: 'hairuibo:asset:force-delete',
  PURGE: 'hairuibo:asset:purge',

  // Fork
  FORK: 'hairuibo:asset:fork',

  // Reference
  LIST_REFERENCES: 'hairuibo:asset:list-references',
  ATTACH_REFERENCE: 'hairuibo:asset:attach-reference',
  DETACH_REFERENCE: 'hairuibo:asset:detach-reference',

  // Tag
  LIST_TAGS: 'hairuibo:asset:list-tags',
  ADD_TAG: 'hairuibo:asset:add-tag',
  REMOVE_TAG: 'hairuibo:asset:remove-tag',

  // Temporary Asset
  CREATE_TEMPORARY: 'hairuibo:asset:create-temporary',
  PROMOTE_TEMPORARY: 'hairuibo:asset:promote-temporary',
  CLEANUP_EXPIRED: 'hairuibo:asset:cleanup-expired',

  // Provenance
  GET_PROVENANCE: 'hairuibo:asset:get-provenance',

  // Link
  CREATE_LINK: 'hairuibo:asset:create-link',
  UPDATE_LINK: 'hairuibo:asset:update-link',
  DISCONNECT_LINK: 'hairuibo:asset:disconnect-link',
  LIST_LINKS: 'hairuibo:asset:list-links',
} as const;

// ---- Character Domain Channels (M05) ----

export const CHARACTER_CHANNELS = {
  // Collection CRUD
  COLLECTION_LIST: 'hairuibo:character:collection-list',
  COLLECTION_GET: 'hairuibo:character:collection-get',
  COLLECTION_CREATE: 'hairuibo:character:collection-create',
  COLLECTION_UPDATE: 'hairuibo:character:collection-update',
  COLLECTION_DELETE: 'hairuibo:character:collection-delete',

  // Character CRUD + lifecycle
  CHARACTER_LIST: 'hairuibo:character:list',
  CHARACTER_LIST_BY_PROJECT: 'hairuibo:character:list-by-project',
  CHARACTER_GET: 'hairuibo:character:get',
  CHARACTER_GET_WITH_STATES: 'hairuibo:character:get-with-states',
  CHARACTER_CREATE: 'hairuibo:character:create',
  CHARACTER_UPDATE: 'hairuibo:character:update',
  CHARACTER_RENAME: 'hairuibo:character:rename',
  CHARACTER_MOVE: 'hairuibo:character:move',
  CHARACTER_ARCHIVE: 'hairuibo:character:archive',
  CHARACTER_RESTORE: 'hairuibo:character:restore',
  CHARACTER_COPY: 'hairuibo:character:copy',
  CHARACTER_IP_TRANSFER: 'hairuibo:character:ip-transfer',
  CHARACTER_IP_SYNC_APPEARANCE: 'hairuibo:character:ip-sync-appearance',
  CHARACTER_IP_COPY_LOOK_ACROSS_WORKS: 'hairuibo:character:ip-copy-look-across-works',
  CHARACTER_IP_CROSS_PROJECT_APPEARANCES: 'hairuibo:character:ip-cross-project-appearances',
  LOOK_REUSE_OPTIONS: 'hairuibo:character:look-reuse-options',
  LOOK_REUSE: 'hairuibo:character:look-reuse',
  CHARACTER_DELETE_GUARD: 'hairuibo:character:delete-guard',
  CHARACTER_DELETE: 'hairuibo:character:delete',
  CHARACTER_SEARCH: 'hairuibo:character:search',
  CHARACTER_LIST_ARCHIVED: 'hairuibo:character:list-archived',

  // State CRUD + lifecycle
  STATE_LIST: 'hairuibo:character:state-list',
  STATE_GET: 'hairuibo:character:state-get',
  STATE_CREATE: 'hairuibo:character:state-create',
  STATE_UPDATE: 'hairuibo:character:state-update',
  STATE_COPY: 'hairuibo:character:state-copy',
  STATE_SET_DEFAULT: 'hairuibo:character:state-set-default',
  STATE_DELETE_GUARD: 'hairuibo:character:state-delete-guard',
  STATE_DELETE: 'hairuibo:character:state-delete',
  EFFECTIVE_PROFILE: 'hairuibo:character:effective-profile',

  // Portrait / Voice resolver
  RESOLVE_PORTRAIT: 'hairuibo:character:resolve-portrait',
  RESOLVE_FACE_CLOSEUP: 'hairuibo:character:resolve-face-closeup',
  RESOLVE_VOICE: 'hairuibo:character:resolve-voice',

  // Timeline
  TIMELINE_LIST: 'hairuibo:character:timeline-list',
  TIMELINE_GET: 'hairuibo:character:timeline-get',
  TIMELINE_CREATE: 'hairuibo:character:timeline-create',
  TIMELINE_UPDATE: 'hairuibo:character:timeline-update',
  TIMELINE_DELETE: 'hairuibo:character:timeline-delete',
  TIMELINE_ADD_PARTICIPANT: 'hairuibo:character:timeline-add-participant',
  TIMELINE_REMOVE_PARTICIPANT: 'hairuibo:character:timeline-remove-participant',
  TIMELINE_REORDER: 'hairuibo:character:timeline-reorder',

  // Asset binding
  QUERY_CHARACTER_REFERENCES: 'hairuibo:character:query-character-references',
  QUERY_STATE_REFERENCES: 'hairuibo:character:query-state-references',

  // AI Proposal (M05 contract/stub)
  AI_PROPOSAL_REQUEST: 'hairuibo:character:ai-proposal-request',
  AI_PROPOSAL_APPLY: 'hairuibo:character:ai-proposal-apply',
  AI_PROPOSAL_REJECT: 'hairuibo:character:ai-proposal-reject',
} as const;

/**
 * M14: character channels that change stored data. A project opened read-only refuses them with the
 * same Chinese message as the other write channels (before this list the read-only SQLite handle
 * was the only barrier and the message was a database error).
 */
export const CHARACTER_WRITE_CHANNELS: readonly string[] = [
  CHARACTER_CHANNELS.COLLECTION_CREATE,
  CHARACTER_CHANNELS.COLLECTION_UPDATE,
  CHARACTER_CHANNELS.COLLECTION_DELETE,
  CHARACTER_CHANNELS.CHARACTER_CREATE,
  CHARACTER_CHANNELS.CHARACTER_UPDATE,
  CHARACTER_CHANNELS.CHARACTER_RENAME,
  CHARACTER_CHANNELS.CHARACTER_MOVE,
  CHARACTER_CHANNELS.CHARACTER_ARCHIVE,
  CHARACTER_CHANNELS.CHARACTER_RESTORE,
  CHARACTER_CHANNELS.CHARACTER_COPY,
  CHARACTER_CHANNELS.CHARACTER_IP_TRANSFER,
  CHARACTER_CHANNELS.CHARACTER_IP_SYNC_APPEARANCE,
  CHARACTER_CHANNELS.CHARACTER_IP_COPY_LOOK_ACROSS_WORKS,
  CHARACTER_CHANNELS.LOOK_REUSE,
  CHARACTER_CHANNELS.CHARACTER_DELETE,
  CHARACTER_CHANNELS.STATE_CREATE,
  CHARACTER_CHANNELS.STATE_UPDATE,
  CHARACTER_CHANNELS.STATE_COPY,
  CHARACTER_CHANNELS.STATE_SET_DEFAULT,
  CHARACTER_CHANNELS.STATE_DELETE,
  CHARACTER_CHANNELS.TIMELINE_CREATE,
  CHARACTER_CHANNELS.TIMELINE_UPDATE,
  CHARACTER_CHANNELS.TIMELINE_DELETE,
  CHARACTER_CHANNELS.TIMELINE_ADD_PARTICIPANT,
  CHARACTER_CHANNELS.TIMELINE_REMOVE_PARTICIPANT,
  CHARACTER_CHANNELS.TIMELINE_REORDER,
  CHARACTER_CHANNELS.AI_PROPOSAL_APPLY,
  CHARACTER_CHANNELS.AI_PROPOSAL_REJECT,
];

// ---- Story Domain Channels (M06) ----

export const STORY_CHANNELS = {
  // Story CRUD
  STORY_LIST: 'hairuibo:story:story-list',
  STORY_GET: 'hairuibo:story:story-get',
  STORY_CREATE: 'hairuibo:story:story-create',
  STORY_UPDATE: 'hairuibo:story:story-update',
  STORY_DELETE: 'hairuibo:story:story-delete',
  STORY_DELETE_GUARD: 'hairuibo:story:story-delete-guard',

  // Act CRUD
  ACT_LIST: 'hairuibo:story:act-list',
  ACT_GET: 'hairuibo:story:act-get',
  ACT_CREATE: 'hairuibo:story:act-create',
  ACT_UPDATE: 'hairuibo:story:act-update',
  ACT_DELETE: 'hairuibo:story:act-delete',
  /** Read-only: what depends on an act / episode (scenes, script, cast, 作品集 production). */
  ACT_IMPACT: 'hairuibo:story:act-impact',

  // Sequence CRUD
  SEQUENCE_LIST: 'hairuibo:story:sequence-list',
  SEQUENCE_GET: 'hairuibo:story:sequence-get',
  SEQUENCE_CREATE: 'hairuibo:story:sequence-create',
  SEQUENCE_UPDATE: 'hairuibo:story:sequence-update',
  SEQUENCE_DELETE: 'hairuibo:story:sequence-delete',

  // Scene CRUD
  SCENE_LIST: 'hairuibo:story:scene-list',
  SCENE_GET: 'hairuibo:story:scene-get',
  SCENE_CREATE: 'hairuibo:story:scene-create',
  SCENE_UPDATE: 'hairuibo:story:scene-update',
  SCENE_DELETE: 'hairuibo:story:scene-delete',

  // Beat CRUD
  BEAT_LIST: 'hairuibo:story:beat-list',
  BEAT_GET: 'hairuibo:story:beat-get',
  BEAT_CREATE: 'hairuibo:story:beat-create',
  BEAT_UPDATE: 'hairuibo:story:beat-update',
  BEAT_DELETE: 'hairuibo:story:beat-delete',

  // Scene Character Reference
  SCENE_CHARACTER_LIST: 'hairuibo:story:scene-character-list',
  SCENE_CHARACTER_ADD: 'hairuibo:story:scene-character-add',
  SCENE_CHARACTER_UPDATE: 'hairuibo:story:scene-character-update',
  SCENE_CHARACTER_REMOVE: 'hairuibo:story:scene-character-remove',

  // Scene Asset Binding
  SCENE_ASSET_LIST: 'hairuibo:story:scene-asset-list',
  SCENE_ASSET_BIND: 'hairuibo:story:scene-asset-bind',
  SCENE_ASSET_UNBIND: 'hairuibo:story:scene-asset-unbind',
} as const;

// ---- Screenplay Domain Channels (M07) ----

export const SCREENPLAY_CHANNELS = {
  // Script Document CRUD
  SCRIPT_DOCUMENT_LIST: 'hairuibo:script:document-list',
  SCRIPT_DOCUMENT_GET: 'hairuibo:script:document-get',
  SCRIPT_DOCUMENT_CREATE: 'hairuibo:script:document-create',
  SCRIPT_DOCUMENT_UPDATE: 'hairuibo:script:document-update',
  SCRIPT_DOCUMENT_DELETE: 'hairuibo:script:document-delete',

  // Script Block CRUD
  SCRIPT_BLOCK_ADD: 'hairuibo:script:block-add',
  SCRIPT_BLOCK_UPDATE: 'hairuibo:script:block-update',
  SCRIPT_BLOCK_REMOVE: 'hairuibo:script:block-remove',
  SCRIPT_BLOCK_REORDER: 'hairuibo:script:block-reorder',

  // Script Reference CRUD
  SCRIPT_REFERENCE_ADD: 'hairuibo:script:reference-add',
  SCRIPT_REFERENCE_REMOVE: 'hairuibo:script:reference-remove',
  SCRIPT_REFERENCE_UPDATE: 'hairuibo:script:reference-update',

  // Script Version
  SCRIPT_VERSION_CHECKPOINT: 'hairuibo:script:version-checkpoint',
  SCRIPT_VERSION_RESTORE: 'hairuibo:script:version-restore',
  SCRIPT_VERSION_LIST: 'hairuibo:script:version-list',

  // Scene Binding
  SCRIPT_SCENE_BIND: 'hairuibo:script:scene-bind',
  SCRIPT_SCENE_UNBIND: 'hairuibo:script:scene-unbind',
  SCRIPT_SCENE_GET_BINDING: 'hairuibo:script:scene-get-binding',

  // Story-Script Sync
  SCRIPT_SYNC_EVALUATE: 'hairuibo:script:sync-evaluate',
  SCRIPT_SYNC_APPLY: 'hairuibo:script:sync-apply',

  // Scene Navigator
  SCRIPT_NAVIGATOR_GET_ITEMS: 'hairuibo:script:navigator-get-items',
  SCRIPT_NAVIGATOR_NAVIGATE: 'hairuibo:script:navigator-navigate',

  // Search/Replace
  SCRIPT_SEARCH: 'hairuibo:script:search',
  SCRIPT_REPLACE: 'hairuibo:script:replace',

  // Metrics
  SCRIPT_METRICS_GET: 'hairuibo:script:metrics-get',

  // Autosave
  SCRIPT_AUTOSAVE_CONFIGURE: 'hairuibo:script:autosave-configure',
  SCRIPT_AUTOSAVE_GET_STATE: 'hairuibo:script:autosave-get-state',
  SCRIPT_AUTOSAVE_FORCE_SAVE: 'hairuibo:script:autosave-force-save',

  // Import/Export
  SCRIPT_IMPORT: 'hairuibo:script:import',
  SCRIPT_EXPORT: 'hairuibo:script:export',

  // AI Writing
  AI_WRITING_REQUEST: 'hairuibo:aiwriting:request',
  AI_WRITING_GET_CAPABILITIES: 'hairuibo:aiwriting:get-capabilities',

  // AI Edit Proposal
  AI_EDIT_PROPOSAL_CREATE: 'hairuibo:aiwriting:edit-proposal-create',
  AI_EDIT_PROPOSAL_APPLY: 'hairuibo:aiwriting:edit-proposal-apply',
  AI_EDIT_PROPOSAL_VALIDATE: 'hairuibo:aiwriting:edit-proposal-validate',
  AI_EDIT_PROPOSAL_REJECT: 'hairuibo:aiwriting:edit-proposal-reject',
} as const;

// ---- Location Domain Channels (M08-A) ----

export const LOCATION_CHANNELS = {
  // Location CRUD
  LOCATION_LIST: 'hairuibo:location:list',
  LOCATION_GET: 'hairuibo:location:get',
  LOCATION_CREATE: 'hairuibo:location:create',
  LOCATION_UPDATE: 'hairuibo:location:update',
  LOCATION_DELETE_GUARD: 'hairuibo:location:delete-guard',
  LOCATION_DELETE: 'hairuibo:location:delete',
  LOCATION_SEARCH: 'hairuibo:location:search',

  // Scene Environment State
  ENVIRONMENT_STATE_LIST: 'hairuibo:location:environment-state-list',
  ENVIRONMENT_STATE_GET: 'hairuibo:location:environment-state-get',
  ENVIRONMENT_STATE_CREATE: 'hairuibo:location:environment-state-create',
  ENVIRONMENT_STATE_UPDATE: 'hairuibo:location:environment-state-update',
  ENVIRONMENT_STATE_SET_DEFAULT: 'hairuibo:location:environment-state-set-default',
  ENVIRONMENT_STATE_DELETE: 'hairuibo:location:environment-state-delete',

  // Spatial Anchor
  SPATIAL_ANCHOR_LIST: 'hairuibo:location:spatial-anchor-list',
  SPATIAL_ANCHOR_GET: 'hairuibo:location:spatial-anchor-get',
  SPATIAL_ANCHOR_CREATE: 'hairuibo:location:spatial-anchor-create',
  SPATIAL_ANCHOR_UPDATE: 'hairuibo:location:spatial-anchor-update',
  SPATIAL_ANCHOR_DELETE: 'hairuibo:location:spatial-anchor-delete',

  // Blocking Preset
  BLOCKING_PRESET_LIST: 'hairuibo:location:blocking-preset-list',
  BLOCKING_PRESET_GET: 'hairuibo:location:blocking-preset-get',
  BLOCKING_PRESET_CREATE: 'hairuibo:location:blocking-preset-create',
  BLOCKING_PRESET_UPDATE: 'hairuibo:location:blocking-preset-update',
  BLOCKING_PRESET_SET_DEFAULT: 'hairuibo:location:blocking-preset-set-default',
  BLOCKING_PRESET_DELETE: 'hairuibo:location:blocking-preset-delete',

  // Location Context
  LOCATION_GET_CONTEXT: 'hairuibo:location:get-context',
  LOCATION_GET_DETAIL: 'hairuibo:location:get-detail',

  // Scene Location Binding
  SCENE_LOCATION_BIND: 'hairuibo:location:scene-bind',
  SCENE_LOCATION_UNBIND: 'hairuibo:location:scene-unbind',
  SCENE_LOCATION_GET_BINDING: 'hairuibo:location:scene-get-binding',

  // Location Asset Binding
  LOCATION_ASSET_LIST: 'hairuibo:location:asset-list',
  LOCATION_ASSET_BIND: 'hairuibo:location:asset-bind',
  LOCATION_ASSET_UNBIND: 'hairuibo:location:asset-unbind',

  // Global↔Project Binding
  LOCATION_GLOBAL_BIND: 'hairuibo:location:global-bind',
  LOCATION_GLOBAL_UNBIND: 'hairuibo:location:global-unbind',
  LOCATION_GLOBAL_COPY_TO_PROJECT: 'hairuibo:location:global-copy-to-project',
  LOCATION_GLOBAL_COPY_TO_GLOBAL: 'hairuibo:location:global-copy-to-global',
  LOCATION_GLOBAL_LIST_LINKS: 'hairuibo:location:global-list-links',
} as const;

// ---- FACS Knowledge Domain Channels (IMPLEMENT-E, read-only) ----
// Domain is `facsknowledge` (no '-' allowed in a channel domain).

export const FACS_KNOWLEDGE_CHANNELS = {
  GET_STATUS: 'hairuibo:facsknowledge:get-status',
  SEARCH: 'hairuibo:facsknowledge:search',
  GET_FACIAL_KNOWLEDGE: 'hairuibo:facsknowledge:get-facial-knowledge',
  GET_ANATOMY: 'hairuibo:facsknowledge:get-anatomy',
  GET_BUILTIN_EXPRESSION: 'hairuibo:facsknowledge:get-builtin-expression',
  LIST_BUILTIN_EXPRESSIONS: 'hairuibo:facsknowledge:list-builtin-expressions',
  GET_PERFORMANCE_PROFILE: 'hairuibo:facsknowledge:get-performance-profile',
  RESOLVE_PERFORMANCE: 'hairuibo:facsknowledge:resolve-performance',
  GET_RUNTIME_CAPABILITY: 'hairuibo:facsknowledge:get-runtime-capability',
  GET_PROVENANCE_SUMMARY: 'hairuibo:facsknowledge:get-provenance-summary',
} as const;

// ---- Database Entry Domain Channels (M08-A Global) ----

export const DATABASE_ENTRY_CHANNELS = {
  // Database Entry CRUD
  DB_ENTRY_LIST: 'hairuibo:dbentry:list',
  DB_ENTRY_GET: 'hairuibo:dbentry:get',
  DB_ENTRY_GET_BY_NAME: 'hairuibo:dbentry:get-by-name',
  DB_ENTRY_CREATE: 'hairuibo:dbentry:create',
  DB_ENTRY_UPDATE: 'hairuibo:dbentry:update',
  DB_ENTRY_DELETE: 'hairuibo:dbentry:delete',
  DB_ENTRY_SEARCH: 'hairuibo:dbentry:search',
  DB_ENTRY_COMPARE: 'hairuibo:dbentry:compare',

  // Database Entry Tag
  DB_ENTRY_LIST_TAGS: 'hairuibo:dbentry:list-tags',
  DB_ENTRY_ADD_TAG: 'hairuibo:dbentry:add-tag',
  DB_ENTRY_REMOVE_TAG: 'hairuibo:dbentry:remove-tag',
  DB_ENTRY_REPLACE_TAGS: 'hairuibo:dbentry:replace-tags',

  // FACS Unit
  FACS_UNIT_LIST: 'hairuibo:dbentry:facs-unit-list',
  FACS_UNIT_GET: 'hairuibo:dbentry:facs-unit-get',
  FACS_UNIT_GET_BY_AU_NUMBER: 'hairuibo:dbentry:facs-unit-get-by-au-number',
  FACS_UNIT_CREATE: 'hairuibo:dbentry:facs-unit-create',
  FACS_UNIT_UPDATE: 'hairuibo:dbentry:facs-unit-update',
  FACS_UNIT_DELETE: 'hairuibo:dbentry:facs-unit-delete',

  // FACS Extension
  FACS_EXTENSION_LIST: 'hairuibo:dbentry:facs-extension-list',
  FACS_EXTENSION_GET: 'hairuibo:dbentry:facs-extension-get',
  FACS_EXTENSION_CREATE: 'hairuibo:dbentry:facs-extension-create',
  FACS_EXTENSION_UPDATE: 'hairuibo:dbentry:facs-extension-update',
  FACS_EXTENSION_DELETE: 'hairuibo:dbentry:facs-extension-delete',

  // Expression
  EXPRESSION_LIST: 'hairuibo:dbentry:expression-list',
  EXPRESSION_GET: 'hairuibo:dbentry:expression-get',
  EXPRESSION_CREATE: 'hairuibo:dbentry:expression-create',
  EXPRESSION_UPDATE: 'hairuibo:dbentry:expression-update',
  EXPRESSION_DELETE: 'hairuibo:dbentry:expression-delete',
  // FACS Authoring (AUTHORING-A): atomic load / save of a whole expression draft
  EXPRESSION_AUTHORING_LOAD: 'hairuibo:dbentry:expression-authoring-load',
  EXPRESSION_AUTHORING_SAVE: 'hairuibo:dbentry:expression-authoring-save',

  // FACS Extension Set
  FACS_EXTENSION_SET_LIST: 'hairuibo:dbentry:facs-extension-set-list',
  FACS_EXTENSION_SET_LIST_ACTIVE: 'hairuibo:dbentry:facs-extension-set-list-active',
  FACS_EXTENSION_SET_GET: 'hairuibo:dbentry:facs-extension-set-get',
  FACS_EXTENSION_SET_GET_DEFAULT: 'hairuibo:dbentry:facs-extension-set-get-default',
  FACS_EXTENSION_SET_CREATE: 'hairuibo:dbentry:facs-extension-set-create',
  FACS_EXTENSION_SET_RENAME: 'hairuibo:dbentry:facs-extension-set-rename',
  FACS_EXTENSION_SET_UPDATE: 'hairuibo:dbentry:facs-extension-set-update',
  FACS_EXTENSION_SET_ARCHIVE: 'hairuibo:dbentry:facs-extension-set-archive',
  FACS_EXTENSION_SET_SET_DEFAULT: 'hairuibo:dbentry:facs-extension-set-set-default',
  FACS_EXTENSION_SET_GET_REFERENCE_COUNT: 'hairuibo:dbentry:facs-extension-set-get-reference-count',
  FACS_EXTENSION_SET_DELETE_GUARD: 'hairuibo:dbentry:facs-extension-set-delete-guard',
  FACS_EXTENSION_SET_DELETE: 'hairuibo:dbentry:facs-extension-set-delete',

  // FACS Extension Item
  FACS_EXTENSION_ITEM_LIST: 'hairuibo:dbentry:facs-extension-item-list',
  FACS_EXTENSION_ITEM_GET_OVERRIDE_ITEMS: 'hairuibo:dbentry:facs-extension-item-get-override-items',
  FACS_EXTENSION_ITEM_GET_CUSTOM_ITEMS: 'hairuibo:dbentry:facs-extension-item-get-custom-items',
  FACS_EXTENSION_ITEM_GET_OVERRIDE_BY_AU: 'hairuibo:dbentry:facs-extension-item-get-override-by-au',
  FACS_EXTENSION_ITEM_CREATE: 'hairuibo:dbentry:facs-extension-item-create',
  FACS_EXTENSION_ITEM_UPDATE: 'hairuibo:dbentry:facs-extension-item-update',
  FACS_EXTENSION_ITEM_DELETE: 'hairuibo:dbentry:facs-extension-item-delete',

  // Expression AU
  EXPRESSION_AU_GET_COMPOSITION: 'hairuibo:dbentry:expression-au-get-composition',
  EXPRESSION_AU_SET_COMPOSITION: 'hairuibo:dbentry:expression-au-set-composition',
  EXPRESSION_AU_ADD: 'hairuibo:dbentry:expression-au-add',
  EXPRESSION_AU_UPDATE: 'hairuibo:dbentry:expression-au-update',
  EXPRESSION_AU_REMOVE: 'hairuibo:dbentry:expression-au-remove',

  // Expression Phase
  EXPRESSION_PHASE_GET: 'hairuibo:dbentry:expression-phase-get',
  EXPRESSION_PHASE_SET: 'hairuibo:dbentry:expression-phase-set',
  EXPRESSION_PHASE_ADD: 'hairuibo:dbentry:expression-phase-add',
  EXPRESSION_PHASE_UPDATE: 'hairuibo:dbentry:expression-phase-update',
  EXPRESSION_PHASE_REMOVE: 'hairuibo:dbentry:expression-phase-remove',

  // Expression Phase AU
  EXPRESSION_PHASE_AU_GET: 'hairuibo:dbentry:expression-phase-au-get',
  EXPRESSION_PHASE_AU_SET: 'hairuibo:dbentry:expression-phase-au-set',
  EXPRESSION_PHASE_AU_ADD: 'hairuibo:dbentry:expression-phase-au-add',
  EXPRESSION_PHASE_AU_UPDATE: 'hairuibo:dbentry:expression-phase-au-update',
  EXPRESSION_PHASE_AU_REMOVE: 'hairuibo:dbentry:expression-phase-au-remove',

  // Expression Asset Reference
  EXPRESSION_ASSET_REF_LIST: 'hairuibo:dbentry:expression-asset-ref-list',
  EXPRESSION_ASSET_REF_LIST_BY_ROLE: 'hairuibo:dbentry:expression-asset-ref-list-by-role',
  EXPRESSION_ASSET_REF_ADD: 'hairuibo:dbentry:expression-asset-ref-add',
  EXPRESSION_ASSET_REF_UPDATE: 'hairuibo:dbentry:expression-asset-ref-update',
  EXPRESSION_ASSET_REF_REMOVE: 'hairuibo:dbentry:expression-asset-ref-remove',

  // Character Expression Reference
  CHARACTER_EXPRESSION_LIST: 'hairuibo:dbentry:character-expression-list',
  CHARACTER_EXPRESSION_LIST_BY_ROLE: 'hairuibo:dbentry:character-expression-list-by-role',
  CHARACTER_EXPRESSION_GET_DEFAULT: 'hairuibo:dbentry:character-expression-get-default',
  CHARACTER_EXPRESSION_GET_REFERENCE: 'hairuibo:dbentry:character-expression-get-reference',
  CHARACTER_EXPRESSION_BIND: 'hairuibo:dbentry:character-expression-bind',
  CHARACTER_EXPRESSION_UNBIND: 'hairuibo:dbentry:character-expression-unbind',
  CHARACTER_EXPRESSION_SET_DEFAULT: 'hairuibo:dbentry:character-expression-set-default',
  CHARACTER_EXPRESSION_UPDATE_REFERENCE: 'hairuibo:dbentry:character-expression-update-reference',
  CHARACTER_EXPRESSION_VALIDATE: 'hairuibo:dbentry:character-expression-validate',
  CHARACTER_EXPRESSION_COUNT_BY_EXPRESSION:
    'hairuibo:dbentry:character-expression-count-by-expression',
  CHARACTER_EXPRESSION_COUNT_BY_CHARACTER:
    'hairuibo:dbentry:character-expression-count-by-character',
  CHARACTER_EXPRESSION_LIST_REFERENCING: 'hairuibo:dbentry:character-expression-list-referencing',
  CHARACTER_EXPRESSION_REFRESH_SYNC: 'hairuibo:dbentry:character-expression-refresh-sync',
  CHARACTER_EXPRESSION_GET_SNAPSHOT: 'hairuibo:dbentry:character-expression-get-snapshot',
  CHARACTER_EXPRESSION_GET_CHARACTER_SNAPSHOTS:
    'hairuibo:dbentry:character-expression-get-character-snapshots',

  // ExpressionAction
  EXPRESSION_ACTION_LIST: 'hairuibo:dbentry:expression-action-list',
  EXPRESSION_ACTION_GET: 'hairuibo:dbentry:expression-action-get',
  EXPRESSION_ACTION_GET_BY_ENTRY: 'hairuibo:dbentry:expression-action-get-by-entry',
  EXPRESSION_ACTION_CREATE: 'hairuibo:dbentry:expression-action-create',
  EXPRESSION_ACTION_CREATE_WITH_ENTRY: 'hairuibo:dbentry:expression-action-create-with-entry',
  EXPRESSION_ACTION_UPDATE: 'hairuibo:dbentry:expression-action-update',
  EXPRESSION_ACTION_DELETE: 'hairuibo:dbentry:expression-action-delete',
  EXPRESSION_ACTION_FIND_BY_EXPRESSION: 'hairuibo:dbentry:expression-action-find-by-expression',
  EXPRESSION_ACTION_FIND_BY_ACTION: 'hairuibo:dbentry:expression-action-find-by-action',
  EXPRESSION_ACTION_FIND_BY_RELATION_TYPE:
    'hairuibo:dbentry:expression-action-find-by-relation-type',
  EXPRESSION_ACTION_COUNT: 'hairuibo:dbentry:expression-action-count',
  EXPRESSION_ACTION_GET_CONTEXT: 'hairuibo:dbentry:expression-action-get-context',
  EXPRESSION_ACTION_RESOLVE_BY_EXPRESSION:
    'hairuibo:dbentry:expression-action-resolve-by-expression',
  EXPRESSION_ACTION_RESOLVE_BY_ACTION: 'hairuibo:dbentry:expression-action-resolve-by-action',
  EXPRESSION_ACTION_IS_EXPRESSION_REFERENCED:
    'hairuibo:dbentry:expression-action-is-expression-referenced',
  EXPRESSION_ACTION_IS_ACTION_REFERENCED: 'hairuibo:dbentry:expression-action-is-action-referenced',

  // Action
  ACTION_LIST: 'hairuibo:dbentry:action-list',
  ACTION_GET: 'hairuibo:dbentry:action-get',
  ACTION_CREATE: 'hairuibo:dbentry:action-create',
  ACTION_UPDATE: 'hairuibo:dbentry:action-update',
  ACTION_DELETE: 'hairuibo:dbentry:action-delete',
  ACTION_ARCHIVE: 'hairuibo:dbentry:action-archive',
  ACTION_FIND_BY_MODE: 'hairuibo:dbentry:action-find-by-mode',
  ACTION_FIND_BY_BODY_PART: 'hairuibo:dbentry:action-find-by-body-part',
  ACTION_GET_BODY_PARTS: 'hairuibo:dbentry:action-get-body-parts',
  ACTION_ASSET_REF_ADD: 'hairuibo:dbentry:action-asset-ref-add',
  ACTION_ASSET_REF_REMOVE: 'hairuibo:dbentry:action-asset-ref-remove',
  ACTION_ASSET_REF_LIST: 'hairuibo:dbentry:action-asset-ref-list',

  // Action Sequence
  ACTION_SEQUENCE_LIST: 'hairuibo:dbentry:action-sequence-list',
  ACTION_SEQUENCE_GET: 'hairuibo:dbentry:action-sequence-get',
  ACTION_SEQUENCE_GET_BY_ACTION_ID: 'hairuibo:dbentry:action-sequence-get-by-action-id',
  ACTION_SEQUENCE_HAS_DATA: 'hairuibo:dbentry:action-sequence-has-data',
  ACTION_SEQUENCE_CREATE: 'hairuibo:dbentry:action-sequence-create',
  ACTION_SEQUENCE_UPDATE: 'hairuibo:dbentry:action-sequence-update',
  ACTION_SEQUENCE_DELETE: 'hairuibo:dbentry:action-sequence-delete',

  // Action Participant
  ACTION_PARTICIPANT_ADD: 'hairuibo:dbentry:action-participant-add',
  ACTION_PARTICIPANT_UPDATE: 'hairuibo:dbentry:action-participant-update',
  ACTION_PARTICIPANT_UPDATE_TRACK: 'hairuibo:dbentry:action-participant-update-track',
  ACTION_PARTICIPANT_REMOVE: 'hairuibo:dbentry:action-participant-remove',
  ACTION_PARTICIPANT_LIST: 'hairuibo:dbentry:action-participant-list',
  ACTION_PARTICIPANT_LIST_TRACKS: 'hairuibo:dbentry:action-participant-list-tracks',

  // Action Phase
  ACTION_PHASE_CREATE: 'hairuibo:dbentry:action-phase-create',
  ACTION_PHASE_UPDATE: 'hairuibo:dbentry:action-phase-update',
  ACTION_PHASE_REMOVE: 'hairuibo:dbentry:action-phase-remove',
  ACTION_PHASE_LIST: 'hairuibo:dbentry:action-phase-list',
  ACTION_PHASE_LIST_BY_TIME: 'hairuibo:dbentry:action-phase-list-by-time',

  // Action Track Phase
  ACTION_TRACK_PHASE_SET: 'hairuibo:dbentry:action-track-phase-set',
  ACTION_TRACK_PHASE_GET: 'hairuibo:dbentry:action-track-phase-get',
  ACTION_TRACK_PHASE_LIST: 'hairuibo:dbentry:action-track-phase-list',

  // Action Phase Video Range
  ACTION_PHASE_VIDEO_RANGE_ADD: 'hairuibo:dbentry:action-phase-video-range-add',
  ACTION_PHASE_VIDEO_RANGE_UPDATE: 'hairuibo:dbentry:action-phase-video-range-update',
  ACTION_PHASE_VIDEO_RANGE_REMOVE: 'hairuibo:dbentry:action-phase-video-range-remove',
  ACTION_PHASE_VIDEO_RANGE_LIST: 'hairuibo:dbentry:action-phase-video-range-list',

  // Action Interaction
  ACTION_INTERACTION_CREATE: 'hairuibo:dbentry:action-interaction-create',
  ACTION_INTERACTION_GET: 'hairuibo:dbentry:action-interaction-get',
  ACTION_INTERACTION_LIST: 'hairuibo:dbentry:action-interaction-list',
  ACTION_INTERACTION_UPDATE: 'hairuibo:dbentry:action-interaction-update',
  ACTION_INTERACTION_DELETE: 'hairuibo:dbentry:action-interaction-delete',
  ACTION_INTERACTION_COUNT: 'hairuibo:dbentry:action-interaction-count',

  // Dialogue Case
  DIALOGUE_CASE_LIST: 'hairuibo:dbentry:dialogue-case-list',
  DIALOGUE_CASE_GET: 'hairuibo:dbentry:dialogue-case-get',
  DIALOGUE_CASE_GET_BY_ENTRY_ID: 'hairuibo:dbentry:dialogue-case-get-by-entry-id',
  DIALOGUE_CASE_CREATE: 'hairuibo:dbentry:dialogue-case-create',
  DIALOGUE_CASE_UPDATE: 'hairuibo:dbentry:dialogue-case-update',
  DIALOGUE_CASE_DELETE: 'hairuibo:dbentry:dialogue-case-delete',

  // Dialogue Participant Slot
  DIALOGUE_PARTICIPANT_SLOT_ADD: 'hairuibo:dbentry:dialogue-participant-slot-add',
  DIALOGUE_PARTICIPANT_SLOT_GET: 'hairuibo:dbentry:dialogue-participant-slot-get',
  DIALOGUE_PARTICIPANT_SLOT_LIST: 'hairuibo:dbentry:dialogue-participant-slot-list',
  DIALOGUE_PARTICIPANT_SLOT_UPDATE: 'hairuibo:dbentry:dialogue-participant-slot-update',
  DIALOGUE_PARTICIPANT_SLOT_REMOVE: 'hairuibo:dbentry:dialogue-participant-slot-remove',

  // Dialogue Turn
  DIALOGUE_TURN_LIST: 'hairuibo:dbentry:dialogue-turn-list',
  DIALOGUE_TURN_GET: 'hairuibo:dbentry:dialogue-turn-get',
  DIALOGUE_TURN_CREATE: 'hairuibo:dbentry:dialogue-turn-create',
  DIALOGUE_TURN_UPDATE: 'hairuibo:dbentry:dialogue-turn-update',
  DIALOGUE_TURN_DELETE: 'hairuibo:dbentry:dialogue-turn-delete',
  DIALOGUE_TURN_COUNT: 'hairuibo:dbentry:dialogue-turn-count',
  DIALOGUE_TURN_REORDER: 'hairuibo:dbentry:dialogue-turn-reorder',

  // Dialogue Timeline
  DIALOGUE_GET_TIMELINE: 'hairuibo:dbentry:dialogue-get-timeline',

  // Global Scene Template
  GLOBAL_SCENE_TEMPLATE_LIST: 'hairuibo:dbentry:scene-template-list',
  GLOBAL_SCENE_TEMPLATE_GET: 'hairuibo:dbentry:scene-template-get',
  GLOBAL_SCENE_TEMPLATE_CREATE: 'hairuibo:dbentry:scene-template-create',
  GLOBAL_SCENE_TEMPLATE_UPDATE: 'hairuibo:dbentry:scene-template-update',
  GLOBAL_SCENE_TEMPLATE_DELETE: 'hairuibo:dbentry:scene-template-delete',
  GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT: 'hairuibo:dbentry:scene-template-copy-to-project',

  // Global↔Project Binding
  DB_ENTRY_BIND_TO_PROJECT: 'hairuibo:dbentry:bind-to-project',
  DB_ENTRY_UNBIND_FROM_PROJECT: 'hairuibo:dbentry:unbind-from-project',
  DB_ENTRY_LIST_BINDINGS: 'hairuibo:dbentry:list-bindings',
  DB_ENTRY_CHECK_UPDATES: 'hairuibo:dbentry:check-updates',

  // Version/Source/Compare (M08-A07)
  DB_ENTRY_GET_VERSION_INFO: 'hairuibo:dbentry:get-version-info',
  DB_ENTRY_GET_VERSIONS: 'hairuibo:dbentry:get-versions',
  DB_ENTRY_GET_LATEST_VERSION: 'hairuibo:dbentry:get-latest-version',
  DB_ENTRY_CREATE_VERSION_SNAPSHOT: 'hairuibo:dbentry:create-version-snapshot',
  DB_ENTRY_GET_UPDATE_STATE: 'hairuibo:dbentry:get-update-state',
  DB_ENTRY_FORK: 'hairuibo:dbentry:fork',
  DB_ENTRY_DELETE_GUARD: 'hairuibo:dbentry:delete-guard',

  // Global↔Project Binding (M08-A08)
  DB_ENTRY_COPY_TO_PROJECT: 'hairuibo:dbentry:copy-to-project',
  DB_ENTRY_GET_BINDING_STATE: 'hairuibo:dbentry:get-binding-state',
  DB_ENTRY_REFRESH_BINDING_STATE: 'hairuibo:dbentry:refresh-binding-state',
  DB_ENTRY_COMPARE_BINDING: 'hairuibo:dbentry:compare-binding',
  DB_ENTRY_FORK_BINDING: 'hairuibo:dbentry:fork-binding',
  DB_ENTRY_UPDATE_FROM_SOURCE: 'hairuibo:dbentry:update-from-source',
  DB_ENTRY_SAVE_AS_GLOBAL: 'hairuibo:dbentry:save-as-global',

  // WorkScope Binding (M08-A31)
  WORKSCOPE_BIND: 'hairuibo:dbentry:workscope-bind',
  WORKSCOPE_UNBIND: 'hairuibo:dbentry:workscope-unbind',
  WORKSCOPE_COPY: 'hairuibo:dbentry:workscope-copy',
  WORKSCOPE_GET_BINDING: 'hairuibo:dbentry:workscope-get-binding',
  WORKSCOPE_REFRESH_BINDING: 'hairuibo:dbentry:workscope-refresh-binding',
  WORKSCOPE_COMPARE_BINDING: 'hairuibo:dbentry:workscope-compare-binding',
  WORKSCOPE_FORK_BINDING: 'hairuibo:dbentry:workscope-fork-binding',
  WORKSCOPE_UPDATE_FROM_SOURCE: 'hairuibo:dbentry:workscope-update-from-source',
  WORKSCOPE_LIST_BINDINGS: 'hairuibo:dbentry:workscope-list-bindings',
  WORKSCOPE_GET_BINDING_WITH_SOURCE: 'hairuibo:dbentry:workscope-get-binding-with-source',
  WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS: 'hairuibo:dbentry:workscope-get-entry-with-asset-refs',
  WORKSCOPE_COUNT_ACTIVE_BINDINGS: 'hairuibo:dbentry:workscope-count-active-bindings',

  // Explicit Sync (M08-A32 PART-1)
  SYNC_RESOLVE_STATUS: 'hairuibo:dbentry:sync-resolve-status',
  SYNC_COMPARE: 'hairuibo:dbentry:sync-compare',
  SYNC_EXECUTE_DECISION: 'hairuibo:dbentry:sync-execute-decision',
  SYNC_HANDLE_SOURCE_MISSING: 'hairuibo:dbentry:sync-handle-source-missing',
  SYNC_BATCH_RESOLVE_STATUS: 'hairuibo:dbentry:sync-batch-resolve-status',

  // Database Import (M08-A32 PART-2)
  IMPORT_FROM_ARCHIVE: 'hairuibo:dbentry:import-from-archive',
  IMPORT_FROM_STAGING: 'hairuibo:dbentry:import-from-staging',
  IMPORT_SELECTIVE_UPDATE: 'hairuibo:dbentry:import-selective-update',
  IMPORT_CHECK_SCHEMA_COMPATIBILITY: 'hairuibo:dbentry:import-check-schema-compatibility',
  IMPORT_GENERATE_CONFLICT_PLAN: 'hairuibo:dbentry:import-generate-conflict-plan',
  IMPORT_VERIFY_INTEGRITY: 'hairuibo:dbentry:import-verify-integrity',

  // Delete Guard (M08-A33)
  DELETE_GUARD_CHECK_ENTRY: 'hairuibo:dbentry:delete-guard-check-entry',
  DELETE_GUARD_CHECK_EXPRESSION: 'hairuibo:dbentry:delete-guard-check-expression',
  DELETE_GUARD_CHECK_ACTION: 'hairuibo:dbentry:delete-guard-check-action',
  DELETE_GUARD_CHECK_FACS_EXTENSION_SET: 'hairuibo:dbentry:delete-guard-check-facs-extension-set',
  DELETE_GUARD_CHECK_DIALOGUE_CASE: 'hairuibo:dbentry:delete-guard-check-dialogue-case',
  DELETE_GUARD_CHECK_SCENE_TEMPLATE: 'hairuibo:dbentry:delete-guard-check-scene-template',
  DELETE_GUARD_GET_REFERENCE_GRAPH: 'hairuibo:dbentry:delete-guard-get-reference-graph',
} as const;

// ---- World Map Domain Channels (M08-B16) ----

export const WORLD_MAP_CHANNELS = {
  // Maps
  WORLD_MAP_LIST: 'hairuibo:worldmap:list',
  WORLD_MAP_GET: 'hairuibo:worldmap:get',
  WORLD_MAP_CREATE: 'hairuibo:worldmap:create',
  WORLD_MAP_LIMITS: 'hairuibo:worldmap:limits',

  // Places / search
  WORLD_MAP_PLACE_LIST: 'hairuibo:worldmap:place-list',
  WORLD_MAP_PLACE_SEARCH: 'hairuibo:worldmap:place-search',

  // Routes + ETA, terrain view
  WORLD_MAP_ROUTE_LIST: 'hairuibo:worldmap:route-list',
  WORLD_MAP_ROUTE_GET: 'hairuibo:worldmap:route-get',
  WORLD_MAP_TERRAIN_REGIONS: 'hairuibo:worldmap:terrain-regions',

  // Transport speed profile (Project preference)
  WORLD_MAP_TRANSPORT_TABLE: 'hairuibo:worldmap:transport-table',
  WORLD_MAP_TRANSPORT_SET: 'hairuibo:worldmap:transport-set',
  WORLD_MAP_TRANSPORT_RESET: 'hairuibo:worldmap:transport-reset',

  // Edit session (autosave / undo / redo)
  WORLD_MAP_EDIT_STATE: 'hairuibo:worldmap:edit-state',
  WORLD_MAP_EDIT_APPLY: 'hairuibo:worldmap:edit-apply',
  WORLD_MAP_EDIT_UNDO: 'hairuibo:worldmap:edit-undo',
  WORLD_MAP_EDIT_REDO: 'hairuibo:worldmap:edit-redo',
  WORLD_MAP_EDIT_RESET: 'hairuibo:worldmap:edit-reset',

  // Import / export (JSON text only — never a file path)
  WORLD_MAP_EXPORT: 'hairuibo:worldmap:export',
  WORLD_MAP_IMPORT_STAGE: 'hairuibo:worldmap:import-stage',
  WORLD_MAP_IMPORT_CONFIRM_OVERWRITE: 'hairuibo:worldmap:import-confirm-overwrite',
  WORLD_MAP_IMPORT_COMMIT: 'hairuibo:worldmap:import-commit',
  WORLD_MAP_IMPORT_CANCEL: 'hairuibo:worldmap:import-cancel',
  // CR-08 L3: save the package of an overwritten map (replacedBackup) as a file through Main's save dialog
  WORLD_MAP_BACKUP_SAVE: 'hairuibo:worldmap:backup-save',

  // Explicit Global location copy (one-time, no sync)
  WORLD_MAP_PLACE_COPY_TO_GLOBAL: 'hairuibo:worldmap:place-copy-to-global',
  WORLD_MAP_PLACE_COPY_FROM_GLOBAL: 'hairuibo:worldmap:place-copy-from-global',

  // Pre-M14 integration reservation (future renderer / M14 UI binding; metadata only)
  WORLD_MAP_RENDERER_LOAD: 'hairuibo:worldmap:renderer-load',
  WORLD_MAP_TERRAIN_GET: 'hairuibo:worldmap:terrain-get',
  WORLD_MAP_TERRAIN_VALIDATE: 'hairuibo:worldmap:terrain-validate',
  WORLD_MAP_TERRAIN_PLACEMENT_SET: 'hairuibo:worldmap:terrain-placement-set',
  WORLD_MAP_FEATURE_RESOLVE: 'hairuibo:worldmap:feature-resolve',
  WORLD_MAP_LOCATION_TRANSFORM: 'hairuibo:worldmap:location-transform',
  WORLD_MAP_WORK_LINK_SET: 'hairuibo:worldmap:work-link-set',
  WORLD_MAP_WORK_LINK_CLEAR: 'hairuibo:worldmap:work-link-clear',
  WORLD_MAP_LIST_BY_WORK: 'hairuibo:worldmap:list-by-work',

  // Pre-M14 terrain binding bridge (project Asset → AssetVersion → binding → TerrainVersion)
  WORLD_MAP_SOURCE_INSPECT: 'hairuibo:worldmap:source-inspect',
  WORLD_MAP_SOURCE_BIND: 'hairuibo:worldmap:source-bind',
  WORLD_MAP_SOURCE_UNBIND: 'hairuibo:worldmap:source-unbind',
  WORLD_MAP_SOURCE_LIST: 'hairuibo:worldmap:source-list',
  WORLD_MAP_TERRAIN_NORMALIZE: 'hairuibo:worldmap:terrain-normalize',

  // Pre-M14 R-6: heightmap elevation mapping (pixel value -> meters)
  WORLD_MAP_ELEVATION_MAPPING_GET: 'hairuibo:worldmap:elevation-mapping-get',
  WORLD_MAP_ELEVATION_MAPPING_SET: 'hairuibo:worldmap:elevation-mapping-set',
  WORLD_MAP_ELEVATION_MAPPING_CLEAR: 'hairuibo:worldmap:elevation-mapping-clear',

  // Pre-M14 R-13: 2D background / reference images (project Asset ids only)
  WORLD_MAP_BACKGROUND_GET: 'hairuibo:worldmap:background-get',
  WORLD_MAP_BACKGROUND_SET: 'hairuibo:worldmap:background-set',
  WORLD_MAP_BACKGROUND_CLEAR: 'hairuibo:worldmap:background-clear',
  WORLD_MAP_REFERENCE_LIST: 'hairuibo:worldmap:reference-list',
  WORLD_MAP_REFERENCE_ADD: 'hairuibo:worldmap:reference-add',
  WORLD_MAP_REFERENCE_REMOVE: 'hairuibo:worldmap:reference-remove',

  // CR-07: creative spatial objects (explicit-save scene; the live draft stays in the Renderer)
  WORLD_MAP_SPATIAL_LOAD: 'hairuibo:worldmap:spatial-load',
  WORLD_MAP_SPATIAL_SAVE: 'hairuibo:worldmap:spatial-save',
} as const;

/**
 * Pre-M14: the World Map integration channels. They are wired to real services but no
 * Renderer screen binds them yet (M14 does); they also enforce the IPC sender check.
 */
export const WORLD_MAP_INTEGRATION_CHANNELS = {
  WORLD_MAP_RENDERER_LOAD: WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD,
  WORLD_MAP_TERRAIN_GET: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_GET,
  WORLD_MAP_TERRAIN_VALIDATE: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_VALIDATE,
  WORLD_MAP_TERRAIN_PLACEMENT_SET: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET,
  WORLD_MAP_SPATIAL_LOAD: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_LOAD,
  WORLD_MAP_SPATIAL_SAVE: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE,
  WORLD_MAP_FEATURE_RESOLVE: WORLD_MAP_CHANNELS.WORLD_MAP_FEATURE_RESOLVE,
  WORLD_MAP_LOCATION_TRANSFORM: WORLD_MAP_CHANNELS.WORLD_MAP_LOCATION_TRANSFORM,
  WORLD_MAP_WORK_LINK_SET: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_SET,
  WORLD_MAP_WORK_LINK_CLEAR: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR,
  WORLD_MAP_LIST_BY_WORK: WORLD_MAP_CHANNELS.WORLD_MAP_LIST_BY_WORK,
  WORLD_MAP_SOURCE_INSPECT: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_INSPECT,
  WORLD_MAP_SOURCE_BIND: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_BIND,
  WORLD_MAP_SOURCE_UNBIND: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_UNBIND,
  WORLD_MAP_SOURCE_LIST: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_LIST,
  WORLD_MAP_TERRAIN_NORMALIZE: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE,
  WORLD_MAP_ELEVATION_MAPPING_GET: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_GET,
  WORLD_MAP_ELEVATION_MAPPING_SET: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET,
  WORLD_MAP_ELEVATION_MAPPING_CLEAR: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
  WORLD_MAP_BACKGROUND_GET: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_GET,
  WORLD_MAP_BACKGROUND_SET: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_SET,
  WORLD_MAP_BACKGROUND_CLEAR: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR,
  WORLD_MAP_REFERENCE_LIST: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_LIST,
  WORLD_MAP_REFERENCE_ADD: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_ADD,
  WORLD_MAP_REFERENCE_REMOVE: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_REMOVE,
} as const;

/** Pre-M14 integration channels that WRITE (refused for a read-only project). */
export const WORLD_MAP_INTEGRATION_WRITE_CHANNELS: readonly string[] = [
  WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET,
  WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_SET,
  WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR,
  WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_BIND,
  WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_UNBIND,
  WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE,
  WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET,
  WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
  WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_SET,
  WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR,
  WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_ADD,
  WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_REMOVE,
  WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE,
];

/**
 * CR-04 B14: channels of the portable package flow that WRITE project data. They are refused while the
 * project is open read-only (staging an import and exporting only read, so they are not listed).
 */
export const WORLD_MAP_PACKAGE_WRITE_CHANNELS: readonly string[] = [
  WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT,
];

// ---- All Channel Groups ----

/**
 * Complete IPC channel registry.
 * Every allowed channel must be registered here.
 * This serves as the IPC whitelist.
 *
 * NOTE: Channel groups are spread explicitly to avoid key collisions
 * between domains (e.g., PROJECT_CHANNELS.IMPORT vs ASSET_CHANNELS.IMPORT).
 * Each channel value is unique even if the shorthand key overlaps.
 */
export const IPC_CHANNELS = {
  ...PROMPT_CHANNELS,
  REFERENCE_LIBRARY_STATUS: REFERENCE_LIBRARY_CHANNELS.STATUS,
  REFERENCE_LIBRARY_VERIFY: REFERENCE_LIBRARY_CHANNELS.VERIFY,
  REFERENCE_LIBRARY_CHECK_UPDATE: REFERENCE_LIBRARY_CHANNELS.CHECK_UPDATE,
  REFERENCE_LIBRARY_DOWNLOAD: REFERENCE_LIBRARY_CHANNELS.DOWNLOAD,
  REFERENCE_LIBRARY_CATALOG: REFERENCE_LIBRARY_CHANNELS.CATALOG,
  REFERENCE_LIBRARY_FACETS: REFERENCE_LIBRARY_CHANNELS.FACETS,
  REFERENCE_LIBRARY_LIST: REFERENCE_LIBRARY_CHANNELS.LIST,
  REFERENCE_LIBRARY_TREE: REFERENCE_LIBRARY_CHANNELS.TREE,
  REFERENCE_LIBRARY_ENTRIES: REFERENCE_LIBRARY_CHANNELS.ENTRIES,
  REFERENCE_LIBRARY_GET: REFERENCE_LIBRARY_CHANNELS.GET,
  REFERENCE_LIBRARY_SEARCH: REFERENCE_LIBRARY_CHANNELS.SEARCH,
  REFERENCE_LIBRARY_BRIEF_HITS: REFERENCE_LIBRARY_CHANNELS.BRIEF_HITS,
  REFERENCE_LIBRARY_CHOOSE_DIRECTORY: REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY,
  REFERENCE_LIBRARY_RESET_DIRECTORY: REFERENCE_LIBRARY_CHANNELS.RESET_DIRECTORY,
  PORTFOLIO_LOAD: PORTFOLIO_CHANNELS.LOAD,
  PORTFOLIO_SOURCE_VERSION: PORTFOLIO_CHANNELS.SOURCE_VERSION,
  PORTFOLIO_PREPARATION: PORTFOLIO_CHANNELS.PREPARATION,
  PORTFOLIO_MUTATE: PORTFOLIO_CHANNELS.MUTATE,
  PORTFOLIO_SEGMENT_VIEW: PORTFOLIO_CHANNELS.SEGMENT_VIEW,
  PORTFOLIO_WORKSPACE_LOAD: PORTFOLIO_CHANNELS.WORKSPACE_LOAD,
  PORTFOLIO_WORKSPACE_SAVE: PORTFOLIO_CHANNELS.WORKSPACE_SAVE,
  PORTFOLIO_DRAFT_LOAD: PORTFOLIO_CHANNELS.DRAFT_LOAD,
  PORTFOLIO_DRAFT_SAVE: PORTFOLIO_CHANNELS.DRAFT_SAVE,
  PORTFOLIO_MEDIA: PORTFOLIO_CHANNELS.MEDIA,
  WORKFLOW_CONTEXT: WORKFLOW_CHANNELS.CONTEXT,
  WORKFLOW_SOURCE: WORKFLOW_CHANNELS.SOURCE,
  WORKFLOW_IMPORT: WORKFLOW_CHANNELS.IMPORT,
  WORKFLOW_SAVE_TEMPLATE: WORKFLOW_CHANNELS.SAVE_TEMPLATE,
  WORKFLOW_INSPECT_TEMPLATE: WORKFLOW_CHANNELS.INSPECT_TEMPLATE,
  WORKFLOW_CHECK: WORKFLOW_CHANNELS.CHECK,
  WORKFLOW_EXPORT: WORKFLOW_CHANNELS.EXPORT,
  WORKFLOW_RECORDS: WORKFLOW_CHANNELS.RECORDS,
  WORKFLOW_OPEN_RECORD: WORKFLOW_CHANNELS.OPEN_RECORD,
  WORKFLOW_CANCEL: WORKFLOW_CHANNELS.CANCEL,
  COMFYUI_STATE: COMFYUI_CHANNELS.STATE,
  COMFYUI_CONNECT: COMFYUI_CHANNELS.CONNECT,
  COMFYUI_RECONNECT: COMFYUI_CHANNELS.RECONNECT,
  COMFYUI_LAYOUT: COMFYUI_CHANNELS.LAYOUT,
  COMFYUI_GENERATE_VIDEO: COMFYUI_CHANNELS.GENERATE_VIDEO,
  COMFYUI_VIDEO_STATUS: COMFYUI_CHANNELS.VIDEO_STATUS,
  COMFYUI_CANCEL_VIDEO: COMFYUI_CHANNELS.CANCEL_VIDEO,
  COMFYUI_IMPORT_JSON: COMFYUI_CHANNELS.IMPORT_JSON,
  COMFYUI_IMPORT_PACKAGE: COMFYUI_CHANNELS.IMPORT_PACKAGE,
  COMFYUI_CANCEL_IMPORT: COMFYUI_CHANNELS.CANCEL_IMPORT,
  COMFYUI_COLAB: COMFYUI_CHANNELS.COLAB,
  EXECUTION_SOURCES: EXECUTION_CHANNELS.SOURCES,
  EXECUTION_LIST: EXECUTION_CHANNELS.LIST,
  EXECUTION_DETAIL: EXECUTION_CHANNELS.DETAIL,
  EXECUTION_CREATE: EXECUTION_CHANNELS.CREATE,
  EXECUTION_CANCEL: EXECUTION_CHANNELS.CANCEL,
  EXECUTION_RETRY: EXECUTION_CHANNELS.RETRY,
  EXECUTION_OPEN_RESULT: EXECUTION_CHANNELS.OPEN_RESULT,
  // App
  GET_VERSION: APP_CHANNELS.GET_VERSION,

  // Project lifecycle
  PROJECT_CREATE: PROJECT_CHANNELS.CREATE,
  PROJECT_OPEN: PROJECT_CHANNELS.OPEN,
  PROJECT_CLOSE: PROJECT_CHANNELS.CLOSE,
  PROJECT_SWITCH: PROJECT_CHANNELS.SWITCH,
  PROJECT_RENAME: PROJECT_CHANNELS.RENAME,
  PROJECT_ARCHIVE: PROJECT_CHANNELS.ARCHIVE,
  PROJECT_UNARCHIVE: PROJECT_CHANNELS.UNARCHIVE,
  PROJECT_DELETE: PROJECT_CHANNELS.DELETE,

  // Project session
  PROJECT_GET_CURRENT_CONTEXT: PROJECT_CHANNELS.GET_CURRENT_CONTEXT,
  PROJECT_GET_CURRENT_PROJECT_ID: PROJECT_CHANNELS.GET_CURRENT_PROJECT_ID,

  // Project registry
  PROJECT_LIST_RECENT: PROJECT_CHANNELS.LIST_RECENT,
  PROJECT_RESOLVE_ROOT: PROJECT_CHANNELS.RESOLVE_ROOT,
  PROJECT_REMOVE_REGISTRATION: PROJECT_CHANNELS.REMOVE_REGISTRATION,
  PROJECT_BATCH_HEALTH_CHECK: PROJECT_CHANNELS.BATCH_HEALTH_CHECK,

  // Project health
  PROJECT_HEALTH_CHECK: PROJECT_CHANNELS.HEALTH_CHECK,

  // Project operations
  PROJECT_DUPLICATE: PROJECT_CHANNELS.DUPLICATE,
  PROJECT_REBIND: PROJECT_CHANNELS.REBIND,
  PROJECT_RELOCATE: PROJECT_CHANNELS.RELOCATE,

  // Project backup & restore
  PROJECT_BACKUP: PROJECT_CHANNELS.BACKUP,
  PROJECT_RESTORE: PROJECT_CHANNELS.RESTORE,

  // Project export & import
  PROJECT_EXPORT: PROJECT_CHANNELS.EXPORT,
  PROJECT_IMPORT: PROJECT_CHANNELS.IMPORT,

  // Secure project entry (Pre-M14 G-02)
  PROJECT_CREATE_WITH_DIALOG: PROJECT_CHANNELS.CREATE_WITH_DIALOG,
  PROJECT_LIST: PROJECT_CHANNELS.LIST,
  PROJECT_OPEN_BY_ID: PROJECT_CHANNELS.OPEN_BY_ID,
  PROJECT_LIST_WORKS: PROJECT_CHANNELS.LIST_WORKS,
  PROJECT_PICK_PATH: PROJECT_CHANNELS.PICK_PATH,

  // Asset CRUD
  ASSET_GET: ASSET_CHANNELS.GET,
  ASSET_READ_MODEL: ASSET_CHANNELS.READ_MODEL,
  ASSET_LIST: ASSET_CHANNELS.LIST,
  ASSET_UPDATE: ASSET_CHANNELS.UPDATE,

  // Asset import & replace
  ASSET_IMPORT: ASSET_CHANNELS.IMPORT,
  ASSET_REPLACE: ASSET_CHANNELS.REPLACE,

  // Asset version
  ASSET_RESTORE_VERSION: ASSET_CHANNELS.RESTORE_VERSION,

  // Asset health & repair
  ASSET_GET_HEALTH: ASSET_CHANNELS.GET_HEALTH,
  ASSET_RELINK: ASSET_CHANNELS.RELINK,

  // Asset delete & recycle
  ASSET_RECYCLE: ASSET_CHANNELS.RECYCLE,
  ASSET_RESTORE_FROM_RECYCLE: ASSET_CHANNELS.RESTORE_FROM_RECYCLE,
  ASSET_FORCE_DELETE: ASSET_CHANNELS.FORCE_DELETE,
  ASSET_PURGE: ASSET_CHANNELS.PURGE,

  // Asset fork
  ASSET_FORK: ASSET_CHANNELS.FORK,

  // Asset reference
  ASSET_LIST_REFERENCES: ASSET_CHANNELS.LIST_REFERENCES,
  ASSET_ATTACH_REFERENCE: ASSET_CHANNELS.ATTACH_REFERENCE,
  ASSET_DETACH_REFERENCE: ASSET_CHANNELS.DETACH_REFERENCE,

  // Asset tag
  ASSET_LIST_TAGS: ASSET_CHANNELS.LIST_TAGS,
  ASSET_ADD_TAG: ASSET_CHANNELS.ADD_TAG,
  ASSET_REMOVE_TAG: ASSET_CHANNELS.REMOVE_TAG,

  // Asset temporary
  ASSET_CREATE_TEMPORARY: ASSET_CHANNELS.CREATE_TEMPORARY,
  ASSET_PROMOTE_TEMPORARY: ASSET_CHANNELS.PROMOTE_TEMPORARY,
  ASSET_CLEANUP_EXPIRED: ASSET_CHANNELS.CLEANUP_EXPIRED,

  // Asset provenance
  ASSET_GET_PROVENANCE: ASSET_CHANNELS.GET_PROVENANCE,

  // Asset link
  ASSET_CREATE_LINK: ASSET_CHANNELS.CREATE_LINK,
  ASSET_UPDATE_LINK: ASSET_CHANNELS.UPDATE_LINK,
  ASSET_DISCONNECT_LINK: ASSET_CHANNELS.DISCONNECT_LINK,
  ASSET_LIST_LINKS: ASSET_CHANNELS.LIST_LINKS,

  // Character Collection
  CHARACTER_COLLECTION_LIST: CHARACTER_CHANNELS.COLLECTION_LIST,
  CHARACTER_COLLECTION_GET: CHARACTER_CHANNELS.COLLECTION_GET,
  CHARACTER_COLLECTION_CREATE: CHARACTER_CHANNELS.COLLECTION_CREATE,
  CHARACTER_COLLECTION_UPDATE: CHARACTER_CHANNELS.COLLECTION_UPDATE,
  CHARACTER_COLLECTION_DELETE: CHARACTER_CHANNELS.COLLECTION_DELETE,

  // Character CRUD + lifecycle
  CHARACTER_LIST: CHARACTER_CHANNELS.CHARACTER_LIST,
  CHARACTER_LIST_BY_PROJECT: CHARACTER_CHANNELS.CHARACTER_LIST_BY_PROJECT,
  CHARACTER_GET: CHARACTER_CHANNELS.CHARACTER_GET,
  CHARACTER_GET_WITH_STATES: CHARACTER_CHANNELS.CHARACTER_GET_WITH_STATES,
  CHARACTER_CREATE: CHARACTER_CHANNELS.CHARACTER_CREATE,
  CHARACTER_UPDATE: CHARACTER_CHANNELS.CHARACTER_UPDATE,
  CHARACTER_RENAME: CHARACTER_CHANNELS.CHARACTER_RENAME,
  CHARACTER_MOVE: CHARACTER_CHANNELS.CHARACTER_MOVE,
  CHARACTER_ARCHIVE: CHARACTER_CHANNELS.CHARACTER_ARCHIVE,
  CHARACTER_RESTORE: CHARACTER_CHANNELS.CHARACTER_RESTORE,
  CHARACTER_COPY: CHARACTER_CHANNELS.CHARACTER_COPY,
  CHARACTER_IP_TRANSFER: CHARACTER_CHANNELS.CHARACTER_IP_TRANSFER,
  CHARACTER_IP_SYNC_APPEARANCE: CHARACTER_CHANNELS.CHARACTER_IP_SYNC_APPEARANCE,
  CHARACTER_IP_COPY_LOOK_ACROSS_WORKS: CHARACTER_CHANNELS.CHARACTER_IP_COPY_LOOK_ACROSS_WORKS,
  CHARACTER_IP_CROSS_PROJECT_APPEARANCES: CHARACTER_CHANNELS.CHARACTER_IP_CROSS_PROJECT_APPEARANCES,
  CHARACTER_LOOK_REUSE_OPTIONS: CHARACTER_CHANNELS.LOOK_REUSE_OPTIONS,
  CHARACTER_LOOK_REUSE: CHARACTER_CHANNELS.LOOK_REUSE,
  CHARACTER_DELETE_GUARD: CHARACTER_CHANNELS.CHARACTER_DELETE_GUARD,
  CHARACTER_DELETE: CHARACTER_CHANNELS.CHARACTER_DELETE,
  CHARACTER_SEARCH: CHARACTER_CHANNELS.CHARACTER_SEARCH,
  CHARACTER_LIST_ARCHIVED: CHARACTER_CHANNELS.CHARACTER_LIST_ARCHIVED,

  // Character State
  CHARACTER_STATE_LIST: CHARACTER_CHANNELS.STATE_LIST,
  CHARACTER_STATE_GET: CHARACTER_CHANNELS.STATE_GET,
  CHARACTER_STATE_CREATE: CHARACTER_CHANNELS.STATE_CREATE,
  CHARACTER_STATE_UPDATE: CHARACTER_CHANNELS.STATE_UPDATE,
  CHARACTER_STATE_COPY: CHARACTER_CHANNELS.STATE_COPY,
  CHARACTER_STATE_SET_DEFAULT: CHARACTER_CHANNELS.STATE_SET_DEFAULT,
  CHARACTER_STATE_DELETE_GUARD: CHARACTER_CHANNELS.STATE_DELETE_GUARD,
  CHARACTER_STATE_DELETE: CHARACTER_CHANNELS.STATE_DELETE,
  CHARACTER_EFFECTIVE_PROFILE: CHARACTER_CHANNELS.EFFECTIVE_PROFILE,

  // Character Portrait / Voice
  CHARACTER_RESOLVE_PORTRAIT: CHARACTER_CHANNELS.RESOLVE_PORTRAIT,
  CHARACTER_RESOLVE_FACE_CLOSEUP: CHARACTER_CHANNELS.RESOLVE_FACE_CLOSEUP,
  CHARACTER_RESOLVE_VOICE: CHARACTER_CHANNELS.RESOLVE_VOICE,

  // Character Timeline
  CHARACTER_TIMELINE_LIST: CHARACTER_CHANNELS.TIMELINE_LIST,
  CHARACTER_TIMELINE_GET: CHARACTER_CHANNELS.TIMELINE_GET,
  CHARACTER_TIMELINE_CREATE: CHARACTER_CHANNELS.TIMELINE_CREATE,
  CHARACTER_TIMELINE_UPDATE: CHARACTER_CHANNELS.TIMELINE_UPDATE,
  CHARACTER_TIMELINE_DELETE: CHARACTER_CHANNELS.TIMELINE_DELETE,
  CHARACTER_TIMELINE_ADD_PARTICIPANT: CHARACTER_CHANNELS.TIMELINE_ADD_PARTICIPANT,
  CHARACTER_TIMELINE_REMOVE_PARTICIPANT: CHARACTER_CHANNELS.TIMELINE_REMOVE_PARTICIPANT,
  CHARACTER_TIMELINE_REORDER: CHARACTER_CHANNELS.TIMELINE_REORDER,

  // Character Asset binding
  CHARACTER_QUERY_CHARACTER_REFERENCES: CHARACTER_CHANNELS.QUERY_CHARACTER_REFERENCES,
  CHARACTER_QUERY_STATE_REFERENCES: CHARACTER_CHANNELS.QUERY_STATE_REFERENCES,

  // Character AI Proposal
  CHARACTER_AI_PROPOSAL_REQUEST: CHARACTER_CHANNELS.AI_PROPOSAL_REQUEST,
  CHARACTER_AI_PROPOSAL_APPLY: CHARACTER_CHANNELS.AI_PROPOSAL_APPLY,
  CHARACTER_AI_PROPOSAL_REJECT: CHARACTER_CHANNELS.AI_PROPOSAL_REJECT,

  // Story CRUD
  STORY_LIST: STORY_CHANNELS.STORY_LIST,
  STORY_GET: STORY_CHANNELS.STORY_GET,
  STORY_CREATE: STORY_CHANNELS.STORY_CREATE,
  STORY_UPDATE: STORY_CHANNELS.STORY_UPDATE,
  STORY_DELETE: STORY_CHANNELS.STORY_DELETE,
  STORY_DELETE_GUARD: STORY_CHANNELS.STORY_DELETE_GUARD,

  // Act CRUD
  STORY_ACT_LIST: STORY_CHANNELS.ACT_LIST,
  STORY_ACT_GET: STORY_CHANNELS.ACT_GET,
  STORY_ACT_CREATE: STORY_CHANNELS.ACT_CREATE,
  STORY_ACT_UPDATE: STORY_CHANNELS.ACT_UPDATE,
  STORY_ACT_DELETE: STORY_CHANNELS.ACT_DELETE,
  STORY_ACT_IMPACT: STORY_CHANNELS.ACT_IMPACT,

  // Sequence CRUD
  STORY_SEQUENCE_LIST: STORY_CHANNELS.SEQUENCE_LIST,
  STORY_SEQUENCE_GET: STORY_CHANNELS.SEQUENCE_GET,
  STORY_SEQUENCE_CREATE: STORY_CHANNELS.SEQUENCE_CREATE,
  STORY_SEQUENCE_UPDATE: STORY_CHANNELS.SEQUENCE_UPDATE,
  STORY_SEQUENCE_DELETE: STORY_CHANNELS.SEQUENCE_DELETE,

  // Scene CRUD
  STORY_SCENE_LIST: STORY_CHANNELS.SCENE_LIST,
  STORY_SCENE_GET: STORY_CHANNELS.SCENE_GET,
  STORY_SCENE_CREATE: STORY_CHANNELS.SCENE_CREATE,
  STORY_SCENE_UPDATE: STORY_CHANNELS.SCENE_UPDATE,
  STORY_SCENE_DELETE: STORY_CHANNELS.SCENE_DELETE,

  // Beat CRUD
  STORY_BEAT_LIST: STORY_CHANNELS.BEAT_LIST,
  STORY_BEAT_GET: STORY_CHANNELS.BEAT_GET,
  STORY_BEAT_CREATE: STORY_CHANNELS.BEAT_CREATE,
  STORY_BEAT_UPDATE: STORY_CHANNELS.BEAT_UPDATE,
  STORY_BEAT_DELETE: STORY_CHANNELS.BEAT_DELETE,

  // Scene Character Reference
  STORY_SCENE_CHARACTER_LIST: STORY_CHANNELS.SCENE_CHARACTER_LIST,
  STORY_SCENE_CHARACTER_ADD: STORY_CHANNELS.SCENE_CHARACTER_ADD,
  STORY_SCENE_CHARACTER_UPDATE: STORY_CHANNELS.SCENE_CHARACTER_UPDATE,
  STORY_SCENE_CHARACTER_REMOVE: STORY_CHANNELS.SCENE_CHARACTER_REMOVE,

  // Scene Asset Binding
  STORY_SCENE_ASSET_LIST: STORY_CHANNELS.SCENE_ASSET_LIST,
  STORY_SCENE_ASSET_BIND: STORY_CHANNELS.SCENE_ASSET_BIND,
  STORY_SCENE_ASSET_UNBIND: STORY_CHANNELS.SCENE_ASSET_UNBIND,

  // Script Document CRUD
  SCRIPT_DOCUMENT_LIST: SCREENPLAY_CHANNELS.SCRIPT_DOCUMENT_LIST,
  SCRIPT_DOCUMENT_GET: SCREENPLAY_CHANNELS.SCRIPT_DOCUMENT_GET,
  SCRIPT_DOCUMENT_CREATE: SCREENPLAY_CHANNELS.SCRIPT_DOCUMENT_CREATE,
  SCRIPT_DOCUMENT_UPDATE: SCREENPLAY_CHANNELS.SCRIPT_DOCUMENT_UPDATE,
  SCRIPT_DOCUMENT_DELETE: SCREENPLAY_CHANNELS.SCRIPT_DOCUMENT_DELETE,

  // Script Block CRUD
  SCRIPT_BLOCK_ADD: SCREENPLAY_CHANNELS.SCRIPT_BLOCK_ADD,
  SCRIPT_BLOCK_UPDATE: SCREENPLAY_CHANNELS.SCRIPT_BLOCK_UPDATE,
  SCRIPT_BLOCK_REMOVE: SCREENPLAY_CHANNELS.SCRIPT_BLOCK_REMOVE,
  SCRIPT_BLOCK_REORDER: SCREENPLAY_CHANNELS.SCRIPT_BLOCK_REORDER,

  // Script Reference CRUD
  SCRIPT_REFERENCE_ADD: SCREENPLAY_CHANNELS.SCRIPT_REFERENCE_ADD,
  SCRIPT_REFERENCE_REMOVE: SCREENPLAY_CHANNELS.SCRIPT_REFERENCE_REMOVE,
  SCRIPT_REFERENCE_UPDATE: SCREENPLAY_CHANNELS.SCRIPT_REFERENCE_UPDATE,

  // Script Version
  SCRIPT_VERSION_CHECKPOINT: SCREENPLAY_CHANNELS.SCRIPT_VERSION_CHECKPOINT,
  SCRIPT_VERSION_RESTORE: SCREENPLAY_CHANNELS.SCRIPT_VERSION_RESTORE,
  SCRIPT_VERSION_LIST: SCREENPLAY_CHANNELS.SCRIPT_VERSION_LIST,

  // Scene Binding
  SCRIPT_SCENE_BIND: SCREENPLAY_CHANNELS.SCRIPT_SCENE_BIND,
  SCRIPT_SCENE_UNBIND: SCREENPLAY_CHANNELS.SCRIPT_SCENE_UNBIND,
  SCRIPT_SCENE_GET_BINDING: SCREENPLAY_CHANNELS.SCRIPT_SCENE_GET_BINDING,

  // Story-Script Sync
  SCRIPT_SYNC_EVALUATE: SCREENPLAY_CHANNELS.SCRIPT_SYNC_EVALUATE,
  SCRIPT_SYNC_APPLY: SCREENPLAY_CHANNELS.SCRIPT_SYNC_APPLY,

  // Scene Navigator
  SCRIPT_NAVIGATOR_GET_ITEMS: SCREENPLAY_CHANNELS.SCRIPT_NAVIGATOR_GET_ITEMS,
  SCRIPT_NAVIGATOR_NAVIGATE: SCREENPLAY_CHANNELS.SCRIPT_NAVIGATOR_NAVIGATE,

  // Search/Replace
  SCRIPT_SEARCH: SCREENPLAY_CHANNELS.SCRIPT_SEARCH,
  SCRIPT_REPLACE: SCREENPLAY_CHANNELS.SCRIPT_REPLACE,

  // Metrics
  SCRIPT_METRICS_GET: SCREENPLAY_CHANNELS.SCRIPT_METRICS_GET,

  // Autosave
  SCRIPT_AUTOSAVE_CONFIGURE: SCREENPLAY_CHANNELS.SCRIPT_AUTOSAVE_CONFIGURE,
  SCRIPT_AUTOSAVE_GET_STATE: SCREENPLAY_CHANNELS.SCRIPT_AUTOSAVE_GET_STATE,
  SCRIPT_AUTOSAVE_FORCE_SAVE: SCREENPLAY_CHANNELS.SCRIPT_AUTOSAVE_FORCE_SAVE,

  // Script Import/Export
  SCRIPT_IMPORT: SCREENPLAY_CHANNELS.SCRIPT_IMPORT,
  SCRIPT_EXPORT: SCREENPLAY_CHANNELS.SCRIPT_EXPORT,

  // AI Writing
  AI_WRITING_REQUEST: SCREENPLAY_CHANNELS.AI_WRITING_REQUEST,
  AI_WRITING_GET_CAPABILITIES: SCREENPLAY_CHANNELS.AI_WRITING_GET_CAPABILITIES,

  // AI Edit Proposal
  AI_EDIT_PROPOSAL_CREATE: SCREENPLAY_CHANNELS.AI_EDIT_PROPOSAL_CREATE,
  AI_EDIT_PROPOSAL_APPLY: SCREENPLAY_CHANNELS.AI_EDIT_PROPOSAL_APPLY,
  AI_EDIT_PROPOSAL_VALIDATE: SCREENPLAY_CHANNELS.AI_EDIT_PROPOSAL_VALIDATE,
  AI_EDIT_PROPOSAL_REJECT: SCREENPLAY_CHANNELS.AI_EDIT_PROPOSAL_REJECT,

  // Location CRUD
  LOCATION_LIST: LOCATION_CHANNELS.LOCATION_LIST,
  LOCATION_GET: LOCATION_CHANNELS.LOCATION_GET,
  LOCATION_CREATE: LOCATION_CHANNELS.LOCATION_CREATE,
  LOCATION_UPDATE: LOCATION_CHANNELS.LOCATION_UPDATE,
  LOCATION_DELETE_GUARD: LOCATION_CHANNELS.LOCATION_DELETE_GUARD,
  LOCATION_DELETE: LOCATION_CHANNELS.LOCATION_DELETE,
  LOCATION_SEARCH: LOCATION_CHANNELS.LOCATION_SEARCH,

  // Location Environment State
  LOCATION_ENVIRONMENT_STATE_LIST: LOCATION_CHANNELS.ENVIRONMENT_STATE_LIST,
  LOCATION_ENVIRONMENT_STATE_GET: LOCATION_CHANNELS.ENVIRONMENT_STATE_GET,
  LOCATION_ENVIRONMENT_STATE_CREATE: LOCATION_CHANNELS.ENVIRONMENT_STATE_CREATE,
  LOCATION_ENVIRONMENT_STATE_UPDATE: LOCATION_CHANNELS.ENVIRONMENT_STATE_UPDATE,
  LOCATION_ENVIRONMENT_STATE_SET_DEFAULT: LOCATION_CHANNELS.ENVIRONMENT_STATE_SET_DEFAULT,
  LOCATION_ENVIRONMENT_STATE_DELETE: LOCATION_CHANNELS.ENVIRONMENT_STATE_DELETE,

  // Location Spatial Anchor
  LOCATION_SPATIAL_ANCHOR_LIST: LOCATION_CHANNELS.SPATIAL_ANCHOR_LIST,
  LOCATION_SPATIAL_ANCHOR_GET: LOCATION_CHANNELS.SPATIAL_ANCHOR_GET,
  LOCATION_SPATIAL_ANCHOR_CREATE: LOCATION_CHANNELS.SPATIAL_ANCHOR_CREATE,
  LOCATION_SPATIAL_ANCHOR_UPDATE: LOCATION_CHANNELS.SPATIAL_ANCHOR_UPDATE,
  LOCATION_SPATIAL_ANCHOR_DELETE: LOCATION_CHANNELS.SPATIAL_ANCHOR_DELETE,

  // Location Blocking Preset
  LOCATION_BLOCKING_PRESET_LIST: LOCATION_CHANNELS.BLOCKING_PRESET_LIST,
  LOCATION_BLOCKING_PRESET_GET: LOCATION_CHANNELS.BLOCKING_PRESET_GET,
  LOCATION_BLOCKING_PRESET_CREATE: LOCATION_CHANNELS.BLOCKING_PRESET_CREATE,
  LOCATION_BLOCKING_PRESET_UPDATE: LOCATION_CHANNELS.BLOCKING_PRESET_UPDATE,
  LOCATION_BLOCKING_PRESET_SET_DEFAULT: LOCATION_CHANNELS.BLOCKING_PRESET_SET_DEFAULT,
  LOCATION_BLOCKING_PRESET_DELETE: LOCATION_CHANNELS.BLOCKING_PRESET_DELETE,

  // Location Context & Detail
  LOCATION_GET_CONTEXT: LOCATION_CHANNELS.LOCATION_GET_CONTEXT,
  LOCATION_GET_DETAIL: LOCATION_CHANNELS.LOCATION_GET_DETAIL,

  // Location Scene Binding
  LOCATION_SCENE_BIND: LOCATION_CHANNELS.SCENE_LOCATION_BIND,
  LOCATION_SCENE_UNBIND: LOCATION_CHANNELS.SCENE_LOCATION_UNBIND,
  LOCATION_SCENE_GET_BINDING: LOCATION_CHANNELS.SCENE_LOCATION_GET_BINDING,

  // Location Asset Binding
  LOCATION_ASSET_LIST: LOCATION_CHANNELS.LOCATION_ASSET_LIST,
  LOCATION_ASSET_BIND: LOCATION_CHANNELS.LOCATION_ASSET_BIND,
  LOCATION_ASSET_UNBIND: LOCATION_CHANNELS.LOCATION_ASSET_UNBIND,

  // Location Global↔Project Binding
  LOCATION_GLOBAL_BIND: LOCATION_CHANNELS.LOCATION_GLOBAL_BIND,
  LOCATION_GLOBAL_UNBIND: LOCATION_CHANNELS.LOCATION_GLOBAL_UNBIND,
  LOCATION_GLOBAL_COPY_TO_PROJECT: LOCATION_CHANNELS.LOCATION_GLOBAL_COPY_TO_PROJECT,
  LOCATION_GLOBAL_COPY_TO_GLOBAL: LOCATION_CHANNELS.LOCATION_GLOBAL_COPY_TO_GLOBAL,
  LOCATION_GLOBAL_LIST_LINKS: LOCATION_CHANNELS.LOCATION_GLOBAL_LIST_LINKS,

  // Database Entry CRUD
  DB_ENTRY_LIST: DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST,
  DB_ENTRY_GET: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET,
  DB_ENTRY_GET_BY_NAME: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_BY_NAME,
  DB_ENTRY_CREATE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_CREATE,
  DB_ENTRY_UPDATE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_UPDATE,
  DB_ENTRY_DELETE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_DELETE,
  DB_ENTRY_SEARCH: DATABASE_ENTRY_CHANNELS.DB_ENTRY_SEARCH,
  DB_ENTRY_COMPARE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_COMPARE,

  // Database Entry Tag
  DB_ENTRY_LIST_TAGS: DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST_TAGS,
  DB_ENTRY_ADD_TAG: DATABASE_ENTRY_CHANNELS.DB_ENTRY_ADD_TAG,
  DB_ENTRY_REMOVE_TAG: DATABASE_ENTRY_CHANNELS.DB_ENTRY_REMOVE_TAG,
  DB_ENTRY_REPLACE_TAGS: DATABASE_ENTRY_CHANNELS.DB_ENTRY_REPLACE_TAGS,

  // FACS Unit
  DB_FACS_UNIT_LIST: DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST,
  DB_FACS_UNIT_GET: DATABASE_ENTRY_CHANNELS.FACS_UNIT_GET,
  DB_FACS_UNIT_GET_BY_AU_NUMBER: DATABASE_ENTRY_CHANNELS.FACS_UNIT_GET_BY_AU_NUMBER,
  DB_FACS_UNIT_CREATE: DATABASE_ENTRY_CHANNELS.FACS_UNIT_CREATE,
  DB_FACS_UNIT_UPDATE: DATABASE_ENTRY_CHANNELS.FACS_UNIT_UPDATE,
  DB_FACS_UNIT_DELETE: DATABASE_ENTRY_CHANNELS.FACS_UNIT_DELETE,

  // FACS Extension
  DB_FACS_EXTENSION_LIST: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_LIST,
  DB_FACS_EXTENSION_GET: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_GET,
  DB_FACS_EXTENSION_CREATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_CREATE,
  DB_FACS_EXTENSION_UPDATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_UPDATE,
  DB_FACS_EXTENSION_DELETE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_DELETE,

  // Expression
  DB_EXPRESSION_LIST: DATABASE_ENTRY_CHANNELS.EXPRESSION_LIST,
  DB_EXPRESSION_GET: DATABASE_ENTRY_CHANNELS.EXPRESSION_GET,
  DB_EXPRESSION_CREATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_CREATE,
  DB_EXPRESSION_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_UPDATE,
  DB_EXPRESSION_DELETE: DATABASE_ENTRY_CHANNELS.EXPRESSION_DELETE,
  DB_EXPRESSION_AUTHORING_LOAD: DATABASE_ENTRY_CHANNELS.EXPRESSION_AUTHORING_LOAD,
  DB_EXPRESSION_AUTHORING_SAVE: DATABASE_ENTRY_CHANNELS.EXPRESSION_AUTHORING_SAVE,

  // FACS Extension Set
  DB_FACS_EXTENSION_SET_LIST: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_LIST,
  DB_FACS_EXTENSION_SET_LIST_ACTIVE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_LIST_ACTIVE,
  DB_FACS_EXTENSION_SET_GET: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET,
  DB_FACS_EXTENSION_SET_GET_DEFAULT: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET_DEFAULT,
  DB_FACS_EXTENSION_SET_CREATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_CREATE,
  DB_FACS_EXTENSION_SET_RENAME: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_RENAME,
  DB_FACS_EXTENSION_SET_UPDATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_UPDATE,
  DB_FACS_EXTENSION_SET_ARCHIVE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_ARCHIVE,
  DB_FACS_EXTENSION_SET_SET_DEFAULT: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_SET_DEFAULT,
  DB_FACS_EXTENSION_SET_GET_REFERENCE_COUNT:
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET_REFERENCE_COUNT,
  DB_FACS_EXTENSION_SET_DELETE_GUARD: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_DELETE_GUARD,
  DB_FACS_EXTENSION_SET_DELETE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_DELETE,

  // FACS Extension Item
  DB_FACS_EXTENSION_ITEM_LIST: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_LIST,
  DB_FACS_EXTENSION_ITEM_GET_OVERRIDE_ITEMS:
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_OVERRIDE_ITEMS,
  DB_FACS_EXTENSION_ITEM_GET_CUSTOM_ITEMS:
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_CUSTOM_ITEMS,
  DB_FACS_EXTENSION_ITEM_GET_OVERRIDE_BY_AU:
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_OVERRIDE_BY_AU,
  DB_FACS_EXTENSION_ITEM_CREATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_CREATE,
  DB_FACS_EXTENSION_ITEM_UPDATE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_UPDATE,
  DB_FACS_EXTENSION_ITEM_DELETE: DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_DELETE,

  // Expression AU
  DB_EXPRESSION_AU_GET_COMPOSITION: DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_GET_COMPOSITION,
  DB_EXPRESSION_AU_SET_COMPOSITION: DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_SET_COMPOSITION,
  DB_EXPRESSION_AU_ADD: DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_ADD,
  DB_EXPRESSION_AU_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_UPDATE,
  DB_EXPRESSION_AU_REMOVE: DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_REMOVE,

  // Expression Phase
  DB_EXPRESSION_PHASE_GET: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_GET,
  DB_EXPRESSION_PHASE_SET: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_SET,
  DB_EXPRESSION_PHASE_ADD: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_ADD,
  DB_EXPRESSION_PHASE_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_UPDATE,
  DB_EXPRESSION_PHASE_REMOVE: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_REMOVE,

  // Expression Phase AU
  DB_EXPRESSION_PHASE_AU_GET: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_GET,
  DB_EXPRESSION_PHASE_AU_SET: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_SET,
  DB_EXPRESSION_PHASE_AU_ADD: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_ADD,
  DB_EXPRESSION_PHASE_AU_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_UPDATE,
  DB_EXPRESSION_PHASE_AU_REMOVE: DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_REMOVE,

  // Expression Asset Reference
  DB_EXPRESSION_ASSET_REF_LIST: DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_LIST,
  DB_EXPRESSION_ASSET_REF_LIST_BY_ROLE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_LIST_BY_ROLE,
  DB_EXPRESSION_ASSET_REF_ADD: DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_ADD,
  DB_EXPRESSION_ASSET_REF_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_UPDATE,
  DB_EXPRESSION_ASSET_REF_REMOVE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_REMOVE,

  // Character Expression Reference
  DB_CHARACTER_EXPRESSION_LIST: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST,
  DB_CHARACTER_EXPRESSION_LIST_BY_ROLE: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST_BY_ROLE,
  DB_CHARACTER_EXPRESSION_GET_DEFAULT: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_DEFAULT,
  DB_CHARACTER_EXPRESSION_GET_REFERENCE: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_REFERENCE,
  DB_CHARACTER_EXPRESSION_BIND: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_BIND,
  DB_CHARACTER_EXPRESSION_UNBIND: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_UNBIND,
  DB_CHARACTER_EXPRESSION_SET_DEFAULT: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_SET_DEFAULT,
  DB_CHARACTER_EXPRESSION_UPDATE_REFERENCE:
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_UPDATE_REFERENCE,
  DB_CHARACTER_EXPRESSION_VALIDATE: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_VALIDATE,
  DB_CHARACTER_EXPRESSION_COUNT_BY_EXPRESSION:
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_COUNT_BY_EXPRESSION,
  DB_CHARACTER_EXPRESSION_COUNT_BY_CHARACTER:
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_COUNT_BY_CHARACTER,
  DB_CHARACTER_EXPRESSION_LIST_REFERENCING:
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST_REFERENCING,
  DB_CHARACTER_EXPRESSION_REFRESH_SYNC: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_REFRESH_SYNC,
  DB_CHARACTER_EXPRESSION_GET_SNAPSHOT: DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_SNAPSHOT,
  DB_CHARACTER_EXPRESSION_GET_CHARACTER_SNAPSHOTS:
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_CHARACTER_SNAPSHOTS,

  // ExpressionAction
  DB_EXPRESSION_ACTION_LIST: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_LIST,
  DB_EXPRESSION_ACTION_GET: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET,
  DB_EXPRESSION_ACTION_GET_BY_ENTRY: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET_BY_ENTRY,
  DB_EXPRESSION_ACTION_CREATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_CREATE,
  DB_EXPRESSION_ACTION_CREATE_WITH_ENTRY:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_CREATE_WITH_ENTRY,
  DB_EXPRESSION_ACTION_UPDATE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_UPDATE,
  DB_EXPRESSION_ACTION_DELETE: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_DELETE,
  DB_EXPRESSION_ACTION_FIND_BY_EXPRESSION:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_EXPRESSION,
  DB_EXPRESSION_ACTION_FIND_BY_ACTION: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_ACTION,
  DB_EXPRESSION_ACTION_FIND_BY_RELATION_TYPE:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_RELATION_TYPE,
  DB_EXPRESSION_ACTION_COUNT: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_COUNT,
  DB_EXPRESSION_ACTION_GET_CONTEXT: DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET_CONTEXT,
  DB_EXPRESSION_ACTION_RESOLVE_BY_EXPRESSION:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_RESOLVE_BY_EXPRESSION,
  DB_EXPRESSION_ACTION_RESOLVE_BY_ACTION:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_RESOLVE_BY_ACTION,
  DB_EXPRESSION_ACTION_IS_EXPRESSION_REFERENCED:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_IS_EXPRESSION_REFERENCED,
  DB_EXPRESSION_ACTION_IS_ACTION_REFERENCED:
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_IS_ACTION_REFERENCED,

  // Action
  DB_ACTION_LIST: DATABASE_ENTRY_CHANNELS.ACTION_LIST,
  DB_ACTION_GET: DATABASE_ENTRY_CHANNELS.ACTION_GET,
  DB_ACTION_CREATE: DATABASE_ENTRY_CHANNELS.ACTION_CREATE,
  DB_ACTION_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_UPDATE,
  DB_ACTION_DELETE: DATABASE_ENTRY_CHANNELS.ACTION_DELETE,
  DB_ACTION_ARCHIVE: DATABASE_ENTRY_CHANNELS.ACTION_ARCHIVE,
  DB_ACTION_FIND_BY_MODE: DATABASE_ENTRY_CHANNELS.ACTION_FIND_BY_MODE,
  DB_ACTION_FIND_BY_BODY_PART: DATABASE_ENTRY_CHANNELS.ACTION_FIND_BY_BODY_PART,
  DB_ACTION_GET_BODY_PARTS: DATABASE_ENTRY_CHANNELS.ACTION_GET_BODY_PARTS,
  DB_ACTION_ASSET_REF_ADD: DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_ADD,
  DB_ACTION_ASSET_REF_REMOVE: DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_REMOVE,
  DB_ACTION_ASSET_REF_LIST: DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_LIST,

  // Action Sequence
  DB_ACTION_SEQUENCE_LIST: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_LIST,
  DB_ACTION_SEQUENCE_GET: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_GET,
  DB_ACTION_SEQUENCE_GET_BY_ACTION_ID: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_GET_BY_ACTION_ID,
  DB_ACTION_SEQUENCE_HAS_DATA: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_HAS_DATA,
  DB_ACTION_SEQUENCE_CREATE: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_CREATE,
  DB_ACTION_SEQUENCE_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_UPDATE,
  DB_ACTION_SEQUENCE_DELETE: DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_DELETE,

  // Action Participant
  DB_ACTION_PARTICIPANT_ADD: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_ADD,
  DB_ACTION_PARTICIPANT_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_UPDATE,
  DB_ACTION_PARTICIPANT_UPDATE_TRACK: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_UPDATE_TRACK,
  DB_ACTION_PARTICIPANT_REMOVE: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_REMOVE,
  DB_ACTION_PARTICIPANT_LIST: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_LIST,
  DB_ACTION_PARTICIPANT_LIST_TRACKS: DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_LIST_TRACKS,

  // Action Phase
  DB_ACTION_PHASE_CREATE: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_CREATE,
  DB_ACTION_PHASE_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_UPDATE,
  DB_ACTION_PHASE_REMOVE: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_REMOVE,
  DB_ACTION_PHASE_LIST: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_LIST,
  DB_ACTION_PHASE_LIST_BY_TIME: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_LIST_BY_TIME,

  // Action Track Phase
  DB_ACTION_TRACK_PHASE_SET: DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_SET,
  DB_ACTION_TRACK_PHASE_GET: DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_GET,
  DB_ACTION_TRACK_PHASE_LIST: DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_LIST,

  // Action Phase Video Range
  DB_ACTION_PHASE_VIDEO_RANGE_ADD: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_ADD,
  DB_ACTION_PHASE_VIDEO_RANGE_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_UPDATE,
  DB_ACTION_PHASE_VIDEO_RANGE_REMOVE: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_REMOVE,
  DB_ACTION_PHASE_VIDEO_RANGE_LIST: DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_LIST,

  // Action Interaction
  DB_ACTION_INTERACTION_CREATE: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_CREATE,
  DB_ACTION_INTERACTION_GET: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_GET,
  DB_ACTION_INTERACTION_LIST: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_LIST,
  DB_ACTION_INTERACTION_UPDATE: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_UPDATE,
  DB_ACTION_INTERACTION_DELETE: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_DELETE,
  DB_ACTION_INTERACTION_COUNT: DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_COUNT,

  // Dialogue Case
  DB_DIALOGUE_CASE_LIST: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_LIST,
  DB_DIALOGUE_CASE_GET: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_GET,
  DB_DIALOGUE_CASE_GET_BY_ENTRY_ID: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_GET_BY_ENTRY_ID,
  DB_DIALOGUE_CASE_CREATE: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_CREATE,
  DB_DIALOGUE_CASE_UPDATE: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_UPDATE,
  DB_DIALOGUE_CASE_DELETE: DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_DELETE,

  // Dialogue Participant Slot
  DB_DIALOGUE_PARTICIPANT_SLOT_ADD: DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_ADD,
  DB_DIALOGUE_PARTICIPANT_SLOT_GET: DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_GET,
  DB_DIALOGUE_PARTICIPANT_SLOT_LIST: DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_LIST,
  DB_DIALOGUE_PARTICIPANT_SLOT_UPDATE: DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_UPDATE,
  DB_DIALOGUE_PARTICIPANT_SLOT_REMOVE: DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_REMOVE,

  // Dialogue Turn
  DB_DIALOGUE_TURN_LIST: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_LIST,
  DB_DIALOGUE_TURN_GET: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_GET,
  DB_DIALOGUE_TURN_CREATE: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_CREATE,
  DB_DIALOGUE_TURN_UPDATE: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_UPDATE,
  DB_DIALOGUE_TURN_DELETE: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_DELETE,
  DB_DIALOGUE_TURN_COUNT: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_COUNT,
  DB_DIALOGUE_TURN_REORDER: DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_REORDER,

  // Dialogue Timeline
  DB_DIALOGUE_GET_TIMELINE: DATABASE_ENTRY_CHANNELS.DIALOGUE_GET_TIMELINE,

  // Global Scene Template
  DB_GLOBAL_SCENE_TEMPLATE_LIST: DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_LIST,
  DB_GLOBAL_SCENE_TEMPLATE_GET: DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_GET,
  DB_GLOBAL_SCENE_TEMPLATE_CREATE: DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_CREATE,
  DB_GLOBAL_SCENE_TEMPLATE_UPDATE: DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_UPDATE,
  DB_GLOBAL_SCENE_TEMPLATE_DELETE: DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_DELETE,
  DB_GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT:
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT,

  // Database Entry Global↔Project Binding
  DB_ENTRY_BIND_TO_PROJECT: DATABASE_ENTRY_CHANNELS.DB_ENTRY_BIND_TO_PROJECT,
  DB_ENTRY_UNBIND_FROM_PROJECT: DATABASE_ENTRY_CHANNELS.DB_ENTRY_UNBIND_FROM_PROJECT,
  DB_ENTRY_LIST_BINDINGS: DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST_BINDINGS,
  DB_ENTRY_CHECK_UPDATES: DATABASE_ENTRY_CHANNELS.DB_ENTRY_CHECK_UPDATES,

  // Version/Source/Compare (M08-A07)
  DB_ENTRY_GET_VERSION_INFO: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_VERSION_INFO,
  DB_ENTRY_GET_VERSIONS: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_VERSIONS,
  DB_ENTRY_GET_LATEST_VERSION: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_LATEST_VERSION,
  DB_ENTRY_CREATE_VERSION_SNAPSHOT: DATABASE_ENTRY_CHANNELS.DB_ENTRY_CREATE_VERSION_SNAPSHOT,
  DB_ENTRY_GET_UPDATE_STATE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_UPDATE_STATE,
  DB_ENTRY_FORK: DATABASE_ENTRY_CHANNELS.DB_ENTRY_FORK,
  DB_ENTRY_DELETE_GUARD: DATABASE_ENTRY_CHANNELS.DB_ENTRY_DELETE_GUARD,

  // Global↔Project Binding (M08-A08)
  DB_ENTRY_COPY_TO_PROJECT: DATABASE_ENTRY_CHANNELS.DB_ENTRY_COPY_TO_PROJECT,
  DB_ENTRY_GET_BINDING_STATE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_BINDING_STATE,
  DB_ENTRY_REFRESH_BINDING_STATE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_REFRESH_BINDING_STATE,
  DB_ENTRY_COMPARE_BINDING: DATABASE_ENTRY_CHANNELS.DB_ENTRY_COMPARE_BINDING,
  DB_ENTRY_FORK_BINDING: DATABASE_ENTRY_CHANNELS.DB_ENTRY_FORK_BINDING,
  DB_ENTRY_UPDATE_FROM_SOURCE: DATABASE_ENTRY_CHANNELS.DB_ENTRY_UPDATE_FROM_SOURCE,
  DB_ENTRY_SAVE_AS_GLOBAL: DATABASE_ENTRY_CHANNELS.DB_ENTRY_SAVE_AS_GLOBAL,

  // WorkScope Binding (M08-A31)
  WORKSCOPE_BIND: DATABASE_ENTRY_CHANNELS.WORKSCOPE_BIND,
  WORKSCOPE_UNBIND: DATABASE_ENTRY_CHANNELS.WORKSCOPE_UNBIND,
  WORKSCOPE_COPY: DATABASE_ENTRY_CHANNELS.WORKSCOPE_COPY,
  WORKSCOPE_GET_BINDING: DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_BINDING,
  WORKSCOPE_REFRESH_BINDING: DATABASE_ENTRY_CHANNELS.WORKSCOPE_REFRESH_BINDING,
  WORKSCOPE_COMPARE_BINDING: DATABASE_ENTRY_CHANNELS.WORKSCOPE_COMPARE_BINDING,
  WORKSCOPE_FORK_BINDING: DATABASE_ENTRY_CHANNELS.WORKSCOPE_FORK_BINDING,
  WORKSCOPE_UPDATE_FROM_SOURCE: DATABASE_ENTRY_CHANNELS.WORKSCOPE_UPDATE_FROM_SOURCE,
  WORKSCOPE_LIST_BINDINGS: DATABASE_ENTRY_CHANNELS.WORKSCOPE_LIST_BINDINGS,
  WORKSCOPE_GET_BINDING_WITH_SOURCE: DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_BINDING_WITH_SOURCE,
  WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS: DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS,
  WORKSCOPE_COUNT_ACTIVE_BINDINGS: DATABASE_ENTRY_CHANNELS.WORKSCOPE_COUNT_ACTIVE_BINDINGS,

  // Explicit Sync (M08-A32 PART-1)
  SYNC_RESOLVE_STATUS: DATABASE_ENTRY_CHANNELS.SYNC_RESOLVE_STATUS,
  SYNC_COMPARE: DATABASE_ENTRY_CHANNELS.SYNC_COMPARE,
  SYNC_EXECUTE_DECISION: DATABASE_ENTRY_CHANNELS.SYNC_EXECUTE_DECISION,
  SYNC_HANDLE_SOURCE_MISSING: DATABASE_ENTRY_CHANNELS.SYNC_HANDLE_SOURCE_MISSING,
  SYNC_BATCH_RESOLVE_STATUS: DATABASE_ENTRY_CHANNELS.SYNC_BATCH_RESOLVE_STATUS,

  // Database Import (M08-A32 PART-2)
  IMPORT_FROM_ARCHIVE: DATABASE_ENTRY_CHANNELS.IMPORT_FROM_ARCHIVE,
  IMPORT_FROM_STAGING: DATABASE_ENTRY_CHANNELS.IMPORT_FROM_STAGING,
  IMPORT_SELECTIVE_UPDATE: DATABASE_ENTRY_CHANNELS.IMPORT_SELECTIVE_UPDATE,
  IMPORT_CHECK_SCHEMA_COMPATIBILITY: DATABASE_ENTRY_CHANNELS.IMPORT_CHECK_SCHEMA_COMPATIBILITY,
  IMPORT_GENERATE_CONFLICT_PLAN: DATABASE_ENTRY_CHANNELS.IMPORT_GENERATE_CONFLICT_PLAN,
  IMPORT_VERIFY_INTEGRITY: DATABASE_ENTRY_CHANNELS.IMPORT_VERIFY_INTEGRITY,

  // Delete Guard (M08-A33)
  DELETE_GUARD_CHECK_ENTRY: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_ENTRY,
  DELETE_GUARD_CHECK_EXPRESSION: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_EXPRESSION,
  DELETE_GUARD_CHECK_ACTION: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_ACTION,
  DELETE_GUARD_CHECK_FACS_EXTENSION_SET:
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_FACS_EXTENSION_SET,
  DELETE_GUARD_CHECK_DIALOGUE_CASE: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_DIALOGUE_CASE,
  DELETE_GUARD_CHECK_SCENE_TEMPLATE: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_SCENE_TEMPLATE,
  DELETE_GUARD_GET_REFERENCE_GRAPH: DATABASE_ENTRY_CHANNELS.DELETE_GUARD_GET_REFERENCE_GRAPH,

  // Professional libraries (Pre-M14 G-07)
  LIBRARY_OVERVIEW: LIBRARY_CHANNELS.OVERVIEW,
  LIBRARY_CATEGORY_TREE: LIBRARY_CHANNELS.CATEGORY_TREE,
  LIBRARY_CATEGORY_CREATE: LIBRARY_CHANNELS.CATEGORY_CREATE,
  LIBRARY_CATEGORY_RENAME: LIBRARY_CHANNELS.CATEGORY_RENAME,
  LIBRARY_CATEGORY_MOVE: LIBRARY_CHANNELS.CATEGORY_MOVE,
  LIBRARY_CATEGORY_DELETE: LIBRARY_CHANNELS.CATEGORY_DELETE,
  LIBRARY_ENTRY_LIST: LIBRARY_CHANNELS.ENTRY_LIST,
  LIBRARY_ENTRY_GET: LIBRARY_CHANNELS.ENTRY_GET,
  LIBRARY_ENTRY_CREATE: LIBRARY_CHANNELS.ENTRY_CREATE,
  LIBRARY_ENTRY_UPDATE: LIBRARY_CHANNELS.ENTRY_UPDATE,
  LIBRARY_ENTRY_SET_CATEGORY: LIBRARY_CHANNELS.ENTRY_SET_CATEGORY,
  LIBRARY_ENTRY_DELETE: LIBRARY_CHANNELS.ENTRY_DELETE,

  // Character relationships (Pre-M14 G-08)
  CHARACTER_RELATION_LIST: CHARACTER_RELATION_CHANNELS.LIST,
  CHARACTER_RELATION_CREATE: CHARACTER_RELATION_CHANNELS.CREATE,
  CHARACTER_RELATION_UPDATE: CHARACTER_RELATION_CHANNELS.UPDATE,
  CHARACTER_RELATION_DELETE: CHARACTER_RELATION_CHANNELS.DELETE,

  // Story profile (Pre-M14 G-11)
  STORY_PROFILE_GET: STORY_PROFILE_CHANNELS.GET,
  STORY_PROFILE_SET: STORY_PROFILE_CHANNELS.SET,
  STORY_SCENE_PURPOSE_GET: STORY_PROFILE_CHANNELS.SCENE_PURPOSE_GET,
  STORY_SCENE_PURPOSE_SET: STORY_PROFILE_CHANNELS.SCENE_PURPOSE_SET,
  STORY_BEAT_TITLE_LIST: STORY_PROFILE_CHANNELS.BEAT_TITLE_LIST,
  STORY_BEAT_TITLE_SET: STORY_PROFILE_CHANNELS.BEAT_TITLE_SET,
  STORY_CAST_LIST: STORY_PROFILE_CHANNELS.CAST_LIST,
  STORY_CAST_ADD: STORY_PROFILE_CHANNELS.CAST_ADD,
  STORY_CAST_UPDATE: STORY_PROFILE_CHANNELS.CAST_UPDATE,
  STORY_CAST_REMOVE: STORY_PROFILE_CHANNELS.CAST_REMOVE,

  // Writing Desk (Pre-M14 DEC-01 + G-11)
  WRITING_WORLD_LIST: WRITING_CHANNELS.WORLD_LIST,
  WRITING_WORLD_CREATE: WRITING_CHANNELS.WORLD_CREATE,
  WRITING_WORLD_UPDATE: WRITING_CHANNELS.WORLD_UPDATE,
  WRITING_WORLD_DELETE: WRITING_CHANNELS.WORLD_DELETE,
  WRITING_WORLD_LINK_ADD: WRITING_CHANNELS.WORLD_LINK_ADD,
  WRITING_WORLD_LINK_REMOVE: WRITING_CHANNELS.WORLD_LINK_REMOVE,
  WRITING_EVENT_LIST: WRITING_CHANNELS.EVENT_LIST,
  WRITING_EVENT_CREATE: WRITING_CHANNELS.EVENT_CREATE,
  WRITING_EVENT_UPDATE: WRITING_CHANNELS.EVENT_UPDATE,
  WRITING_EVENT_DELETE: WRITING_CHANNELS.EVENT_DELETE,
  WRITING_EVENT_LINK_ADD: WRITING_CHANNELS.EVENT_LINK_ADD,
  WRITING_EVENT_LINK_REMOVE: WRITING_CHANNELS.EVENT_LINK_REMOVE,
  WRITING_ARC_LIST: WRITING_CHANNELS.ARC_LIST,
  WRITING_ARC_CREATE: WRITING_CHANNELS.ARC_CREATE,
  WRITING_ARC_UPDATE: WRITING_CHANNELS.ARC_UPDATE,
  WRITING_ARC_DELETE: WRITING_CHANNELS.ARC_DELETE,
  WRITING_NOTE_LIST: WRITING_CHANNELS.NOTE_LIST,
  WRITING_NOTE_CREATE: WRITING_CHANNELS.NOTE_CREATE,
  WRITING_NOTE_UPDATE: WRITING_CHANNELS.NOTE_UPDATE,
  WRITING_NOTE_DELETE: WRITING_CHANNELS.NOTE_DELETE,
  WRITING_NOTE_ATTACH_ASSET: WRITING_CHANNELS.NOTE_ATTACH_ASSET,
  WRITING_NOTE_DETACH_ASSET: WRITING_CHANNELS.NOTE_DETACH_ASSET,
  WRITING_OVERVIEW_GET: WRITING_CHANNELS.OVERVIEW_GET,

  // Writing Desk workspace state (Pre-M14 DEC-03)
  WORKSPACE_WRITING_GET: WORKSPACE_CHANNELS.WRITING_GET,
  WORKSPACE_WRITING_SET: WORKSPACE_CHANNELS.WRITING_SET,
  WORKSPACE_WRITING_CLEAR: WORKSPACE_CHANNELS.WRITING_CLEAR,

  // 作品 (Pre-M14 G-11)
  WORK_LIST: WORK_CHANNELS.LIST,
  WORK_CREATE: WORK_CHANNELS.CREATE,
  WORK_SET_CATEGORY: WORK_CHANNELS.SET_CATEGORY,
  WORK_RENAME: WORK_CHANNELS.RENAME,
  WORK_DELETE_CHECK: WORK_CHANNELS.DELETE_CHECK,
  WORK_DELETE: WORK_CHANNELS.DELETE,

  // 数据库 › 作品集 (M14)
  WORK_ENTRY_BIND_WORK: WORK_ENTRY_CHANNELS.BIND_WORK,
  WORK_ENTRY_LIST: WORK_ENTRY_CHANNELS.LIST,
  WORK_ENTRY_COUNTS: WORK_ENTRY_CHANNELS.COUNTS,
  WORK_ENTRY_GET: WORK_ENTRY_CHANNELS.GET,
  WORK_ENTRY_CREATE: WORK_ENTRY_CHANNELS.CREATE,
  WORK_ENTRY_UPDATE: WORK_ENTRY_CHANNELS.UPDATE,
  WORK_ENTRY_DELETE: WORK_ENTRY_CHANNELS.DELETE,

  // Exact AssetVersion byte retrieval (Pre-M14 CR-01)
  ASSET_VERSION_BYTES_READ: ASSET_VERSION_BYTES_CHANNELS.READ,

  // Settings: AI provider / model / credential management (Pre-M14 G-03)
  SETTINGS_PROMPT_API_GET: SETTINGS_CHANNELS.PROMPT_API_GET,
  SETTINGS_PROMPT_API_SAVE: SETTINGS_CHANNELS.PROMPT_API_SAVE,
  SETTINGS_PROMPT_API_CLEAR: SETTINGS_CHANNELS.PROMPT_API_CLEAR,
  SETTINGS_PROVIDER_LIST: SETTINGS_CHANNELS.PROVIDER_LIST,
  SETTINGS_PROVIDER_SAVE: SETTINGS_CHANNELS.PROVIDER_SAVE,
  SETTINGS_PROVIDER_SET_ENABLED: SETTINGS_CHANNELS.PROVIDER_SET_ENABLED,
  SETTINGS_PROVIDER_SET_DEFAULT: SETTINGS_CHANNELS.PROVIDER_SET_DEFAULT,
  SETTINGS_PROVIDER_DELETE: SETTINGS_CHANNELS.PROVIDER_DELETE,
  SETTINGS_PROVIDER_TEST: SETTINGS_CHANNELS.PROVIDER_TEST,
  SETTINGS_MODEL_LIST: SETTINGS_CHANNELS.MODEL_LIST,
  SETTINGS_MODEL_SAVE: SETTINGS_CHANNELS.MODEL_SAVE,
  SETTINGS_MODEL_SET_ENABLED: SETTINGS_CHANNELS.MODEL_SET_ENABLED,
  SETTINGS_MODEL_SET_DEFAULT: SETTINGS_CHANNELS.MODEL_SET_DEFAULT,
  SETTINGS_MODEL_DELETE: SETTINGS_CHANNELS.MODEL_DELETE,
  SETTINGS_CREDENTIAL_SET: SETTINGS_CHANNELS.CREDENTIAL_SET,
  SETTINGS_CREDENTIAL_CLEAR: SETTINGS_CHANNELS.CREDENTIAL_CLEAR,
  SETTINGS_CREDENTIAL_STATUS: SETTINGS_CHANNELS.CREDENTIAL_STATUS,
  SETTINGS_SECURE_STORAGE_STATUS: SETTINGS_CHANNELS.SECURE_STORAGE_STATUS,

  // World Map (M08-B16)
  ...WORLD_MAP_CHANNELS,
  // FACS Knowledge (IMPLEMENT-E)
  FACS_KNOWLEDGE_GET_STATUS: FACS_KNOWLEDGE_CHANNELS.GET_STATUS,
  FACS_KNOWLEDGE_SEARCH: FACS_KNOWLEDGE_CHANNELS.SEARCH,
  FACS_KNOWLEDGE_GET_FACIAL_KNOWLEDGE: FACS_KNOWLEDGE_CHANNELS.GET_FACIAL_KNOWLEDGE,
  FACS_KNOWLEDGE_GET_ANATOMY: FACS_KNOWLEDGE_CHANNELS.GET_ANATOMY,
  FACS_KNOWLEDGE_GET_BUILTIN_EXPRESSION: FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION,
  FACS_KNOWLEDGE_LIST_BUILTIN_EXPRESSIONS: FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS,
  FACS_KNOWLEDGE_GET_PERFORMANCE_PROFILE: FACS_KNOWLEDGE_CHANNELS.GET_PERFORMANCE_PROFILE,
  FACS_KNOWLEDGE_RESOLVE_PERFORMANCE: FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE,
  FACS_KNOWLEDGE_GET_RUNTIME_CAPABILITY: FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY,
  FACS_KNOWLEDGE_GET_PROVENANCE_SUMMARY: FACS_KNOWLEDGE_CHANNELS.GET_PROVENANCE_SUMMARY,

  // World Map V2 production host
  ...WORLD_MAP_V2_CHANNELS,

  // M18 Film Production (DP Lock & Dailies)
  ...FILM_PRODUCTION_CHANNELS,
} as const;

/** Union type of all allowed IPC channel names */
export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

/**
 * Check if a channel name is in the whitelist.
 * Use this in both Main (ipcMain.handle) and Preload (ipcRenderer.invoke)
 * to validate channel names before use.
 */
export function isAllowedChannel(channel: string): channel is IpcChannel {
  return Object.values(IPC_CHANNELS).includes(channel as IpcChannel);
}
