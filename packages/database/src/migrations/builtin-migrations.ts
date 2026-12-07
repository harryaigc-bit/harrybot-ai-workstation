/**
 * Builtin Migrations
 *
 * SQL migrations for each database scope.
 * These are embedded in the application and run at startup.
 */

import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
import { M09_PROMPT_WORKSPACE_MIGRATION } from './m09-prompt-workspace-migration';
import { M10_PORTFOLIO_PRODUCTION_MIGRATION } from './m10-portfolio-production-migration';
import { M10_PORTFOLIO_WORKSPACE_MIGRATION } from './m10-portfolio-workspace-migration';
import { M10_PORTFOLIO_CHARACTER_MIGRATION } from './m10-portfolio-character-migration';
import { M10_PORTFOLIO_DIRECTOR_MIGRATION } from './m10-portfolio-director-migration';
import { M10_PORTFOLIO_GENERATION_MIGRATION } from './m10-portfolio-generation-migration';
import { M11_WORKFLOW_MIGRATION } from './m11-workflow-migration';
import { M13_EXECUTION_MIGRATION } from './m13-execution-migration';
import { PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION } from './pre-m14-world-map-integration-migration';
import { PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION } from './pre-m14-terrain-version-snapshot-migration';
import { CR07_WORLD_MAP_SPATIAL_MIGRATION } from './cr07-world-map-spatial-migration';
import { M14_CHARACTER_ACTION_LINK_MIGRATION } from './m14-character-action-link-migration';
import { M14_WORK_LIBRARY_ENTRY_MIGRATION } from './m14-work-library-entry-migration';
import { M15_GEMINI_EXCHANGE_MIGRATION } from './m15-gemini-exchange-migration';
import { M16_CREATIVE_CANDIDATES_MIGRATION } from './m16-creative-candidates-migration';
import { M17_GEMINI_CREATIVE_RUN_MIGRATION } from './m17-gemini-creative-run-migration';
import { M18_FILM_COVERAGE_DAILIES_MIGRATION } from './m18-film-coverage-dailies-migration';
import { M20_ASSEMBLY_CUT_MIGRATION } from './m20-assembly-cut-migration';
import { M14_CHARACTER_COLLECTION_SCOPE_MIGRATION } from './m14-character-collection-scope-migration';
import { M14_CHARACTER_PROFILE_MIGRATION } from './m14-character-profile-migration';
import { PRE_M14_CHARACTER_RELATION_MIGRATION } from './pre-m14-character-relation-migration';
import { PRE_M14_STORY_CAST_MIGRATION } from './pre-m14-story-cast-migration';
import { PRE_M14_WORK_LINK_MIGRATION } from './pre-m14-work-link-migration';
import { PRE_M14_WRITING_DESK_MIGRATION } from './pre-m14-writing-desk-migration';
import { PRE_M14_WORKSPACE_STATE_MIGRATION } from './pre-m14-workspace-state-migration';
import { PRE_M14_LIBRARY_CATALOG_MIGRATION } from './pre-m14-library-catalog-migration';

// ---- AppRegistry Migrations ----

const REGISTRY_MIGRATIONS: MigrationDefinition[] = [
  {
    id: '001',
    description: 'Create t_registered_project and t_app_setting tables',
    scope: DATABASE_SCOPES.APP_REGISTRY,
    up: `
      CREATE TABLE IF NOT EXISTS t_registered_project (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL UNIQUE,
        project_path    TEXT NOT NULL,
        last_seen_at    TEXT NOT NULL,
        last_known_status TEXT NOT NULL DEFAULT 'active',
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_registered_project_path ON t_registered_project(project_path);
      CREATE INDEX IF NOT EXISTS idx_registered_project_deleted ON t_registered_project(deleted_at);

      CREATE TABLE IF NOT EXISTS t_app_setting (
        key       TEXT PRIMARY KEY NOT NULL,
        value     TEXT NOT NULL,
        value_type TEXT NOT NULL DEFAULT 'string',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
    down: `
      DROP TABLE IF EXISTS t_app_setting;
      DROP TABLE IF EXISTS t_registered_project;
    `,
  },
  {
    id: 'm02_ai_provider_model_foundation',
    description:
      'M02 Supplement: Add AIProviderProfile, AIModelProfile, CredentialReference tables to AppRegistry',
    scope: DATABASE_SCOPES.APP_REGISTRY,
    up: `
      -- AI Provider Profile: software-level provider configuration
      -- Survives hrdb restore (not in Global DB / Project DB)
      CREATE TABLE IF NOT EXISTS t_ai_provider_profile (
        id              TEXT PRIMARY KEY NOT NULL,
        provider_type   TEXT NOT NULL,
        name            TEXT NOT NULL UNIQUE,
        display_name    TEXT NOT NULL,
        base_url        TEXT,
        provider_mode   TEXT NOT NULL DEFAULT 'CLOUD',
        enabled         INTEGER NOT NULL DEFAULT 1,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ai_provider_type ON t_ai_provider_profile(provider_type);
      CREATE INDEX IF NOT EXISTS idx_ai_provider_enabled ON t_ai_provider_profile(enabled);
      CREATE INDEX IF NOT EXISTS idx_ai_provider_deleted ON t_ai_provider_profile(deleted_at);

      -- AI Model Profile: model capabilities, parameters, limits
      -- capabilities: JSON array of AIModelCapability strings
      -- parameterSchema: JSON for dynamic UI rendering (M02 does NOT hardcode vendor params)
      CREATE TABLE IF NOT EXISTS t_ai_model_profile (
        id                      TEXT PRIMARY KEY NOT NULL,
        provider_id             TEXT NOT NULL,
        model_id                TEXT NOT NULL,
        display_name            TEXT NOT NULL,
        model_family            TEXT,
        enabled                 INTEGER NOT NULL DEFAULT 1,
        capabilities            TEXT NOT NULL DEFAULT '[]',
        parameter_schema        TEXT,
        limits                  TEXT,
        pricing_metadata        TEXT,
        quality_metadata        TEXT,
        routing_metadata        TEXT,
        context_window          INTEGER,
        max_output_tokens       INTEGER,
        supports_streaming      INTEGER,
        supports_tools          INTEGER,
        supports_structured_output INTEGER,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at              TEXT,
        FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id) ON DELETE CASCADE,
        UNIQUE (provider_id, model_id)
      );
      CREATE INDEX IF NOT EXISTS idx_ai_model_family ON t_ai_model_profile(model_family);
      CREATE INDEX IF NOT EXISTS idx_ai_model_enabled ON t_ai_model_profile(enabled);
      CREATE INDEX IF NOT EXISTS idx_ai_model_deleted ON t_ai_model_profile(deleted_at);

      -- Credential Reference: ONLY stores reference handle to secret
      -- Actual secret lives in OS secure storage (Windows Credential Manager, etc.)
      -- NEVER store API keys or tokens in SQLite
      CREATE TABLE IF NOT EXISTS t_credential_reference (
        id              TEXT PRIMARY KEY NOT NULL,
        provider_id     TEXT NOT NULL,
        credential_type TEXT NOT NULL,
        credential_ref  TEXT NOT NULL,
        status          TEXT NOT NULL DEFAULT 'PENDING',
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_credential_provider ON t_credential_reference(provider_id);
      CREATE INDEX IF NOT EXISTS idx_credential_status ON t_credential_reference(status);
      CREATE INDEX IF NOT EXISTS idx_credential_deleted ON t_credential_reference(deleted_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_credential_reference;
      DROP TABLE IF EXISTS t_ai_model_profile;
      DROP TABLE IF EXISTS t_ai_provider_profile;
    `,
  },
  {
    id: 'm03_registered_project_recent_metadata',
    description:
      'M03 Supplement: Add lastOpenedAt and displayName to RegisteredProject for Recent Projects',
    scope: DATABASE_SCOPES.APP_REGISTRY,
    up: `
      ALTER TABLE t_registered_project ADD COLUMN last_opened_at TEXT;
      ALTER TABLE t_registered_project ADD COLUMN display_name TEXT;
      CREATE INDEX IF NOT EXISTS idx_registered_project_last_opened
        ON t_registered_project(last_opened_at);
    `,
    down: `
      -- SQLite does not support DROP COLUMN before 3.35.0
      -- Down migration is a no-op; the columns remain but are unused.
      -- This is acceptable for an incremental metadata addition.
    `,
  },
];

const GLOBAL_MIGRATIONS: MigrationDefinition[] = [
  {
    id: '001',
    description: 'Create t_schema_version table',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      CREATE TABLE IF NOT EXISTS t_schema_version (
        id           TEXT PRIMARY KEY NOT NULL,
        schema_name  TEXT NOT NULL UNIQUE,
        version      INTEGER NOT NULL,
        applied_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
    down: `
      DROP TABLE IF EXISTS t_schema_version;
    `,
  },
  {
    id: 'm08_global_database_entry',
    description:
      'M08 Location Engine (Global): Create Global Database tables for shared entries, tags, FACS, Expression, Action, Dialogue, Scene Template',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- Database Entry: top-level catalog entry in the Global Database
      -- ====================================================================
      -- Global Database is a shared, project-independent catalog of reusable assets
      -- (e.g., FACS units, expressions, actions, dialogue patterns, scene templates)
      -- Project entities can link to Global DatabaseEntry via ExternalAssetLink
      -- (externalEntityType='DATABASE_ENTRY', externalScope='GLOBAL_DATABASE')
      CREATE TABLE IF NOT EXISTS t_database_entry (
        id                TEXT PRIMARY KEY NOT NULL,
        category          TEXT NOT NULL,
        name              TEXT NOT NULL,
        description       TEXT,
        content_json      TEXT,
        source_type       TEXT,
        source_version    TEXT,
        source_fingerprint TEXT,
        is_built_in       INTEGER NOT NULL DEFAULT 0,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_db_entry_category ON t_database_entry(category);
      CREATE INDEX IF NOT EXISTS idx_db_entry_name ON t_database_entry(name);
      CREATE INDEX IF NOT EXISTS idx_db_entry_built_in ON t_database_entry(is_built_in);
      CREATE INDEX IF NOT EXISTS idx_db_entry_deleted ON t_database_entry(deleted_at);

      -- ====================================================================
      -- Database Entry Tag: flat tagging for catalog entries
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_database_entry_tag (
        id          TEXT PRIMARY KEY NOT NULL,
        entry_id    TEXT NOT NULL,
        tag         TEXT NOT NULL,
        namespace   TEXT NOT NULL DEFAULT 'default',
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_db_entry_tag_entry ON t_database_entry_tag(entry_id);
      CREATE INDEX IF NOT EXISTS idx_db_entry_tag_tag ON t_database_entry_tag(tag);
      CREATE INDEX IF NOT EXISTS idx_db_entry_tag_ns ON t_database_entry_tag(namespace);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_db_entry_tag_unique ON t_database_entry_tag(entry_id, tag, namespace);

      -- ====================================================================
      -- FACS Unit: standardized facial action unit (Ekman FACS)
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_facs_unit (
        id              TEXT PRIMARY KEY NOT NULL,
        au_number       TEXT NOT NULL UNIQUE,
        name            TEXT NOT NULL,
        description     TEXT,
        muscle_group    TEXT,
        content_json    TEXT,
        is_built_in     INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_facs_unit_au ON t_facs_unit(au_number);
      CREATE INDEX IF NOT EXISTS idx_facs_unit_name ON t_facs_unit(name);
      CREATE INDEX IF NOT EXISTS idx_facs_unit_deleted ON t_facs_unit(deleted_at);

      -- ====================================================================
      -- FACS Extension: project-specific or user-defined FACS extensions
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_facs_extension (
        id              TEXT PRIMARY KEY NOT NULL,
        base_au_number  TEXT,
        name            TEXT NOT NULL,
        description     TEXT,
        content_json    TEXT,
        is_built_in     INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_facs_ext_name ON t_facs_extension(name);
      CREATE INDEX IF NOT EXISTS idx_facs_ext_base_au ON t_facs_extension(base_au_number);
      CREATE INDEX IF NOT EXISTS idx_facs_ext_deleted ON t_facs_extension(deleted_at);

      -- ====================================================================
      -- Expression: named facial expression composed of FACS units
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_expression (
        id                    TEXT PRIMARY KEY NOT NULL,
        name                  TEXT NOT NULL,
        description           TEXT,
        category              TEXT,
        facs_composition_json TEXT,
        content_json          TEXT,
        is_built_in           INTEGER NOT NULL DEFAULT 0,
        sort_order            INTEGER NOT NULL DEFAULT 0,
        metadata              TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at            TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_expression_name ON t_expression(name);
      CREATE INDEX IF NOT EXISTS idx_expression_category ON t_expression(category);
      CREATE INDEX IF NOT EXISTS idx_expression_deleted ON t_expression(deleted_at);

      -- ====================================================================
      -- Action: named physical action or gesture
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_action (
        id              TEXT PRIMARY KEY NOT NULL,
        name            TEXT NOT NULL,
        description     TEXT,
        category        TEXT,
        body_region     TEXT,
        content_json    TEXT,
        is_built_in     INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_action_name ON t_action(name);
      CREATE INDEX IF NOT EXISTS idx_action_category ON t_action(category);
      CREATE INDEX IF NOT EXISTS idx_action_body_region ON t_action(body_region);
      CREATE INDEX IF NOT EXISTS idx_action_deleted ON t_action(deleted_at);

      -- ====================================================================
      -- Action Sequence: ordered sequence of Actions
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_action_sequence (
        id              TEXT PRIMARY KEY NOT NULL,
        name            TEXT NOT NULL,
        description     TEXT,
        steps_json      TEXT,
        is_built_in     INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_action_seq_name ON t_action_sequence(name);
      CREATE INDEX IF NOT EXISTS idx_action_seq_deleted ON t_action_sequence(deleted_at);

      -- ====================================================================
      -- Dialogue Case: reusable dialogue pattern or template
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_dialogue_case (
        id              TEXT PRIMARY KEY NOT NULL,
        name            TEXT NOT NULL,
        description     TEXT,
        category        TEXT,
        context_json    TEXT,
        is_built_in     INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_dialogue_case_name ON t_dialogue_case(name);
      CREATE INDEX IF NOT EXISTS idx_dialogue_case_category ON t_dialogue_case(category);
      CREATE INDEX IF NOT EXISTS idx_dialogue_case_deleted ON t_dialogue_case(deleted_at);

      -- ====================================================================
      -- Dialogue Turn: a single turn within a DialogueCase
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_dialogue_turn (
        id                TEXT PRIMARY KEY NOT NULL,
        dialogue_case_id  TEXT NOT NULL,
        speaker_role      TEXT NOT NULL,
        content           TEXT NOT NULL,
        stage_direction   TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (dialogue_case_id) REFERENCES t_dialogue_case(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_dialogue_turn_case ON t_dialogue_turn(dialogue_case_id);
      CREATE INDEX IF NOT EXISTS idx_dialogue_turn_sort ON t_dialogue_turn(dialogue_case_id, sort_order);

      -- ====================================================================
      -- Global Scene Template: reusable scene template
      -- ====================================================================
      CREATE TABLE IF NOT EXISTS t_global_scene_template (
        id                    TEXT PRIMARY KEY NOT NULL,
        name                  TEXT NOT NULL,
        description           TEXT,
        location_hint         TEXT,
        time_of_day           TEXT,
        scene_structure_json  TEXT,
        is_built_in           INTEGER NOT NULL DEFAULT 0,
        sort_order            INTEGER NOT NULL DEFAULT 0,
        metadata              TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at            TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_global_scene_tpl_name ON t_global_scene_template(name);
      CREATE INDEX IF NOT EXISTS idx_global_scene_tpl_deleted ON t_global_scene_template(deleted_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_global_scene_template;
      DROP TABLE IF EXISTS t_dialogue_turn;
      DROP TABLE IF EXISTS t_dialogue_case;
      DROP TABLE IF EXISTS t_action_sequence;
      DROP TABLE IF EXISTS t_action;
      DROP TABLE IF EXISTS t_expression;
      DROP TABLE IF EXISTS t_facs_extension;
      DROP TABLE IF EXISTS t_facs_unit;
      DROP TABLE IF EXISTS t_database_entry_tag;
      DROP TABLE IF EXISTS t_database_entry;
    `,
  },
  {
    id: 'm08b_global_source_identity_version',
    description:
      'M08-A07 Version/Source/Compare: Add source_identity column to t_database_entry, create t_database_entry_version table',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A07-01: Source Identity column on t_database_entry
      -- ====================================================================
      -- source_identity is the provenance category: OFFICIAL, USER_CREATED, IMPORTED, USER_FORK
      -- Default 'USER_CREATED' for existing rows (backwards compatible)
      ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED';

      -- Index for filtering by source identity
      CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity);

      -- ====================================================================
      -- M08-A07-02: Database Entry Version table
      -- ====================================================================
      -- Immutable version snapshots for each DatabaseEntry modification.
      -- Each update creates a new version row; versions are never overwritten.
      CREATE TABLE IF NOT EXISTS t_database_entry_version (
        id                TEXT PRIMARY KEY NOT NULL,
        entry_id          TEXT NOT NULL,
        version_number    INTEGER NOT NULL,
        checksum          TEXT NOT NULL,
        source_version    TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        created_by        TEXT,
        source            TEXT,
        metadata          TEXT,
        FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_db_entry_version_entry ON t_database_entry_version(entry_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_db_entry_version_entry_num ON t_database_entry_version(entry_id, version_number);
      CREATE INDEX IF NOT EXISTS idx_db_entry_version_checksum ON t_database_entry_version(checksum);
    `,
    down: `
      DROP TABLE IF EXISTS t_database_entry_version;
      -- SQLite does not support DROP COLUMN before 3.35.0
      -- source_identity column will remain but is harmless
    `,
  },
  {
    id: 'm08a09_facs_canonical_fields',
    description:
      'M08-A09: Add canonical FACS Standard fields to t_facs_unit in Global DB. Canonical FACS (is_built_in=1) is read-only — users cannot override official AU definitions.',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A09: FACS Canonical Standard Fields
      -- ====================================================================
      -- Adds canonical fields to t_facs_unit for the FACS Standard:
      --   laterality: which side of the face (left|right|bilateral|unilateral)
      --   facial_region: anatomical region (upper|lower|midface|neck)
      --   intensity_definition: JSON defining intensity levels (A-E trace)
      --   combination_rule: JSON defining combination rules with other AUs
      --   conflict_incompatibility: JSON defining conflicts/incompatibilities
      --   notes: Additional scholarly notes
      --   source_metadata: FACS manual reference, edition, page, etc.
      -- ====================================================================

      ALTER TABLE t_facs_unit ADD COLUMN laterality TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN facial_region TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN intensity_definition TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN combination_rule TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN conflict_incompatibility TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN notes TEXT;
      ALTER TABLE t_facs_unit ADD COLUMN source_metadata TEXT;

      CREATE INDEX IF NOT EXISTS idx_facs_unit_laterality ON t_facs_unit(laterality);
      CREATE INDEX IF NOT EXISTS idx_facs_unit_facial_region ON t_facs_unit(facial_region);
    `,
    down: `
      -- SQLite does not support DROP COLUMN in ALTER TABLE before 3.35.0
      -- For rollback, we would need to recreate the table without the new columns
      -- This is intentionally left as a no-op for safety
    `,
  },
  {
    id: 'm08a10_facs_extension_set',
    description:
      'M08-A10: Create t_facs_extension_set and t_facs_extension_item tables in Global DB for User FACS Extension Sets (delta/override layer over Canonical FACS).',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A10: FACS Extension Set & Extension Item
      -- ====================================================================
      -- Extension Set: a named collection of user FACS overrides/customs.
      --   At most one set can be is_default=1 at a time.
      --   Status: ACTIVE | ARCHIVED. Archived sets cannot be default.
      --
      -- Extension Item: a single OVERRIDE or CUSTOM entry within a set.
      --   OVERRIDE: base_au_number references a Canonical FACS AU.
      --     Only overridden fields are stored; others inherit from Canonical.
      --   CUSTOM: base_au_number is null, custom_au_number identifies the AU.
      --     User-defined extension, NOT a Canonical FACS AU.
      --
      -- Key constraints:
      --   No Canonical FACS mutation — all user data goes to Extension tables
      --   No full Canonical copy — only deltas stored
      --   FK only within same Global DB (no cross-DB FK)
      -- ====================================================================

      CREATE TABLE IF NOT EXISTS t_facs_extension_set (
        id              TEXT PRIMARY KEY NOT NULL,
        name            TEXT NOT NULL UNIQUE,
        description     TEXT,
        is_default      INTEGER NOT NULL DEFAULT 0,
        status          TEXT NOT NULL DEFAULT 'ACTIVE',
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        archived_at     TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ext_set_name ON t_facs_extension_set(name);
      CREATE INDEX IF NOT EXISTS idx_ext_set_default ON t_facs_extension_set(is_default);
      CREATE INDEX IF NOT EXISTS idx_ext_set_status ON t_facs_extension_set(status);

      CREATE TABLE IF NOT EXISTS t_facs_extension_item (
        id                  TEXT PRIMARY KEY NOT NULL,
        extension_set_id    TEXT NOT NULL,
        mode                TEXT NOT NULL,
        base_au_number      TEXT,
        custom_au_number    TEXT,
        name                TEXT,
        laterality          TEXT,
        facial_region       TEXT,
        intensity_definition TEXT,
        muscle_description  TEXT,
        visible_description TEXT,
        combination_rule    TEXT,
        conflict_incompatibility TEXT,
        notes               TEXT,
        source_metadata     TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (extension_set_id) REFERENCES t_facs_extension_set(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_ext_item_set ON t_facs_extension_item(extension_set_id);
      CREATE INDEX IF NOT EXISTS idx_ext_item_base_au ON t_facs_extension_item(base_au_number);
      CREATE INDEX IF NOT EXISTS idx_ext_item_mode ON t_facs_extension_item(mode);
      CREATE INDEX IF NOT EXISTS idx_ext_item_custom_au ON t_facs_extension_item(custom_au_number);
    `,
    down: `
      DROP TABLE IF EXISTS t_facs_extension_item;
      DROP TABLE IF EXISTS t_facs_extension_set;
    `,
  },
  {
    id: 'm08a11_expression_domain',
    description:
      'M08-A11: Expression Domain — ALTER t_expression with mode/extensionSetId/gaze/blink/lips/jaw/context fields; CREATE t_expression_au, t_expression_phase, t_expression_phase_au, t_expression_asset_reference.',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A11: Expression Domain Enhancement
      -- ====================================================================
      -- 1. ALTER t_expression: add professional performance fields
      -- 2. CREATE t_expression_au: structured AU composition
      -- 3. CREATE t_expression_phase: DYNAMIC expression phases
      -- 4. CREATE t_expression_phase_au: phase-level AU overrides
      -- 5. CREATE t_expression_asset_reference: M04 Asset links
      --
      -- Key constraints:
      --   Expression does NOT copy Canonical FACS or Extension Set data
      --   AU Composition is structured (not JSON string)
      --   Phase order is fixed: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3)
      --   Intensity is normalized 0.0–1.0
      --   FK only within same Global DB (no cross-DB FK)
      -- ====================================================================

      -- 1. ALTER t_expression: add M08-A11 columns
      ALTER TABLE t_expression ADD COLUMN entry_id TEXT;
      ALTER TABLE t_expression ADD COLUMN mode TEXT NOT NULL DEFAULT 'STATIC';
      ALTER TABLE t_expression ADD COLUMN extension_set_id TEXT;
      ALTER TABLE t_expression ADD COLUMN facial_region TEXT;
      ALTER TABLE t_expression ADD COLUMN gaze_direction TEXT;
      ALTER TABLE t_expression ADD COLUMN gaze_intensity REAL;
      ALTER TABLE t_expression ADD COLUMN gaze_notes TEXT;
      ALTER TABLE t_expression ADD COLUMN blink_mode TEXT;
      ALTER TABLE t_expression ADD COLUMN blink_rate REAL;
      ALTER TABLE t_expression ADD COLUMN blink_notes TEXT;
      ALTER TABLE t_expression ADD COLUMN lips_state TEXT;
      ALTER TABLE t_expression ADD COLUMN lips_intensity REAL;
      ALTER TABLE t_expression ADD COLUMN lips_notes TEXT;
      ALTER TABLE t_expression ADD COLUMN jaw_state TEXT;
      ALTER TABLE t_expression ADD COLUMN jaw_intensity REAL;
      ALTER TABLE t_expression ADD COLUMN jaw_notes TEXT;
      ALTER TABLE t_expression ADD COLUMN emotion_context TEXT;
      ALTER TABLE t_expression ADD COLUMN narrative_context TEXT;
      ALTER TABLE t_expression ADD COLUMN performance_description TEXT;
      ALTER TABLE t_expression ADD COLUMN prompt_description TEXT;

      CREATE INDEX IF NOT EXISTS idx_expression_entry ON t_expression(entry_id);
      CREATE INDEX IF NOT EXISTS idx_expression_mode ON t_expression(mode);
      CREATE INDEX IF NOT EXISTS idx_expression_ext_set ON t_expression(extension_set_id);

      -- 2. CREATE t_expression_au: structured AU composition
      CREATE TABLE IF NOT EXISTS t_expression_au (
        id              TEXT PRIMARY KEY NOT NULL,
        expression_id   TEXT NOT NULL,
        au_number       TEXT NOT NULL,
        intensity       REAL NOT NULL DEFAULT 0.5,
        laterality_override TEXT,
        weight          REAL,
        notes           TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (expression_id) REFERENCES t_expression(id) ON DELETE CASCADE,
        UNIQUE(expression_id, au_number)
      );
      CREATE INDEX IF NOT EXISTS idx_expr_au_expression ON t_expression_au(expression_id);
      CREATE INDEX IF NOT EXISTS idx_expr_au_number ON t_expression_au(au_number);

      -- 3. CREATE t_expression_phase: DYNAMIC expression phases
      CREATE TABLE IF NOT EXISTS t_expression_phase (
        id                      TEXT PRIMARY KEY NOT NULL,
        expression_id           TEXT NOT NULL,
        phase_type              TEXT NOT NULL,
        order_index             INTEGER NOT NULL,
        duration                REAL,
        gaze_direction_override TEXT,
        gaze_intensity_override REAL,
        blink_mode_override     TEXT,
        blink_rate_override     REAL,
        lips_state_override     TEXT,
        lips_intensity_override REAL,
        jaw_state_override      TEXT,
        jaw_intensity_override  REAL,
        performance_note        TEXT,
        metadata                TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (expression_id) REFERENCES t_expression(id) ON DELETE CASCADE,
        UNIQUE(expression_id, phase_type)
      );
      CREATE INDEX IF NOT EXISTS idx_expr_phase_expression ON t_expression_phase(expression_id);
      CREATE INDEX IF NOT EXISTS idx_expr_phase_type ON t_expression_phase(phase_type);

      -- 4. CREATE t_expression_phase_au: phase-level AU overrides
      CREATE TABLE IF NOT EXISTS t_expression_phase_au (
        id                  TEXT PRIMARY KEY NOT NULL,
        phase_id            TEXT NOT NULL,
        au_number           TEXT NOT NULL,
        intensity           REAL NOT NULL DEFAULT 0.5,
        laterality_override TEXT,
        weight              REAL,
        notes               TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (phase_id) REFERENCES t_expression_phase(id) ON DELETE CASCADE,
        UNIQUE(phase_id, au_number)
      );
      CREATE INDEX IF NOT EXISTS idx_expr_phase_au_phase ON t_expression_phase_au(phase_id);
      CREATE INDEX IF NOT EXISTS idx_expr_phase_au_number ON t_expression_phase_au(au_number);

      -- 5. CREATE t_expression_asset_reference: M04 Asset links
      CREATE TABLE IF NOT EXISTS t_expression_asset_reference (
        id              TEXT PRIMARY KEY NOT NULL,
        expression_id   TEXT NOT NULL,
        asset_id        TEXT NOT NULL,
        role            TEXT NOT NULL,
        notes           TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (expression_id) REFERENCES t_expression(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_expr_asset_expression ON t_expression_asset_reference(expression_id);
      CREATE INDEX IF NOT EXISTS idx_expr_asset_id ON t_expression_asset_reference(asset_id);
      CREATE INDEX IF NOT EXISTS idx_expr_asset_role ON t_expression_asset_reference(role);
    `,
    down: `
      DROP TABLE IF EXISTS t_expression_asset_reference;
      DROP TABLE IF EXISTS t_expression_phase_au;
      DROP TABLE IF EXISTS t_expression_phase;
      DROP TABLE IF EXISTS t_expression_au;
      -- ALTER TABLE columns cannot be dropped in SQLite; for full rollback, recreate table
    `,
  },
  {
    id: 'm08a12_character_expression_sync',
    description:
      'M08-A12: Character Expression Sync — CREATE t_character_expression_reference for Character↔Expression reference relationship with role, priority, default flag.',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A12: Character Expression Sync
      -- ====================================================================
      -- New table: t_character_expression_reference
      -- Join table linking Character to Expression with role, priority, default flag.
      -- Key constraints:
      --   No cross-DB FK — characterId/expressionId are soft references
      --   UNIQUE(characterId, expressionId) — one reference per pair
      --   Only one DEFAULT reference per character
      -- ====================================================================

      CREATE TABLE IF NOT EXISTS t_character_expression_reference (
        id              TEXT PRIMARY KEY NOT NULL,
        character_id    TEXT NOT NULL,
        expression_id   TEXT NOT NULL,
        reference_role  TEXT NOT NULL DEFAULT 'CUSTOM',
        is_default      INTEGER NOT NULL DEFAULT 0,
        priority        INTEGER NOT NULL DEFAULT 0,
        notes           TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(character_id, expression_id)
      );
      CREATE INDEX IF NOT EXISTS idx_char_expr_ref_character ON t_character_expression_reference(character_id);
      CREATE INDEX IF NOT EXISTS idx_char_expr_ref_expression ON t_character_expression_reference(expression_id);
      CREATE INDEX IF NOT EXISTS idx_char_expr_ref_role ON t_character_expression_reference(reference_role);
      CREATE INDEX IF NOT EXISTS idx_char_expr_ref_default ON t_character_expression_reference(is_default);
    `,
    down: `
      DROP TABLE IF EXISTS t_character_expression_reference;
    `,
  },
  {
    id: 'm08a12_p0_character_expression_snapshot',
    description:
      'M08-A12 P0: Explicit Sync / Snapshot — ALTER t_character_expression_reference ADD sync_state; CREATE t_character_expression_snapshot for frozen Expression state per Character binding.',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A12 P0: Character Expression Snapshot
      -- ====================================================================
      -- 1. ALTER t_character_expression_reference: add sync_state column
      -- 2. CREATE t_character_expression_snapshot: frozen resolved state
      --
      -- Key constraints:
      --   Character uses SNAPSHOT data, NOT live Expression
      --   Expression source update does NOT change Character's resolved performance
      --   syncState: CURRENT | UPDATE_AVAILABLE | SOURCE_MISSING | ARCHIVED | DISCONNECTED
      --   User must explicitly sync to update snapshot
      --   SOURCE_MISSING: snapshot still usable even if source Expression is gone
      -- ====================================================================

      -- 1. ALTER t_character_expression_reference: add sync_state
      ALTER TABLE t_character_expression_reference ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'CURRENT';
      CREATE INDEX IF NOT EXISTS idx_char_expr_ref_sync_state ON t_character_expression_reference(sync_state);

      -- 2. CREATE t_character_expression_snapshot
      CREATE TABLE IF NOT EXISTS t_character_expression_snapshot (
        id                TEXT PRIMARY KEY NOT NULL,
        reference_id      TEXT NOT NULL,
        character_id      TEXT NOT NULL,
        expression_id     TEXT NOT NULL,
        source_version_id TEXT,
        source_checksum   TEXT NOT NULL,
        snapshot_checksum TEXT NOT NULL,
        snapshot_payload  TEXT NOT NULL,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (reference_id) REFERENCES t_character_expression_reference(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_char_expr_snap_reference ON t_character_expression_snapshot(reference_id);
      CREATE INDEX IF NOT EXISTS idx_char_expr_snap_character ON t_character_expression_snapshot(character_id);
      CREATE INDEX IF NOT EXISTS idx_char_expr_snap_expression ON t_character_expression_snapshot(expression_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_character_expression_snapshot;
      -- ALTER TABLE columns cannot be dropped in SQLite; for full rollback, recreate table
    `,
  },
  {
    id: 'm08a13_action_core',
    description:
      'M08-A13: Action Core — ALTER t_action ADD entry_id, mode, body_parts, emotion_context, prompt_description; CREATE t_action_asset_reference for Action→Asset links; CREATE t_action_body_part for structured body region set.',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A13: Action Core
      -- ====================================================================
      -- 1. ALTER t_action: add A13 professional fields
      -- 2. CREATE t_action_asset_reference: Action → M04 Asset link
      -- 3. CREATE t_action_body_part: structured body region set (join table)
      --
      -- Key constraints:
      --   Action uses DatabaseEntry(ACTION) for version/tag/category
      --   entryId links Action to its DatabaseEntry parent
      --   mode: SINGLE | SEQUENCE (A13 only defines identity, A14 adds sequence detail)
      --   bodyParts: structured set via join table (not free text, not JSON blob)
      --   emotionContext: structured string / extensible DTO (not closed enum)
      --   promptDescription: model-friendly description for M09 Prompt Engine
      --   Action does NOT contain Character.id
      --   Reference media uses M04 Asset Engine (no SQLite BLOB)
      -- ====================================================================

      -- 1. ALTER t_action: add A13 fields
      ALTER TABLE t_action ADD COLUMN entry_id TEXT;
      ALTER TABLE t_action ADD COLUMN mode TEXT NOT NULL DEFAULT 'SINGLE';
      -- DEPRECATED: body_parts column retained for migration compat only.
      -- Business truth is in t_action_body_part join table (single source of truth).
      -- Do NOT read/write this column as business data.
      ALTER TABLE t_action ADD COLUMN body_parts TEXT;
      ALTER TABLE t_action ADD COLUMN emotion_context TEXT;
      ALTER TABLE t_action ADD COLUMN prompt_description TEXT;

      CREATE INDEX IF NOT EXISTS idx_action_entry_id ON t_action(entry_id);
      CREATE INDEX IF NOT EXISTS idx_action_mode ON t_action(mode);

      -- 2. CREATE t_action_asset_reference
      CREATE TABLE IF NOT EXISTS t_action_asset_reference (
        id          TEXT PRIMARY KEY NOT NULL,
        action_id   TEXT NOT NULL,
        asset_id    TEXT NOT NULL,
        role        TEXT NOT NULL,
        notes       TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (action_id) REFERENCES t_action(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_action_asset_ref_action ON t_action_asset_reference(action_id);
      CREATE INDEX IF NOT EXISTS idx_action_asset_ref_asset ON t_action_asset_reference(asset_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_action_asset_ref_unique ON t_action_asset_reference(action_id, asset_id, role);

      -- 3. CREATE t_action_body_part (structured body region join table)
      CREATE TABLE IF NOT EXISTS t_action_body_part (
        id          TEXT PRIMARY KEY NOT NULL,
        action_id   TEXT NOT NULL,
        body_part   TEXT NOT NULL,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (action_id) REFERENCES t_action(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_action_body_part_action ON t_action_body_part(action_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_action_body_part_unique ON t_action_body_part(action_id, body_part);
    `,
    down: `
      DROP TABLE IF EXISTS t_action_body_part;
      DROP TABLE IF EXISTS t_action_asset_reference;
      -- ALTER TABLE columns cannot be dropped in SQLite; for full rollback, recreate table
    `,
  },
  {
    id: 'm08a14_action_sequence_participants',
    description:
      'M08-A14: ActionSequence / Participants — CREATE t_action_sequence (1:0..1 with SEQUENCE Action), t_action_participant_slot, t_action_participant_track, t_action_phase, t_action_track_phase, t_action_phase_asset_range',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A14: ActionSequence / Participants
      -- ====================================================================
      -- 1. CREATE t_action_sequence: 1:0..1 with SEQUENCE Action
      -- 2. CREATE t_action_participant_slot: N participants per sequence
      -- 3. CREATE t_action_participant_track: 1:1 track per participant
      -- 4. CREATE t_action_phase: time segments on shared timeline
      -- 5. CREATE t_action_track_phase: per-participant per-phase data
      -- 6. CREATE t_action_phase_asset_range: phase → source video time range
      --
      -- Key constraints:
      --   ActionSequence.actionId is UNIQUE (1:0..1 with Action)
      --   Only SEQUENCE Action can own ActionSequence
      --   All times in milliseconds (non-negative integers)
      --   participant slotId is stable identity within sequence
      --   Global tables do NOT contain Character.id
      --   ActionPhase V1: no time overlap
      -- ====================================================================

      -- 1. CREATE t_action_sequence
      -- Drop old t_action_sequence from initial migration (schema changed: added action_id, removed name/steps_json)
      DROP TABLE IF EXISTS t_action_sequence;
      CREATE TABLE t_action_sequence (
        id          TEXT PRIMARY KEY NOT NULL,
        action_id   TEXT NOT NULL UNIQUE,
        duration    INTEGER NOT NULL DEFAULT 0,
        timeline_unit TEXT NOT NULL DEFAULT 'MILLISECONDS',
        description TEXT,
        metadata    TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at  TEXT,
        FOREIGN KEY (action_id) REFERENCES t_action(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_action_sequence_action ON t_action_sequence(action_id);

      -- 2. CREATE t_action_participant_slot
      CREATE TABLE IF NOT EXISTS t_action_participant_slot (
        id          TEXT PRIMARY KEY NOT NULL,
        sequence_id TEXT NOT NULL,
        slot_id     TEXT NOT NULL,
        label       TEXT NOT NULL,
        role        TEXT NOT NULL,
        description TEXT,
        order_index INTEGER NOT NULL DEFAULT 0,
        metadata    TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_participant_slot_sequence ON t_action_participant_slot(sequence_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_slot_unique ON t_action_participant_slot(sequence_id, slot_id);

      -- 3. CREATE t_action_participant_track
      CREATE TABLE IF NOT EXISTS t_action_participant_track (
        id          TEXT PRIMARY KEY NOT NULL,
        sequence_id TEXT NOT NULL,
        slot_id     TEXT NOT NULL,
        name        TEXT,
        description TEXT,
        order_index INTEGER NOT NULL DEFAULT 0,
        metadata    TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE,
        FOREIGN KEY (sequence_id, slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_participant_track_sequence ON t_action_participant_track(sequence_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_track_slot ON t_action_participant_track(sequence_id, slot_id);

      -- 4. CREATE t_action_phase
      CREATE TABLE IF NOT EXISTS t_action_phase (
        id          TEXT PRIMARY KEY NOT NULL,
        sequence_id TEXT NOT NULL,
        name        TEXT NOT NULL,
        description TEXT,
        order_index INTEGER NOT NULL,
        start_time  INTEGER NOT NULL DEFAULT 0,
        end_time    INTEGER NOT NULL DEFAULT 0,
        phase_type  TEXT,
        metadata    TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_action_phase_sequence ON t_action_phase(sequence_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_action_phase_order ON t_action_phase(sequence_id, order_index);

      -- 5. CREATE t_action_track_phase
      CREATE TABLE IF NOT EXISTS t_action_track_phase (
        id          TEXT PRIMARY KEY NOT NULL,
        track_id    TEXT NOT NULL,
        phase_id    TEXT NOT NULL,
        action_description TEXT,
        pose        TEXT,
        movement    TEXT,
        intensity   REAL,
        notes       TEXT,
        metadata    TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (track_id) REFERENCES t_action_participant_track(id) ON DELETE CASCADE,
        FOREIGN KEY (phase_id) REFERENCES t_action_phase(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_track_phase_track ON t_action_track_phase(track_id);
      CREATE INDEX IF NOT EXISTS idx_track_phase_phase ON t_action_track_phase(phase_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_track_phase_unique ON t_action_track_phase(track_id, phase_id);

      -- 6. CREATE t_action_phase_asset_range
      CREATE TABLE IF NOT EXISTS t_action_phase_asset_range (
        id                  TEXT PRIMARY KEY NOT NULL,
        phase_id            TEXT NOT NULL,
        asset_reference_id  TEXT NOT NULL,
        source_start_time   INTEGER NOT NULL DEFAULT 0,
        source_end_time     INTEGER NOT NULL DEFAULT 0,
        notes               TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (phase_id) REFERENCES t_action_phase(id) ON DELETE CASCADE,
        FOREIGN KEY (asset_reference_id) REFERENCES t_action_asset_reference(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_phase_asset_range_phase ON t_action_phase_asset_range(phase_id);
      CREATE INDEX IF NOT EXISTS idx_phase_asset_range_asset ON t_action_phase_asset_range(asset_reference_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_action_phase_asset_range;
      DROP TABLE IF EXISTS t_action_track_phase;
      DROP TABLE IF EXISTS t_action_phase;
      DROP TABLE IF EXISTS t_action_participant_track;
      DROP TABLE IF EXISTS t_action_participant_slot;
      DROP TABLE IF EXISTS t_action_sequence;
    `,
  },
  {
    id: 'm08a15_action_interaction',
    description:
      'M08-A15: ActionInteractionPoint — CREATE t_action_interaction_point (structured interactions between participants on shared timeline)',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A15: ActionInteractionPoint
      -- ====================================================================
      -- Structured interaction between two participants on shared timeline.
      --
      -- Key constraints:
      --   source_slot_id != target_slot_id (no self-interaction)
      --   Both slots must belong to the same ActionSequence (app-level)
      --   0 <= time <= ActionSequence.duration (app-level)
      --   distance >= 0 (null = unspecified)
      --   target_body_part must be valid ActionBodyPart (app-level)
      --   No Character.id in any A15 table
      -- ====================================================================

      CREATE TABLE IF NOT EXISTS t_action_interaction_point (
        id                TEXT PRIMARY KEY NOT NULL,
        sequence_id       TEXT NOT NULL,
        source_slot_id    TEXT NOT NULL,
        target_slot_id    TEXT NOT NULL,
        interaction_type  TEXT NOT NULL,
        time              INTEGER NOT NULL DEFAULT 0,
        target_body_part  TEXT,
        distance          REAL,
        facing            TEXT,
        relative_position TEXT,
        notes             TEXT,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE,
        FOREIGN KEY (sequence_id, source_slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE,
        FOREIGN KEY (sequence_id, target_slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_interaction_sequence ON t_action_interaction_point(sequence_id);
      CREATE INDEX IF NOT EXISTS idx_interaction_source_slot ON t_action_interaction_point(sequence_id, source_slot_id);
      CREATE INDEX IF NOT EXISTS idx_interaction_target_slot ON t_action_interaction_point(sequence_id, target_slot_id);
      CREATE INDEX IF NOT EXISTS idx_interaction_time ON t_action_interaction_point(sequence_id, time);
    `,
    down: `
      DROP TABLE IF EXISTS t_action_interaction_point;
    `,
  },
  {
    id: 'm08a16_dialogue_case_turn',
    description:
      'M08-A16: DialogueCase/Turn — Add participant slots, performance fields, response chains, and asset/expression refs',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- ====================================================================
      -- M08-A16: DialogueCase / DialogueTurn Enhancement
      -- ====================================================================
      -- 1. ALTER t_dialogue_case: add A16 domain fields
      -- 2. ALTER t_dialogue_turn: add performance, response, ref fields
      -- 3. CREATE t_dialogue_participant_slot
      -- 4. Add necessary indexes
      -- ====================================================================

      -- 1. ALTER t_dialogue_case: add A16 domain fields
      ALTER TABLE t_dialogue_case ADD COLUMN entry_id TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN source_type TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN scene_context TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN dramatic_goal TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN conflict TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN overall_rhythm TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN emotional_arc TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN dialogue_strategy TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN performance_analysis TEXT;
      ALTER TABLE t_dialogue_case ADD COLUMN prompt_analysis TEXT;

      -- 2. ALTER t_dialogue_turn: add A16 fields
      -- Replace speaker_role with speaker_slot_id (nullable for migration)
      ALTER TABLE t_dialogue_turn ADD COLUMN turn_index INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE t_dialogue_turn ADD COLUMN speaker_slot_id TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN speech_speed REAL;
      ALTER TABLE t_dialogue_turn ADD COLUMN pause_duration REAL;
      ALTER TABLE t_dialogue_turn ADD COLUMN emphasis TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN tone TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN subtext TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN intention TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN response_to_turn_id TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN action_ref TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN expression_ref TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN gaze TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN breath TEXT;
      ALTER TABLE t_dialogue_turn ADD COLUMN performance_note TEXT;

      -- 3. CREATE t_dialogue_participant_slot
      CREATE TABLE IF NOT EXISTS t_dialogue_participant_slot (
        id                TEXT PRIMARY KEY NOT NULL,
        dialogue_case_id  TEXT NOT NULL,
        slot_id           TEXT NOT NULL,
        label             TEXT NOT NULL,
        role              TEXT NOT NULL,
        description       TEXT,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (dialogue_case_id) REFERENCES t_dialogue_case(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_dialogue_participant_case ON t_dialogue_participant_slot(dialogue_case_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_dialogue_participant_unique ON t_dialogue_participant_slot(dialogue_case_id, slot_id);

      -- 4. Add indexes for new turn fields
      CREATE UNIQUE INDEX IF NOT EXISTS idx_dialogue_case_entry ON t_dialogue_case(entry_id);
      CREATE INDEX IF NOT EXISTS idx_dialogue_turn_speaker_slot ON t_dialogue_turn(dialogue_case_id, speaker_slot_id);
      CREATE INDEX IF NOT EXISTS idx_dialogue_turn_index ON t_dialogue_turn(dialogue_case_id, turn_index);
      CREATE INDEX IF NOT EXISTS idx_dialogue_turn_response ON t_dialogue_turn(response_to_turn_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_dialogue_participant_slot;
      DROP INDEX IF EXISTS idx_dialogue_case_entry;
      DROP INDEX IF EXISTS idx_dialogue_turn_response;
      DROP INDEX IF EXISTS idx_dialogue_turn_index;
      DROP INDEX IF EXISTS idx_dialogue_turn_speaker_slot;
      -- Note: SQLite does not support DROP COLUMN, ALTER columns remain
    `,
  },
  {
    id: 'm08a_a25_scene_template_upgrade',
    description: 'M08-A25: Upgrade t_global_scene_template; create template sub-tables',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- A25-01: Upgrade t_global_scene_template
      -- A25-00: Add entry_type column to t_database_entry (domain type discriminator)
      ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT;
      UPDATE t_database_entry SET entry_type = category WHERE entry_type IS NULL;
      CREATE INDEX IF NOT EXISTS idx_db_entry_entry_type ON t_database_entry(entry_type);

      -- A25-01: Upgrade t_global_scene_template
      ALTER TABLE t_global_scene_template ADD COLUMN entry_id TEXT;
      ALTER TABLE t_global_scene_template ADD COLUMN architecture TEXT;
      ALTER TABLE t_global_scene_template ADD COLUMN spatial_structure_json TEXT;
      ALTER TABLE t_global_scene_template ADD COLUMN base_environment_json TEXT;
      ALTER TABLE t_global_scene_template ADD COLUMN visual_traits_json TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_global_scene_tpl_entry ON t_global_scene_template(entry_id);
      CREATE INDEX IF NOT EXISTS idx_global_scene_tpl_arch ON t_global_scene_template(architecture);
      
      -- A25-02: t_template_spatial_anchor
      CREATE TABLE IF NOT EXISTS t_template_spatial_anchor (
        id TEXT PRIMARY KEY NOT NULL,
        template_id TEXT NOT NULL,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        position_x REAL, position_y REAL, position_z REAL,
        facing_yaw REAL, facing_pitch REAL, facing_roll REAL,
        dimensions_w REAL, dimensions_h REAL, dimensions_d REAL,
        fixed INTEGER NOT NULL DEFAULT 0,
        asset_ref TEXT, description TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (template_id) REFERENCES t_global_scene_template(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tsa_template ON t_template_spatial_anchor(template_id);
      CREATE INDEX IF NOT EXISTS idx_tsa_type ON t_template_spatial_anchor(template_id, type);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tsa_name ON t_template_spatial_anchor(template_id, name);
      
      -- A25-03: t_template_blocking_preset
      CREATE TABLE IF NOT EXISTS t_template_blocking_preset (
        id TEXT PRIMARY KEY NOT NULL,
        template_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (template_id) REFERENCES t_global_scene_template(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tbp_template ON t_template_blocking_preset(template_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tbp_name ON t_template_blocking_preset(template_id, name);
      
      -- A25-04: t_template_participant_slot
      CREATE TABLE IF NOT EXISTS t_template_participant_slot (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        label TEXT NOT NULL,
        role TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tps_preset ON t_template_participant_slot(preset_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tps_slot ON t_template_participant_slot(preset_id, slot_id);
      
      -- A25-05: t_template_actor_mark
      CREATE TABLE IF NOT EXISTS t_template_actor_mark (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        position_x REAL, position_y REAL, position_z REAL,
        facing_yaw REAL, facing_pitch REAL, facing_roll REAL,
        hold TEXT, time REAL, notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tam_preset ON t_template_actor_mark(preset_id);
      CREATE INDEX IF NOT EXISTS idx_tam_slot ON t_template_actor_mark(preset_id, slot_id);
      
      -- A25-06: t_template_movement_path
      CREATE TABLE IF NOT EXISTS t_template_movement_path (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        ordered_points_json TEXT NOT NULL,
        direction TEXT, start_time REAL, end_time REAL, speed REAL, notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tmp_preset ON t_template_movement_path(preset_id);
      CREATE INDEX IF NOT EXISTS idx_tmp_slot ON t_template_movement_path(preset_id, slot_id);
      
      -- A25-07: t_template_action_axis
      CREATE TABLE IF NOT EXISTS t_template_action_axis (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        start_x REAL NOT NULL, start_y REAL NOT NULL, start_z REAL,
        end_x REAL NOT NULL, end_y REAL NOT NULL, end_z REAL,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tax_preset ON t_template_action_axis(preset_id);
      
      -- A25-08: t_template_camera_setup
      CREATE TABLE IF NOT EXISTS t_template_camera_setup (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        camera_slot TEXT NOT NULL,
        position_x REAL, position_y REAL, position_z REAL,
        facing_yaw REAL, facing_pitch REAL, facing_roll REAL,
        target_position_json TEXT, shot_size TEXT, lens_ref TEXT, movement TEXT, notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tcs_preset ON t_template_camera_setup(preset_id);
      CREATE INDEX IF NOT EXISTS idx_tcs_slot ON t_template_camera_setup(preset_id, camera_slot);
      
      -- A25-09: t_template_interaction_point
      CREATE TABLE IF NOT EXISTS t_template_interaction_point (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        position_x REAL, position_y REAL, position_z REAL,
        participant_slot_ids_json TEXT NOT NULL,
        type TEXT, notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tip_preset ON t_template_interaction_point(preset_id);
      
      -- A25-10: t_template_impact_point
      CREATE TABLE IF NOT EXISTS t_template_impact_point (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        position_x REAL, position_y REAL, position_z REAL,
        participant_slot_ids_json TEXT NOT NULL,
        type TEXT, notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_template_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tipp_preset ON t_template_impact_point(preset_id);
    `,
    down: `
      DROP INDEX IF EXISTS idx_tipp_preset;
      DROP TABLE IF EXISTS t_template_impact_point;
      
      DROP INDEX IF EXISTS idx_tip_preset;
      DROP TABLE IF EXISTS t_template_interaction_point;
      
      DROP INDEX IF EXISTS idx_tcs_slot;
      DROP INDEX IF EXISTS idx_tcs_preset;
      DROP TABLE IF EXISTS t_template_camera_setup;
      
      DROP INDEX IF EXISTS idx_tax_preset;
      DROP TABLE IF EXISTS t_template_action_axis;
      
      DROP INDEX IF EXISTS idx_tmp_slot;
      DROP INDEX IF EXISTS idx_tmp_preset;
      DROP TABLE IF EXISTS t_template_movement_path;
      
      DROP INDEX IF EXISTS idx_tam_slot;
      DROP INDEX IF EXISTS idx_tam_preset;
      DROP TABLE IF EXISTS t_template_actor_mark;
      
      DROP INDEX IF EXISTS idx_tps_slot;
      DROP INDEX IF EXISTS idx_tps_preset;
      DROP TABLE IF EXISTS t_template_participant_slot;
      
      DROP INDEX IF EXISTS idx_tbp_name;
      DROP INDEX IF EXISTS idx_tbp_template;
      DROP TABLE IF EXISTS t_template_blocking_preset;
      
      DROP INDEX IF EXISTS idx_tsa_name;
      DROP INDEX IF EXISTS idx_tsa_type;
      DROP INDEX IF EXISTS idx_tsa_template;
      DROP TABLE IF EXISTS t_template_spatial_anchor;
      
      DROP INDEX IF EXISTS idx_global_scene_tpl_arch;
      DROP INDEX IF EXISTS idx_global_scene_tpl_entry;
      
      -- SQLite does not support DROP COLUMN before 3.35.0; added columns remain but are unused
    `,
  },
  {
    id: 'm08a_a27_database_entry_asset_ref',
    description:
      'Create t_database_entry_asset_ref table for Global-side asset references (A27 Blocker Fix)',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      CREATE TABLE IF NOT EXISTS t_database_entry_asset_ref (
        id                TEXT PRIMARY KEY NOT NULL,
        entry_id          TEXT NOT NULL,
        asset_entry_id    TEXT NOT NULL,
        relationship_type TEXT NOT NULL DEFAULT 'REFERENCES',
        label             TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE,
        FOREIGN KEY (asset_entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_dear_entry ON t_database_entry_asset_ref(entry_id);
      CREATE INDEX IF NOT EXISTS idx_dear_asset_entry ON t_database_entry_asset_ref(asset_entry_id);
      CREATE INDEX IF NOT EXISTS idx_dear_relationship ON t_database_entry_asset_ref(relationship_type);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_dear_entry_asset_unique ON t_database_entry_asset_ref(entry_id, asset_entry_id);
    `,
    down: `
      DROP INDEX IF EXISTS idx_dear_entry_asset_unique;
      DROP INDEX IF EXISTS idx_dear_relationship;
      DROP INDEX IF EXISTS idx_dear_asset_entry;
      DROP INDEX IF EXISTS idx_dear_entry;
      DROP TABLE IF EXISTS t_database_entry_asset_ref;
    `,
  },
  {
    id: 'm08a_a32_expression_action_library',
    description:
      'M08-Supplement: Create t_expression_action table for Expression-Action Library — first-class relation between Expression and Action with relationType, intensity, phaseAlignment, and performance context',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      -- =====================================================================
      -- M08-Supplement: Expression-Action Library
      -- =====================================================================
      -- ExpressionAction is a first-class library entry (not a join table).
      -- It links an Expression and an Action with semantic relation metadata:
      --   relationType: ACCOMPANIMENT | SEQUENCE | TRIGGER | OVERRIDE | CUSTOM
      --   intensity: 0.0–1.0 normalized
      --   phaseAlignment: SYNC | OFFSET | INDEPENDENT | NONE
      --   phaseOffsetMs: temporal offset in milliseconds (nullable)
      -- entryId links to DatabaseEntry(EXPRESSION_ACTION) for version/tag/category.
      -- expressionId/actionId are stable ID references (no truth duplication).
      -- Soft-delete via deleted_at column.
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_expression_action (
        id                TEXT PRIMARY KEY NOT NULL,
        entry_id          TEXT NOT NULL,
        expression_id     TEXT NOT NULL,
        action_id         TEXT NOT NULL,
        relation_type     TEXT NOT NULL,
        intensity         REAL NOT NULL DEFAULT 1.0,
        phase_alignment   TEXT NOT NULL DEFAULT 'NONE',
        phase_offset_ms   INTEGER,
        emotion_context   TEXT,
        performance_notes TEXT,
        prompt_description TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ea_entry ON t_expression_action(entry_id);
      CREATE INDEX IF NOT EXISTS idx_ea_expression ON t_expression_action(expression_id);
      CREATE INDEX IF NOT EXISTS idx_ea_action ON t_expression_action(action_id);
      CREATE INDEX IF NOT EXISTS idx_ea_relation_type ON t_expression_action(relation_type);
      CREATE INDEX IF NOT EXISTS idx_ea_deleted ON t_expression_action(deleted_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_ea_expression_action_active_unique ON t_expression_action(expression_id, action_id) WHERE deleted_at IS NULL;
    `,
    down: `
      DROP INDEX IF EXISTS idx_ea_expression_action_active_unique;
      DROP INDEX IF EXISTS idx_ea_deleted;
      DROP INDEX IF EXISTS idx_ea_relation_type;
      DROP INDEX IF EXISTS idx_ea_action;
      DROP INDEX IF EXISTS idx_ea_expression;
      DROP INDEX IF EXISTS idx_ea_entry;
      DROP TABLE IF EXISTS t_expression_action;
    `,
  },
  {
    id: 'm08c_facs_final_expression_side_values',
    description:
      'Expression Library: independent AU side intensities in base and phase composition',
    scope: DATABASE_SCOPES.GLOBAL,
    up: `
      ALTER TABLE t_expression_au ADD COLUMN left_value REAL;
      ALTER TABLE t_expression_au ADD COLUMN right_value REAL CHECK (
        (left_value IS NULL AND right_value IS NULL) OR
        (left_value IS NOT NULL AND right_value IS NOT NULL AND left_value BETWEEN 0 AND 1 AND right_value BETWEEN 0 AND 1));
      ALTER TABLE t_expression_phase_au ADD COLUMN left_value REAL;
      ALTER TABLE t_expression_phase_au ADD COLUMN right_value REAL CHECK (
        (left_value IS NULL AND right_value IS NULL) OR
        (left_value IS NOT NULL AND right_value IS NOT NULL AND left_value BETWEEN 0 AND 1 AND right_value BETWEEN 0 AND 1));
    `,
    down: `
      ALTER TABLE t_expression_phase_au DROP COLUMN right_value;
      ALTER TABLE t_expression_phase_au DROP COLUMN left_value;
      ALTER TABLE t_expression_au DROP COLUMN right_value;
      ALTER TABLE t_expression_au DROP COLUMN left_value;
    `,
  },
];

const PROJECT_MIGRATIONS: MigrationDefinition[] = [
  {
    id: '001',
    description: 'Create t_schema_version table',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      CREATE TABLE IF NOT EXISTS t_schema_version (
        id           TEXT PRIMARY KEY NOT NULL,
        schema_name  TEXT NOT NULL UNIQUE,
        version      INTEGER NOT NULL,
        applied_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
    down: `
      DROP TABLE IF EXISTS t_schema_version;
    `,
  },
  {
    id: 'm03_project_core',
    description: 'M03 Project Core: Create t_project and t_project_ai_settings tables',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Project: single source of truth for a Hairuibo project
      -- id is stable UUID; never changes on rename, relocate, rebind, or archive
      -- storagePath is just storage location; never used as business ID
      CREATE TABLE IF NOT EXISTS t_project (
        id                    TEXT PRIMARY KEY NOT NULL,
        name                  TEXT NOT NULL,
        type                  TEXT NOT NULL,
        description           TEXT,
        aspect_ratio          TEXT,
        resolution_width      INTEGER,
        resolution_height     INTEGER,
        target_duration_sec   INTEGER,
        target_episode_count  INTEGER,
        storage_path          TEXT NOT NULL,
        project_format_version INTEGER NOT NULL DEFAULT 1,
        metadata              TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        last_opened_at        TEXT,
        archived_at           TEXT,
        deleted_at            TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_project_type ON t_project(type);
      CREATE INDEX IF NOT EXISTS idx_project_storage_path ON t_project(storage_path);
      CREATE INDEX IF NOT EXISTS idx_project_archived ON t_project(archived_at);
      CREATE INDEX IF NOT EXISTS idx_project_deleted ON t_project(deleted_at);
      CREATE INDEX IF NOT EXISTS idx_project_last_opened ON t_project(last_opened_at);

      -- Project AI Settings: provider-neutral model preferences per project
      -- Only stores AIModelProfile UUID references (pointing to AppRegistry)
      -- NO API Key, Token, Password, or Credential secret
      -- NO cross-database FK — validated at service layer
      CREATE TABLE IF NOT EXISTS t_project_ai_settings (
        id                            TEXT PRIMARY KEY NOT NULL,
        project_id                    TEXT NOT NULL UNIQUE,
        default_text_model_profile_id TEXT,
        default_image_model_profile_id TEXT,
        default_video_model_profile_id TEXT,
        default_vision_model_profile_id TEXT,
        default_audio_model_profile_id TEXT,
        routing_mode                  TEXT NOT NULL DEFAULT 'DEFAULT',
        metadata                      TEXT,
        created_at                    TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at                    TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
    `,
    down: `
      DROP TABLE IF EXISTS t_project_ai_settings;
      DROP TABLE IF EXISTS t_project;
    `,
  },
  {
    id: 'm04_asset_engine',
    description:
      'M04 Asset Engine: Create t_asset, t_asset_version, t_asset_reference, t_asset_tag, t_generation_provenance, t_temporary_asset_result, t_asset_link tables',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Asset: single source of truth for a project's formal asset
      -- Asset.id is stable UUID; never changes on rename, replace, relocate, or recycle
      -- Physical file stored in Project-controlled path (assets/), not in SQLite
      CREATE TABLE IF NOT EXISTS t_asset (
        id                  TEXT PRIMARY KEY NOT NULL,
        project_id          TEXT NOT NULL,
        type                TEXT NOT NULL,
        name                TEXT NOT NULL,
        description         TEXT,
        mime_type           TEXT NOT NULL,
        storage_path        TEXT NOT NULL,
        size_bytes          INTEGER NOT NULL,
        hash_sha256         TEXT NOT NULL,
        width               INTEGER,
        height              INTEGER,
        duration_ms         INTEGER,
        metadata            TEXT,
        lifecycle_state     TEXT NOT NULL DEFAULT 'ACTIVE',
        health_state        TEXT NOT NULL DEFAULT 'UNKNOWN',
        current_version_id  TEXT UNIQUE,
        previous_version_id TEXT UNIQUE,
        recycled_at         TEXT,
        purge_after         TEXT,
        deleted_at          TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_asset_project ON t_asset(project_id);
      CREATE INDEX IF NOT EXISTS idx_asset_type ON t_asset(type);
      CREATE INDEX IF NOT EXISTS idx_asset_lifecycle ON t_asset(lifecycle_state);
      CREATE INDEX IF NOT EXISTS idx_asset_health ON t_asset(health_state);
      CREATE INDEX IF NOT EXISTS idx_asset_hash ON t_asset(hash_sha256);
      CREATE INDEX IF NOT EXISTS idx_asset_updated ON t_asset(updated_at);
      CREATE INDEX IF NOT EXISTS idx_asset_project_type ON t_asset(project_id, type);
      CREATE INDEX IF NOT EXISTS idx_asset_project_lifecycle ON t_asset(project_id, lifecycle_state);

      -- Asset Version: two-version model (current + previous only)
      -- No infinite version history
      CREATE TABLE IF NOT EXISTS t_asset_version (
        id                    TEXT PRIMARY KEY NOT NULL,
        asset_id              TEXT NOT NULL,
        version_number        INTEGER NOT NULL,
        storage_path          TEXT NOT NULL,
        hash_sha256           TEXT NOT NULL,
        size_bytes            INTEGER NOT NULL,
        mime_type             TEXT NOT NULL,
        width                 INTEGER,
        height                INTEGER,
        duration_ms           INTEGER,
        created_by_operation  TEXT NOT NULL,
        metadata_snapshot     TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (asset_id, version_number)
      );
      CREATE INDEX IF NOT EXISTS idx_asset_version_asset ON t_asset_version(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_version_hash ON t_asset_version(hash_sha256);

      -- Asset Reference: universal reference model
      -- One Asset can be referenced by multiple targets
      -- Target existence validated by calling Domain Service, not by Asset Engine
      -- NO cross-future-table FK (Character, Scene, Shot tables don't exist yet)
      CREATE TABLE IF NOT EXISTS t_asset_reference (
        id          TEXT PRIMARY KEY NOT NULL,
        project_id  TEXT NOT NULL,
        asset_id    TEXT NOT NULL,
        domain_type TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id   TEXT NOT NULL,
        role        TEXT NOT NULL,
        context     TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_asset_ref_asset ON t_asset_reference(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_target ON t_asset_reference(target_type, target_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_role ON t_asset_reference(role);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_project_asset ON t_asset_reference(project_id, asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_project_target ON t_asset_reference(project_id, target_type, target_id);

      -- Asset Tag: multiple tags per Asset
      CREATE TABLE IF NOT EXISTS t_asset_tag (
        id        TEXT PRIMARY KEY NOT NULL,
        asset_id  TEXT NOT NULL,
        namespace TEXT NOT NULL,
        name      TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (asset_id, namespace, name)
      );
      CREATE INDEX IF NOT EXISTS idx_asset_tag_asset ON t_asset_tag(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_tag_ns_name ON t_asset_tag(namespace, name);
      CREATE INDEX IF NOT EXISTS idx_asset_tag_name ON t_asset_tag(name);

      -- Generation Provenance: provider-neutral record of how an Asset was generated
      -- Asset itself is provider-neutral; provenance records the source details
      CREATE TABLE IF NOT EXISTS t_generation_provenance (
        id                   TEXT PRIMARY KEY NOT NULL,
        asset_id             TEXT NOT NULL UNIQUE,
        project_id           TEXT NOT NULL,
        provider_id          TEXT,
        model_profile_id     TEXT,
        generation_task_id   TEXT,
        generation_type      TEXT NOT NULL,
        prompt               TEXT,
        negative_prompt      TEXT,
        seed                 INTEGER,
        parameters           TEXT,
        source_project_id    TEXT,
        source_story_id      TEXT,
        source_scene_id      TEXT,
        source_character_id  TEXT,
        source_shot_id       TEXT,
        source_asset_ids     TEXT,
        provider_request_id  TEXT,
        created_at           TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_provenance_project ON t_generation_provenance(project_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_provider ON t_generation_provenance(provider_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_model ON t_generation_provenance(model_profile_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_type ON t_generation_provenance(generation_type);

      -- Temporary Asset Result: independent status from formal Asset lifecycle
      -- Temp results live in temp/ directory, not in assets/
      -- 30-day expiration for cleanup (NOT the same as formal recycle bin 30-day)
      CREATE TABLE IF NOT EXISTS t_temporary_asset_result (
        id                         TEXT PRIMARY KEY NOT NULL,
        project_id                 TEXT NOT NULL,
        temp_path                  TEXT NOT NULL,
        type                       TEXT NOT NULL,
        mime                       TEXT,
        size                       INTEGER,
        hash                       TEXT,
        generation_provenance_draft TEXT,
        status                     TEXT NOT NULL DEFAULT 'ACTIVE',
        promoted_asset_id          TEXT,
        expires_at                 TEXT NOT NULL,
        created_at                 TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at                 TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_temp_result_project ON t_temporary_asset_result(project_id);
      CREATE INDEX IF NOT EXISTS idx_temp_result_status ON t_temporary_asset_result(status);
      CREATE INDEX IF NOT EXISTS idx_temp_result_expires ON t_temporary_asset_result(expires_at);
      CREATE INDEX IF NOT EXISTS idx_temp_result_project_status ON t_temporary_asset_result(project_id, status);

      -- External Asset Link: provider-neutral / scope-neutral link
      -- M04 builds foundation; M8 connects to real Global Database
      -- localAssetId != externalEntityId — Project and Global DB have independent Asset IDs
      CREATE TABLE IF NOT EXISTS t_asset_link (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        local_asset_id          TEXT NOT NULL,
        external_scope          TEXT NOT NULL,
        external_entity_type    TEXT NOT NULL,
        external_entity_id      TEXT NOT NULL,
        external_version_id     TEXT,
        relationship_type       TEXT NOT NULL,
        link_state              TEXT NOT NULL DEFAULT 'LINKED',
        last_synced_local_hash  TEXT,
        last_synced_external_hash TEXT,
        last_synced_at          TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (local_asset_id, external_scope, external_entity_type, external_entity_id)
      );
      CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope);
      CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type);
      CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state);
    `,
    down: `
      DROP TABLE IF EXISTS t_asset_link;
      DROP TABLE IF EXISTS t_temporary_asset_result;
      DROP TABLE IF EXISTS t_generation_provenance;
      DROP TABLE IF EXISTS t_asset_tag;
      DROP TABLE IF EXISTS t_asset_reference;
      DROP TABLE IF EXISTS t_asset_version;
      DROP TABLE IF EXISTS t_asset;
    `,
  },
  {
    id: 'm05_character_engine',
    description:
      'M05 Character Engine: Create t_character_collection, t_character, t_character_state, t_character_timeline_event, t_character_timeline_event_participant tables',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Character Collection: groups Characters within a Project
      -- Every Character belongs to exactly one Collection
      -- New Projects automatically get a default CharacterCollection
      CREATE TABLE IF NOT EXISTS t_character_collection (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        name            TEXT NOT NULL,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        UNIQUE (project_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_char_coll_project ON t_character_collection(project_id);
      CREATE INDEX IF NOT EXISTS idx_char_coll_sort ON t_character_collection(project_id, sort_order);

      -- Character: stable identity of a fictional character
      -- Character.id is stable UUID — never changes on rename, move, or archive
      -- roleLabel is a narrative identity label, NOT a structured relationship graph
      -- defaultStateId points to the default CharacterState for this Character
      -- NO domain "currentStateId" — UI/session manages active state view
      CREATE TABLE IF NOT EXISTS t_character (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        collection_id   TEXT NOT NULL,
        name            TEXT NOT NULL,
        aliases         TEXT,
        role_label      TEXT,
        default_state_id TEXT NOT NULL,
        archive_status  TEXT NOT NULL DEFAULT 'ACTIVE',
        archived_at     TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (collection_id) REFERENCES t_character_collection(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_char_project ON t_character(project_id);
      CREATE INDEX IF NOT EXISTS idx_char_collection ON t_character(collection_id);
      CREATE INDEX IF NOT EXISTS idx_char_archive ON t_character(archive_status);
      CREATE INDEX IF NOT EXISTS idx_char_project_collection ON t_character(project_id, collection_id);
      CREATE INDEX IF NOT EXISTS idx_char_project_archive ON t_character(project_id, archive_status);
      CREATE INDEX IF NOT EXISTS idx_char_name ON t_character(name);

      -- Character State: complete composite story-phase snapshot
      -- One Character can have multiple States (e.g., "18岁·日常", "25岁·婚礼")
      -- Each State is a complete snapshot — NO runtime stack/merge of multiple states
      -- State-specific fields override Character base profile when set
      -- "Not set" (NULL) means inherit from Character base profile
      -- "Explicitly set to empty string" means override to empty
      CREATE TABLE IF NOT EXISTS t_character_state (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        character_id    TEXT NOT NULL,
        name            TEXT NOT NULL,
        age_label       TEXT,
        aliases_override TEXT,
        birth_date_override TEXT,
        birthplace_override TEXT,
        core_biography_override TEXT,
        core_personality_override TEXT,
        base_speech_style_override TEXT,
        base_behavior_habits_override TEXT,
        background_story_override TEXT,
        general_notes_override TEXT,
        base_relationship_notes_override TEXT,
        base_voice_reference_override TEXT,
        visual_metadata TEXT,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (character_id) REFERENCES t_character(id) ON DELETE CASCADE,
        UNIQUE (character_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_char_state_character ON t_character_state(character_id);
      CREATE INDEX IF NOT EXISTS idx_char_state_project ON t_character_state(project_id);

      -- Character Timeline Event: unified timeline for age and event milestones
      -- Shared by age timeline and event timeline — not two separate tables
      -- An Event can involve multiple Characters via t_character_timeline_event_participant
      CREATE TABLE IF NOT EXISTS t_character_timeline_event (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        event_type      TEXT NOT NULL,
        title           TEXT NOT NULL,
        description     TEXT,
        story_time_label TEXT,
        exact_date      TEXT,
        order_index     INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_timeline_project ON t_character_timeline_event(project_id);
      CREATE INDEX IF NOT EXISTS idx_timeline_type ON t_character_timeline_event(event_type);
      CREATE INDEX IF NOT EXISTS idx_timeline_project_type ON t_character_timeline_event(project_id, event_type);
      CREATE INDEX IF NOT EXISTS idx_timeline_order ON t_character_timeline_event(project_id, order_index);

      -- Character Timeline Event Participant: links Characters to Events
      -- A single Event can involve multiple Characters
      -- resultingStateId (if set) must belong to participant's Character and same Project
      -- State can exist independently of Timeline; Timeline can have no resultingState
      CREATE TABLE IF NOT EXISTS t_character_timeline_event_participant (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        event_id          TEXT NOT NULL,
        character_id      TEXT NOT NULL,
        resulting_state_id TEXT,
        participant_role  TEXT,
        note              TEXT,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (event_id) REFERENCES t_character_timeline_event(id) ON DELETE CASCADE,
        FOREIGN KEY (character_id) REFERENCES t_character(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_participant_event ON t_character_timeline_event_participant(event_id);
      CREATE INDEX IF NOT EXISTS idx_participant_character ON t_character_timeline_event_participant(character_id);
      CREATE INDEX IF NOT EXISTS idx_participant_resulting_state ON t_character_timeline_event_participant(resulting_state_id);
      CREATE INDEX IF NOT EXISTS idx_participant_project ON t_character_timeline_event_participant(project_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_character_timeline_event_participant;
      DROP TABLE IF EXISTS t_character_timeline_event;
      DROP TABLE IF EXISTS t_character_state;
      DROP TABLE IF EXISTS t_character;
      DROP TABLE IF EXISTS t_character_collection;
    `,
  },
  {
    id: 'm06_story_engine',
    description:
      'M06 Story Engine: Create t_story, t_story_act, t_story_sequence, t_story_scene, t_story_beat, t_scene_character_reference tables',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Story: top-level narrative entity within a Project
      -- A Project can have multiple Stories (main story, side stories, alternative endings)
      CREATE TABLE IF NOT EXISTS t_story (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        title           TEXT NOT NULL,
        logline         TEXT,
        synopsis        TEXT,
        genre           TEXT,
        tone            TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_story_project ON t_story(project_id);
      CREATE INDEX IF NOT EXISTS idx_story_sort ON t_story(project_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_story_deleted ON t_story(deleted_at);
      CREATE INDEX IF NOT EXISTS idx_story_project_deleted ON t_story(project_id, deleted_at);

      -- Story Act: major structural division of a Story
      -- Typically Act I (Setup), Act II (Confrontation), Act III (Resolution)
      CREATE TABLE IF NOT EXISTS t_story_act (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        story_id        TEXT NOT NULL,
        title           TEXT,
        summary         TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (story_id) REFERENCES t_story(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_act_project ON t_story_act(project_id);
      CREATE INDEX IF NOT EXISTS idx_act_story ON t_story_act(story_id);
      CREATE INDEX IF NOT EXISTS idx_act_sort ON t_story_act(story_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_act_deleted ON t_story_act(deleted_at);

      -- Story Sequence: group of related scenes within an Act
      -- A Sequence represents a narrative beat or sub-arc spanning multiple scenes
      CREATE TABLE IF NOT EXISTS t_story_sequence (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        act_id          TEXT NOT NULL,
        title           TEXT,
        summary         TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (act_id) REFERENCES t_story_act(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_seq_project ON t_story_sequence(project_id);
      CREATE INDEX IF NOT EXISTS idx_seq_act ON t_story_sequence(act_id);
      CREATE INDEX IF NOT EXISTS idx_seq_sort ON t_story_sequence(act_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_seq_deleted ON t_story_sequence(deleted_at);

      -- Story Scene: continuous unit of action within a Sequence
      -- Primary unit for creative work — has location, time, characters
      -- Scene→Asset references use AssetReferenceService with domainType='STORY', targetType='SCENE'
      CREATE TABLE IF NOT EXISTS t_story_scene (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        sequence_id     TEXT NOT NULL,
        title           TEXT,
        location        TEXT,
        time_of_day     TEXT,
        summary         TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (sequence_id) REFERENCES t_story_sequence(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_scene_project ON t_story_scene(project_id);
      CREATE INDEX IF NOT EXISTS idx_scene_sequence ON t_story_scene(sequence_id);
      CREATE INDEX IF NOT EXISTS idx_scene_sort ON t_story_scene(sequence_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_scene_deleted ON t_story_scene(deleted_at);

      -- Story Beat: smallest narrative unit within a Scene
      -- A Beat represents a single action, dialogue exchange, or moment
      CREATE TABLE IF NOT EXISTS t_story_beat (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        scene_id        TEXT NOT NULL,
        beat_type       TEXT NOT NULL,
        content         TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (scene_id) REFERENCES t_story_scene(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_beat_project ON t_story_beat(project_id);
      CREATE INDEX IF NOT EXISTS idx_beat_scene ON t_story_beat(scene_id);
      CREATE INDEX IF NOT EXISTS idx_beat_sort ON t_story_beat(scene_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_beat_deleted ON t_story_beat(deleted_at);

      -- Scene Character Reference: links Character to Scene (many-to-many)
      -- Records which Characters appear in which Scenes
      -- Character must exist in the same Project (validated by service layer)
      -- NO FK to t_character — target existence validated by calling Domain Service
      CREATE TABLE IF NOT EXISTS t_scene_character_reference (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        scene_id        TEXT NOT NULL,
        character_id    TEXT NOT NULL,
        role            TEXT,
        note            TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at      TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (scene_id) REFERENCES t_story_scene(id) ON DELETE CASCADE,
        UNIQUE (scene_id, character_id)
      );
      CREATE INDEX IF NOT EXISTS idx_scene_char_project ON t_scene_character_reference(project_id);
      CREATE INDEX IF NOT EXISTS idx_scene_char_scene ON t_scene_character_reference(scene_id);
      CREATE INDEX IF NOT EXISTS idx_scene_char_character ON t_scene_character_reference(character_id);
      CREATE INDEX IF NOT EXISTS idx_scene_char_deleted ON t_scene_character_reference(deleted_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_scene_character_reference;
      DROP TABLE IF EXISTS t_story_beat;
      DROP TABLE IF EXISTS t_story_scene;
      DROP TABLE IF EXISTS t_story_sequence;
      DROP TABLE IF EXISTS t_story_act;
      DROP TABLE IF EXISTS t_story;
    `,
  },
  {
    id: 'm07_screenplay_engine',
    description:
      'M07 Screenplay Engine: Create t_script_document, t_script_block, t_script_reference, t_script_version, t_script_recovery_snapshot tables',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Script Document: top-level screenplay document within a Project
      -- storyId is a soft reference to M06 t_story.id (validated at service layer, NO FK)
      -- UNIQUE(project_id, story_id, document_type) enforces one MAIN document per story
      CREATE TABLE IF NOT EXISTS t_script_document (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        story_id          TEXT NOT NULL,
        title             TEXT NOT NULL,
        document_type     TEXT NOT NULL DEFAULT 'MAIN',
        schema_version    INTEGER NOT NULL DEFAULT 1,
        content_version   INTEGER NOT NULL DEFAULT 1,
        status            TEXT NOT NULL DEFAULT 'ACTIVE',
        current_version_id TEXT,
        metadata          TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        UNIQUE (project_id, story_id, document_type)
      );
      CREATE INDEX IF NOT EXISTS idx_script_doc_project ON t_script_document(project_id);
      CREATE INDEX IF NOT EXISTS idx_script_doc_story ON t_script_document(story_id);
      CREATE INDEX IF NOT EXISTS idx_script_doc_project_story ON t_script_document(project_id, story_id);
      CREATE INDEX IF NOT EXISTS idx_script_doc_type ON t_script_document(document_type);
      CREATE INDEX IF NOT EXISTS idx_script_doc_status ON t_script_document(status);
      CREATE INDEX IF NOT EXISTS idx_script_doc_project_status ON t_script_document(project_id, status);

      -- Script Block: ordered content block within a Script Document
      -- sceneId is a soft reference to M06 t_story_scene.id (validated at service layer, NO FK)
      -- Blocks are ordered by \`index\` within a document
      CREATE TABLE IF NOT EXISTS t_script_block (
        id              TEXT PRIMARY KEY NOT NULL,
        document_id     TEXT NOT NULL,
        scene_id        TEXT,
        \`index\`        INTEGER NOT NULL DEFAULT 0,
        type            TEXT NOT NULL,
        text            TEXT NOT NULL DEFAULT '',
        attrs_json      TEXT,
        marks_json      TEXT,
        metadata_json   TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (document_id) REFERENCES t_script_document(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_script_block_document ON t_script_block(document_id);
      CREATE INDEX IF NOT EXISTS idx_script_block_scene ON t_script_block(scene_id);
      CREATE INDEX IF NOT EXISTS idx_script_block_document_index ON t_script_block(document_id, \`index\`);
      CREATE INDEX IF NOT EXISTS idx_script_block_type ON t_script_block(type);

      -- Script Reference: entity cross-reference within a Script Block
      -- entityId is a soft reference to M06 entities (validated at service layer, NO FK)
      -- entityType: CHARACTER, LOCATION, ASSET, PROP, SCENE
      CREATE TABLE IF NOT EXISTS t_script_reference (
        id              TEXT PRIMARY KEY NOT NULL,
        document_id     TEXT NOT NULL,
        block_id        TEXT,
        entity_type     TEXT NOT NULL,
        entity_id       TEXT NOT NULL,
        start_offset    INTEGER,
        end_offset      INTEGER,
        display_text    TEXT,
        metadata_json   TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (document_id) REFERENCES t_script_document(id) ON DELETE CASCADE,
        FOREIGN KEY (block_id) REFERENCES t_script_block(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_script_ref_document ON t_script_reference(document_id);
      CREATE INDEX IF NOT EXISTS idx_script_ref_block ON t_script_reference(block_id);
      CREATE INDEX IF NOT EXISTS idx_script_ref_entity ON t_script_reference(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_script_ref_document_entity ON t_script_reference(document_id, entity_type, entity_id);

      -- Script Version: immutable snapshot of a Script Document
      -- Versions are append-only — once created, they are never modified
      -- snapshot: JSON string of the full document state at version time
      -- checksum: SHA-256 of snapshot for integrity verification
      CREATE TABLE IF NOT EXISTS t_script_version (
        id              TEXT PRIMARY KEY NOT NULL,
        document_id     TEXT NOT NULL,
        version_number  INTEGER NOT NULL,
        label           TEXT,
        snapshot        TEXT NOT NULL,
        checksum        TEXT NOT NULL,
        reason          TEXT NOT NULL DEFAULT 'MANUAL',
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (document_id) REFERENCES t_script_document(id) ON DELETE CASCADE,
        UNIQUE (document_id, version_number)
      );
      CREATE INDEX IF NOT EXISTS idx_script_version_document ON t_script_version(document_id);
      CREATE INDEX IF NOT EXISTS idx_script_version_document_number ON t_script_version(document_id, version_number);
      CREATE INDEX IF NOT EXISTS idx_script_version_reason ON t_script_version(reason);

      -- Script Recovery Snapshot: emergency recovery point
      -- Independent from version history — used for crash recovery
      -- Auto-created before risky operations (AI edit, bulk replace, import)
      CREATE TABLE IF NOT EXISTS t_script_recovery_snapshot (
        id              TEXT PRIMARY KEY NOT NULL,
        document_id     TEXT NOT NULL,
        snapshot        TEXT NOT NULL,
        checksum        TEXT NOT NULL,
        trigger_reason  TEXT NOT NULL,
        metadata_json   TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (document_id) REFERENCES t_script_document(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_recovery_snapshot_document ON t_script_recovery_snapshot(document_id);
      CREATE INDEX IF NOT EXISTS idx_recovery_snapshot_created ON t_script_recovery_snapshot(created_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_script_recovery_snapshot;
      DROP TABLE IF EXISTS t_script_version;
      DROP TABLE IF EXISTS t_script_reference;
      DROP TABLE IF EXISTS t_script_block;
      DROP TABLE IF EXISTS t_script_document;
    `,
  },
  {
    id: 'm08_location_engine',
    description:
      'M08 Location Engine: Create t_location, t_scene_environment_state, t_spatial_anchor, t_blocking_preset tables and add location_id to t_story_scene',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- Location: a named place within a Project where scenes can take place
      -- Location.id is stable UUID — never changes on rename or rebind
      -- A Location can be linked to a Global DatabaseEntry via ExternalAssetLink
      -- (externalEntityType='DATABASE_ENTRY', externalScope='GLOBAL_DATABASE')
      -- NO archiveStatus/archivedAt — Location uses soft-delete via project lifecycle only
      CREATE TABLE IF NOT EXISTS t_location (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        name                    TEXT NOT NULL,
        type                    TEXT NOT NULL,
        indoor_outdoor          TEXT NOT NULL,
        description             TEXT,
        architecture_summary    TEXT,
        base_environment_json   TEXT,
        sort_order              INTEGER NOT NULL DEFAULT 0,
        metadata                TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_location_project ON t_location(project_id);
      CREATE INDEX IF NOT EXISTS idx_location_type ON t_location(type);
      CREATE INDEX IF NOT EXISTS idx_location_indoor_outdoor ON t_location(indoor_outdoor);
      CREATE INDEX IF NOT EXISTS idx_location_project_type ON t_location(project_id, type);
      CREATE INDEX IF NOT EXISTS idx_location_sort ON t_location(project_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_location_name ON t_location(name);

      -- Scene Environment State: environment conditions for a Location in a specific scene context
      -- Each Location can have multiple environment states (e.g., "日间·晴天", "夜间·雨天")
      -- is_default: 1 = default state for this Location, 0 = non-default
      -- Only one default per Location (enforced at service layer)
      CREATE TABLE IF NOT EXISTS t_scene_environment_state (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        location_id             TEXT NOT NULL,
        name                    TEXT NOT NULL,
        lighting                TEXT,
        weather                 TEXT,
        time_of_day             TEXT,
        atmosphere              TEXT,
        environment_details_json TEXT,
        is_default              INTEGER NOT NULL DEFAULT 0,
        sort_order              INTEGER NOT NULL DEFAULT 0,
        metadata                TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_env_state_project ON t_scene_environment_state(project_id);
      CREATE INDEX IF NOT EXISTS idx_env_state_location ON t_scene_environment_state(location_id);
      CREATE INDEX IF NOT EXISTS idx_env_state_default ON t_scene_environment_state(location_id, is_default);
      CREATE INDEX IF NOT EXISTS idx_env_state_sort ON t_scene_environment_state(location_id, sort_order);

      -- Spatial Anchor: a named reference point within a Location
      -- Used for blocking and camera placement
      -- Examples: "舞台左侧", "门口", "窗边", "吧台"
      CREATE TABLE IF NOT EXISTS t_spatial_anchor (
        id              TEXT PRIMARY KEY NOT NULL,
        project_id      TEXT NOT NULL,
        location_id     TEXT NOT NULL,
        name            TEXT NOT NULL,
        anchor_type     TEXT NOT NULL,
        position_json   TEXT,
        description     TEXT,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        metadata        TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_anchor_project ON t_spatial_anchor(project_id);
      CREATE INDEX IF NOT EXISTS idx_anchor_location ON t_spatial_anchor(location_id);
      CREATE INDEX IF NOT EXISTS idx_anchor_type ON t_spatial_anchor(anchor_type);
      CREATE INDEX IF NOT EXISTS idx_anchor_sort ON t_spatial_anchor(location_id, sort_order);

      -- Blocking Preset: a saved blocking configuration for a Location
      -- Contains positions of characters, props, and camera angles
      -- for a specific scene setup within a Location
      -- is_default: 1 = default preset for this Location, 0 = non-default
      CREATE TABLE IF NOT EXISTS t_blocking_preset (
        id                  TEXT PRIMARY KEY NOT NULL,
        project_id          TEXT NOT NULL,
        location_id         TEXT NOT NULL,
        name                TEXT NOT NULL,
        description         TEXT,
        participants_json   TEXT,
        marks_json          TEXT,
        paths_json          TEXT,
        cameras_json        TEXT,
        interactions_json   TEXT,
        is_default          INTEGER NOT NULL DEFAULT 0,
        sort_order          INTEGER NOT NULL DEFAULT 0,
        metadata            TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_blocking_project ON t_blocking_preset(project_id);
      CREATE INDEX IF NOT EXISTS idx_blocking_location ON t_blocking_preset(location_id);
      CREATE INDEX IF NOT EXISTS idx_blocking_default ON t_blocking_preset(location_id, is_default);
      CREATE INDEX IF NOT EXISTS idx_blocking_sort ON t_blocking_preset(location_id, sort_order);

      -- M08 Upgrade: Add location_id to t_story_scene (nullable FK)
      -- When location_id is NULL, StoryScene.location TEXT is used as fallback
      -- This is the M08 upgrade for ProjectSceneContext.locationRefOrFallback
      ALTER TABLE t_story_scene ADD COLUMN location_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_scene_location ON t_story_scene(location_id);
    `,
    down: `
      DROP INDEX IF EXISTS idx_scene_location;
      -- SQLite does not support DROP COLUMN before 3.35.0
      -- location_id column will remain but be unused after down migration

      DROP TABLE IF EXISTS t_blocking_preset;
      DROP TABLE IF EXISTS t_spatial_anchor;
      DROP TABLE IF EXISTS t_scene_environment_state;
      DROP TABLE IF EXISTS t_location;
    `,
  },
  {
    id: 'm08a_db_entry_binding',
    description:
      'M08-A08: Extend t_asset_link for DatabaseEntry Global↔Project binding support. Make local_asset_id nullable, add source_checksum and binding-specific columns.',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- ====================================================================
      -- M08-A08: DatabaseEntry Binding Extension for t_asset_link
      -- ====================================================================
      -- Reuse ExternalAssetLink (t_asset_link) for DatabaseEntry bindings.
      -- For DatabaseEntry bindings:
      --   external_scope = 'GLOBAL_DATABASE'
      --   external_entity_type = 'DATABASE_ENTRY'
      --   external_entity_id = Global DatabaseEntry ID
      --   external_version_id = Global DatabaseEntry Version ID
      --   local_asset_id = NULL (no local project asset for DB entry bindings)
      --   link_state = binding state (CURRENT, UPDATE_AVAILABLE, LOCAL_MODIFIED,
      --                SOURCE_MISSING, DISCONNECTED, FORKED)
      --   relationship_type = 'REFERENCE' | 'COPY' | 'FORK'
      --
      -- SQLite does not support ALTER COLUMN, so we rebuild the table.
      -- ====================================================================

      -- Step 1: Create new t_asset_link with nullable local_asset_id and new columns
      CREATE TABLE IF NOT EXISTS t_asset_link_new (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        local_asset_id          TEXT,
        external_scope          TEXT NOT NULL,
        external_entity_type    TEXT NOT NULL,
        external_entity_id      TEXT NOT NULL,
        external_version_id     TEXT,
        relationship_type       TEXT NOT NULL DEFAULT 'sync',
        link_state              TEXT NOT NULL DEFAULT 'LINKED',
        source_checksum         TEXT,
        last_synced_at          TEXT,
        last_synced_local_hash  TEXT,
        last_synced_external_hash TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );

      -- Step 2: Copy existing data
      INSERT INTO t_asset_link_new (
        id, project_id, local_asset_id, external_scope, external_entity_type,
        external_entity_id, external_version_id, relationship_type, link_state,
        last_synced_at, last_synced_local_hash, last_synced_external_hash,
        created_at, updated_at
      )
      SELECT
        id, project_id, local_asset_id, external_scope, external_entity_type,
        external_entity_id, external_version_id, relationship_type, link_state,
        last_synced_at, last_synced_local_hash, last_synced_external_hash,
        created_at, updated_at
      FROM t_asset_link;

      -- Step 3: Drop old table
      DROP TABLE t_asset_link;

      -- Step 4: Rename new table
      ALTER TABLE t_asset_link_new RENAME TO t_asset_link;

      -- Step 5: Recreate indexes
      CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope);
      CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type);
      CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state);

      -- Step 6: Add DatabaseEntry binding-specific indexes
      CREATE INDEX IF NOT EXISTS idx_link_db_entry_binding ON t_asset_link(external_scope, external_entity_type, external_entity_id);
      CREATE INDEX IF NOT EXISTS idx_link_project_db_entry ON t_asset_link(project_id, external_scope, external_entity_type);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_link_db_entry_unique ON t_asset_link(project_id, external_scope, external_entity_type, external_entity_id);
    `,
    down: `
      -- Revert: rebuild t_asset_link with NOT NULL local_asset_id
      CREATE TABLE IF NOT EXISTS t_asset_link_old (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        local_asset_id          TEXT NOT NULL,
        external_scope          TEXT NOT NULL,
        external_entity_type    TEXT NOT NULL,
        external_entity_id      TEXT NOT NULL,
        external_version_id     TEXT,
        relationship_type       TEXT NOT NULL,
        link_state              TEXT NOT NULL DEFAULT 'LINKED',
        last_synced_local_hash  TEXT,
        last_synced_external_hash TEXT,
        last_synced_at          TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (local_asset_id, external_scope, external_entity_type, external_entity_id)
      );
      INSERT INTO t_asset_link_old (
        id, project_id, local_asset_id, external_scope, external_entity_type,
        external_entity_id, external_version_id, relationship_type, link_state,
        last_synced_local_hash, last_synced_external_hash, last_synced_at,
        created_at, updated_at
      )
      SELECT
        id, project_id, local_asset_id, external_scope, external_entity_type,
        external_entity_id, external_version_id, relationship_type, link_state,
        last_synced_local_hash, last_synced_external_hash, last_synced_at,
        created_at, updated_at
      FROM t_asset_link
      WHERE local_asset_id IS NOT NULL;
      DROP TABLE t_asset_link;
      ALTER TABLE t_asset_link_old RENAME TO t_asset_link;
      CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope);
      CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type);
      CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state);
    `,
  },
  {
    id: 'm08a_db_entry_binding_snapshot',
    description:
      'M08-A08 P0: Create t_database_entry_binding_snapshot table in Project DB for project-local snapshots of Global DatabaseEntry data. Per P0 Architecture Fix: Project must have its own production truth.',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- ====================================================================
      -- M08-A08 P0: DatabaseEntry Binding Snapshot Table
      -- ====================================================================
      -- Project-local snapshot of Global DatabaseEntry data.
      -- This is the Project's own production truth — a portable, self-contained
      -- copy of the source entry's business data at bind/copy time.
      --
      -- Key design decisions:
      --   link_id FK → t_asset_link.id (not local_asset_id, which is NULL for DB entry bindings)
      --   source_entry_id is provenance only (not a relational key)
      --   snapshot_payload is JSON TEXT containing the entry's business data
      --   snapshot_checksum is SHA-256 of snapshot_payload for integrity
      --
      -- Per P0 prohibitions:
      --   No Global DB copies (no IMPORTED entries in Global DB)
      --   No sourceType as relational key
      --   No cross-DB FK
      -- ====================================================================

      CREATE TABLE IF NOT EXISTS t_database_entry_binding_snapshot (
        id                      TEXT PRIMARY KEY NOT NULL,
        link_id                 TEXT NOT NULL,
        source_entry_id         TEXT NOT NULL,
        source_version_id       TEXT,
        source_checksum         TEXT,
        snapshot_checksum       TEXT,
        snapshot_payload        TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (link_id) REFERENCES t_asset_link(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_snapshot_link ON t_database_entry_binding_snapshot(link_id);
      CREATE INDEX IF NOT EXISTS idx_snapshot_source_entry ON t_database_entry_binding_snapshot(source_entry_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_snapshot_link_unique ON t_database_entry_binding_snapshot(link_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_database_entry_binding_snapshot;
    `,
  },
  {
    id: 'm08a_a19_location_schema_upgrade',
    description:
      'M08-A19: Upgrade t_location with A18 schema columns — dimensions, scaleMetadata, visualTraits, coverAssetRef, archiveStatus, archivedAt',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-A19: Location Schema Upgrade to match A18 Contract
      -- =====================================================================
      -- The original m08_location_engine migration created t_location with a
      -- simplified schema (9 columns). A18 sealed the Location type with 17
      -- fields. This migration adds the 6 missing column groups.
      --
      -- A18 Schema Contract (sealed, MUST NOT be modified):
      --   dimensions      → dimensions_json      TEXT (LocationDimensions | null)
      --   scaleMetadata   → scale_metadata_json  TEXT (LocationScaleMetadata | null)
      --   visualTraits    → visual_traits_json   TEXT (LocationVisualTrait[] | null)
      --   coverAssetRef   → cover_asset_ref_json TEXT (CoverAssetRef | null)
      --   archiveStatus   → archive_status       TEXT NOT NULL DEFAULT 'ACTIVE'
      --   archivedAt      → archived_at          TEXT (string | null)
      --
      -- A19 Constraint: StoryScene.location TEXT fallback is preserved.
      --   location_id on t_story_scene remains nullable; when NULL,
      --   StoryScene.location is used as the text fallback.
      -- =====================================================================

      ALTER TABLE t_location ADD COLUMN dimensions_json TEXT;
      ALTER TABLE t_location ADD COLUMN scale_metadata_json TEXT;
      ALTER TABLE t_location ADD COLUMN visual_traits_json TEXT;
      ALTER TABLE t_location ADD COLUMN cover_asset_ref_json TEXT;
      ALTER TABLE t_location ADD COLUMN archive_status TEXT NOT NULL DEFAULT 'ACTIVE';
      ALTER TABLE t_location ADD COLUMN archived_at TEXT;

      CREATE INDEX IF NOT EXISTS idx_location_archive_status ON t_location(archive_status);
      CREATE INDEX IF NOT EXISTS idx_location_project_archive ON t_location(project_id, archive_status);
    `,
    down: `
      DROP INDEX IF EXISTS idx_location_project_archive;
      DROP INDEX IF EXISTS idx_location_archive_status;

      -- SQLite does not support DROP COLUMN before 3.35.0
      -- A19 columns (dimensions_json, scale_metadata_json, visual_traits_json,
      -- cover_asset_ref_json, archive_status, archived_at) will remain but be
      -- unused after down migration. Application code must handle missing columns.
    `,
  },
  {
    id: 'm08a_a21_scene_environment_state_upgrade',
    description:
      'M08-A21: Upgrade t_scene_environment_state — add scene_id, A21 dynamic state fields, UNIQUE(project_id, scene_id), soft delete',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- A21: Add scene_id for Scene-centric cardinality (1:1 per scene)
      ALTER TABLE t_scene_environment_state ADD COLUMN scene_id TEXT;
      -- A21: Add dynamic state fields
      ALTER TABLE t_scene_environment_state ADD COLUMN season TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN rain TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN snow TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN fog TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN smoke TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN crowd_density REAL;
      ALTER TABLE t_scene_environment_state ADD COLUMN temporary_dressing_json TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN temporary_prop_condition_json TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN lights_state TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN damage_state TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN fire_state TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN flood_state TEXT;
      ALTER TABLE t_scene_environment_state ADD COLUMN dust_state TEXT;
      -- A21: Add soft delete
      ALTER TABLE t_scene_environment_state ADD COLUMN deleted_at TEXT;
      -- A21: UNIQUE constraint for 1:1 scene cardinality
      CREATE UNIQUE INDEX IF NOT EXISTS idx_env_state_scene ON t_scene_environment_state(project_id, scene_id) WHERE scene_id IS NOT NULL AND deleted_at IS NULL;
      -- A21: Index on scene_id
      CREATE INDEX IF NOT EXISTS idx_env_state_scene_id ON t_scene_environment_state(scene_id);
    `,
    down: `
      -- A21 downgrade: remove added indexes and columns
      DROP INDEX IF EXISTS idx_env_state_scene;
      DROP INDEX IF EXISTS idx_env_state_scene_id;
      -- SQLite does not support DROP COLUMN before 3.35.0; columns remain but are unused
    `,
  },

  {
    id: 'm08a_a22_spatial_anchor_upgrade',
    description:
      'M08-A22: Upgrade t_spatial_anchor with structured spatial columns (type, position_x/y/z, orientation, dimensions, fixed, asset_ref, deleted_at)',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- A22: Add type column (replaces legacy anchor_type)
      ALTER TABLE t_spatial_anchor ADD COLUMN type TEXT;
      -- A22: Add structured position columns (replace legacy position_json)
      ALTER TABLE t_spatial_anchor ADD COLUMN position_x REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN position_y REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN position_z REAL;
      -- A22: Add orientation columns (Euler angles in degrees)
      ALTER TABLE t_spatial_anchor ADD COLUMN orientation_yaw REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN orientation_pitch REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN orientation_roll REAL;
      -- A22: Add dimensions columns (bounding box in meters)
      ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_width REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_height REAL;
      ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_depth REAL;
      -- A22: Add fixed flag (true = immovable structural element)
      ALTER TABLE t_spatial_anchor ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0;
      -- A22: Add asset reference (M04 Asset Engine stable reference)
      ALTER TABLE t_spatial_anchor ADD COLUMN asset_ref TEXT;
      -- A22: Add soft delete
      ALTER TABLE t_spatial_anchor ADD COLUMN deleted_at TEXT;

      -- A22: Migrate data from legacy columns
      UPDATE t_spatial_anchor SET type = anchor_type WHERE type IS NULL AND anchor_type IS NOT NULL;

      -- A22: Add new indexes
      CREATE INDEX IF NOT EXISTS idx_anchor_type_new ON t_spatial_anchor(type);
      CREATE INDEX IF NOT EXISTS idx_anchor_fixed ON t_spatial_anchor(project_id, fixed);
      CREATE INDEX IF NOT EXISTS idx_anchor_deleted ON t_spatial_anchor(deleted_at);
    `,
    down: `
      -- A22 downgrade: remove added indexes
      DROP INDEX IF EXISTS idx_anchor_type_new;
      DROP INDEX IF EXISTS idx_anchor_fixed;
      DROP INDEX IF EXISTS idx_anchor_deleted;
      -- SQLite does not support DROP COLUMN before 3.35.0; columns remain but are unused
    `,
  },

  {
    id: 'm08a_a23_blocking_preset_upgrade',
    description:
      'M08-A23: Upgrade t_blocking_preset with preview_data_json column and structured sub-tables (participant_slot, actor_mark, movement_path, action_axis, camera_setup, interaction_point, impact_point)',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- A23: Add preview_data_json column to t_blocking_preset
      ALTER TABLE t_blocking_preset ADD COLUMN preview_data_json TEXT;

      -- A23: t_blocking_participant_slot — structured participant slots
      CREATE TABLE IF NOT EXISTS t_blocking_participant_slot (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        label TEXT NOT NULL,
        role TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bps_preset ON t_blocking_participant_slot(preset_id);
      CREATE INDEX IF NOT EXISTS idx_bps_slot ON t_blocking_participant_slot(preset_id, slot_id);

      -- A23: t_blocking_actor_mark — actor marks per participant slot
      CREATE TABLE IF NOT EXISTS t_blocking_actor_mark (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        position_x REAL,
        position_y REAL,
        position_z REAL,
        facing_yaw REAL,
        facing_pitch REAL,
        facing_roll REAL,
        hold TEXT,
        time REAL,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bam_preset ON t_blocking_actor_mark(preset_id);
      CREATE INDEX IF NOT EXISTS idx_bam_slot ON t_blocking_actor_mark(preset_id, slot_id);

      -- A23: t_blocking_movement_path — movement paths per participant slot
      CREATE TABLE IF NOT EXISTS t_blocking_movement_path (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        ordered_points_json TEXT NOT NULL,
        direction TEXT,
        start_time REAL,
        end_time REAL,
        speed REAL,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bmp_preset ON t_blocking_movement_path(preset_id);
      CREATE INDEX IF NOT EXISTS idx_bmp_slot ON t_blocking_movement_path(preset_id, slot_id);

      -- A23: t_blocking_action_axis — action axes
      CREATE TABLE IF NOT EXISTS t_blocking_action_axis (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        start_x REAL NOT NULL,
        start_y REAL NOT NULL,
        start_z REAL,
        end_x REAL NOT NULL,
        end_y REAL NOT NULL,
        end_z REAL,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_baa_preset ON t_blocking_action_axis(preset_id);

      -- A23: t_blocking_camera_setup — camera setups
      CREATE TABLE IF NOT EXISTS t_blocking_camera_setup (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        camera_slot TEXT NOT NULL,
        position_x REAL,
        position_y REAL,
        position_z REAL,
        facing_yaw REAL,
        facing_pitch REAL,
        facing_roll REAL,
        target_position_json TEXT,
        shot_size TEXT,
        lens_ref TEXT,
        movement TEXT,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bcs_preset ON t_blocking_camera_setup(preset_id);
      CREATE INDEX IF NOT EXISTS idx_bcs_slot ON t_blocking_camera_setup(preset_id, camera_slot);

      -- A23: t_blocking_interaction_point — interaction points
      CREATE TABLE IF NOT EXISTS t_blocking_interaction_point (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        position_x REAL,
        position_y REAL,
        position_z REAL,
        participant_slot_ids_json TEXT NOT NULL,
        type TEXT,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bip_preset ON t_blocking_interaction_point(preset_id);

      -- A23: t_blocking_impact_point — impact points
      CREATE TABLE IF NOT EXISTS t_blocking_impact_point (
        id TEXT PRIMARY KEY NOT NULL,
        preset_id TEXT NOT NULL,
        position_x REAL,
        position_y REAL,
        position_z REAL,
        participant_slot_ids_json TEXT NOT NULL,
        type TEXT,
        notes TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bip2_preset ON t_blocking_impact_point(preset_id);
    `,
    down: `
      -- A23 downgrade: drop all sub-tables and indexes
      DROP INDEX IF EXISTS idx_bip2_preset;
      DROP TABLE IF EXISTS t_blocking_impact_point;

      DROP INDEX IF EXISTS idx_bip_preset;
      DROP TABLE IF EXISTS t_blocking_interaction_point;

      DROP INDEX IF EXISTS idx_bcs_slot;
      DROP INDEX IF EXISTS idx_bcs_preset;
      DROP TABLE IF EXISTS t_blocking_camera_setup;

      DROP INDEX IF EXISTS idx_baa_preset;
      DROP TABLE IF EXISTS t_blocking_action_axis;

      DROP INDEX IF EXISTS idx_bmp_slot;
      DROP INDEX IF EXISTS idx_bmp_preset;
      DROP TABLE IF EXISTS t_blocking_movement_path;

      DROP INDEX IF EXISTS idx_bam_slot;
      DROP INDEX IF EXISTS idx_bam_preset;
      DROP TABLE IF EXISTS t_blocking_actor_mark;

      DROP INDEX IF EXISTS idx_bps_slot;
      DROP INDEX IF EXISTS idx_bps_preset;
      DROP TABLE IF EXISTS t_blocking_participant_slot;

      -- SQLite does not support DROP COLUMN before 3.35.0; preview_data_json column remains but is unused
    `,
  },
  {
    id: 'm08a_a27_asset_link_unique_index_upgrade',
    description: 'M08-A27: Upgrade idx_link_db_entry_unique to include local_asset_id',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      DROP INDEX IF EXISTS idx_link_db_entry_unique;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_link_db_entry_unique ON t_asset_link(project_id, external_scope, external_entity_type, external_entity_id, local_asset_id);
    `,
    down: `
      DROP INDEX IF EXISTS idx_link_db_entry_unique;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_link_db_entry_unique ON t_asset_link(project_id, external_scope, external_entity_type, external_entity_id);
    `,
  },
  {
    id: 'm08a_a28_location_deleted_at',
    description:
      'M08-A28: Add deleted_at column and index to t_location — closes pre-existing schema gap where LocationRepository referenced deleted_at but the column was never created by any migration',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-A28: t_location deleted_at Schema Gap Fix
      -- =====================================================================
      -- The original m08_location_engine migration created t_location without
      -- deleted_at (comment: "NO archiveStatus/archivedAt — Location uses
      -- soft-delete via project lifecycle only"). A19 later added
      -- archive_status + archived_at but still omitted deleted_at.
      --
      -- Meanwhile, LocationRepository (extends RepositoryBase) has 7 SQL
      -- references to deleted_at (findById, findByArchiveStatus, archive,
      -- restoreFromArchive, reorder). RepositoryBase also references
      -- deleted_at in findById, findMany, softDelete, restoreFromDelete.
      --
      -- This migration closes the gap by adding the missing column + index,
      -- consistent with A21 (t_scene_environment_state) and A22
      -- (t_spatial_anchor) which both added deleted_at in their upgrades.
      -- =====================================================================

      ALTER TABLE t_location ADD COLUMN deleted_at TEXT;
      CREATE INDEX IF NOT EXISTS idx_location_deleted ON t_location(deleted_at);
    `,
    down: `
      DROP INDEX IF EXISTS idx_location_deleted;
      -- SQLite does not support DROP COLUMN before 3.35.0; deleted_at column remains but is unused
    `,
  },
  {
    id: 'm08a_a30_blocking_preset_deleted_at',
    description:
      'M08-A30: Add deleted_at column and index to t_blocking_preset — closes pre-existing schema gap where BlockingPresetRepository (extends RepositoryBase) referenced deleted_at in queries but the column was never created by any migration',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-A30: t_blocking_preset deleted_at Schema Gap Fix
      -- =====================================================================
      -- The original m08_blocking_engine migration created t_blocking_preset
      -- without deleted_at. The A23 upgrade (m08a_a23_blocking_preset_upgrade)
      -- added sub-tables and preview_data_json but also omitted deleted_at.
      --
      -- Meanwhile, BlockingPresetRepository (extends RepositoryBase) references
      -- deleted_at in findByIdAndProject, findByLocationId, existsByIdAndProject,
      -- update, softDelete, restoreFromDelete. RepositoryBase also references
      -- deleted_at in findById, findMany.
      --
      -- This migration closes the gap by adding the missing column + index,
      -- consistent with A21 (t_scene_environment_state), A22 (t_spatial_anchor),
      -- and A28 (t_location) which all added deleted_at.
      -- =====================================================================

      ALTER TABLE t_blocking_preset ADD COLUMN deleted_at TEXT;
      CREATE INDEX IF NOT EXISTS idx_blocking_deleted ON t_blocking_preset(deleted_at);
    `,
    down: `
      DROP INDEX IF EXISTS idx_blocking_deleted;
      -- SQLite does not support DROP COLUMN before 3.35.0; deleted_at column remains but is unused
    `,
  },
  {
    id: 'm08b_b01_world_spatial_foundation',
    description:
      'M08-B01: Create t_world_map, t_region, t_spatial_area, t_spatial_relation tables for World Spatial Data Foundation',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-B01: World Spatial Data Foundation
      -- Hierarchy: WorldMap → Region → SpatialArea
      -- Relations: SpatialRelation (directional, between SpatialAreas)
      -- Coordinate system: LOGICAL_2D only (x=east-west, y=north-south, meters)
      -- JSON columns stored as TEXT, parsed in repository layer
      -- =====================================================================

      -- WorldMap: top-level spatial container for a Project
      -- A Project can have multiple WorldMaps (e.g., different floors or timelines)
      CREATE TABLE IF NOT EXISTS t_world_map (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        name              TEXT NOT NULL,
        coord_system      TEXT NOT NULL DEFAULT 'LOGICAL_2D',
        status            TEXT NOT NULL DEFAULT 'DRAFT',
        extent_json       TEXT,
        description       TEXT,
        metadata          TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_world_map_project ON t_world_map(project_id);
      CREATE INDEX IF NOT EXISTS idx_world_map_status ON t_world_map(status);
      CREATE INDEX IF NOT EXISTS idx_world_map_project_status ON t_world_map(project_id, status);
      CREATE INDEX IF NOT EXISTS idx_world_map_sort ON t_world_map(project_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_world_map_name ON t_world_map(name);
      CREATE INDEX IF NOT EXISTS idx_world_map_deleted ON t_world_map(deleted_at);

      -- Region: sub-division of a WorldMap
      -- Examples: District, Neighborhood, Campus, Zone
      CREATE TABLE IF NOT EXISTS t_region (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        world_map_id      TEXT NOT NULL,
        name              TEXT NOT NULL,
        type              TEXT NOT NULL DEFAULT 'DISTRICT',
        extent_json       TEXT,
        description       TEXT,
        metadata          TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_region_project ON t_region(project_id);
      CREATE INDEX IF NOT EXISTS idx_region_world_map ON t_region(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_region_type ON t_region(type);
      CREATE INDEX IF NOT EXISTS idx_region_world_map_type ON t_region(world_map_id, type);
      CREATE INDEX IF NOT EXISTS idx_region_sort ON t_region(world_map_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_region_name ON t_region(name);
      CREATE INDEX IF NOT EXISTS idx_region_deleted ON t_region(deleted_at);

      -- SpatialArea: a named area within a Region
      -- Examples: Building, Room, Floor, Outdoor Space, Landmark
      -- position_json: SpatialPosition {x, y, z?} in LOGICAL_2D meters
      -- extent_json: WorldMapExtent {minX, minY, maxX, maxY} in LOGICAL_2D meters
      CREATE TABLE IF NOT EXISTS t_spatial_area (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        region_id         TEXT NOT NULL,
        world_map_id      TEXT NOT NULL,
        name              TEXT NOT NULL,
        type              TEXT NOT NULL DEFAULT 'BUILDING',
        position_json     TEXT,
        extent_json       TEXT,
        description       TEXT,
        metadata          TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (region_id) REFERENCES t_region(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_spatial_area_project ON t_spatial_area(project_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_region ON t_spatial_area(region_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_world_map ON t_spatial_area(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_type ON t_spatial_area(type);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_region_type ON t_spatial_area(region_id, type);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_sort ON t_spatial_area(region_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_name ON t_spatial_area(name);
      CREATE INDEX IF NOT EXISTS idx_spatial_area_deleted ON t_spatial_area(deleted_at);

      -- SpatialRelation: directional relationship between two SpatialAreas
      -- direction: NORTH/SOUTH/EAST/WEST/ADJACENT/CONTAINS/CONNECTS etc.
      -- Self-reference prevented at service layer (sourceAreaId !== targetAreaId)
      CREATE TABLE IF NOT EXISTS t_spatial_relation (
        id                TEXT PRIMARY KEY NOT NULL,
        project_id        TEXT NOT NULL,
        world_map_id      TEXT NOT NULL,
        source_area_id    TEXT NOT NULL,
        target_area_id    TEXT NOT NULL,
        direction         TEXT NOT NULL,
        distance          REAL,
        label             TEXT,
        description       TEXT,
        metadata          TEXT,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at        TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE,
        FOREIGN KEY (source_area_id) REFERENCES t_spatial_area(id) ON DELETE CASCADE,
        FOREIGN KEY (target_area_id) REFERENCES t_spatial_area(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_project ON t_spatial_relation(project_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_world_map ON t_spatial_relation(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_source ON t_spatial_relation(source_area_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_target ON t_spatial_relation(target_area_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_direction ON t_spatial_relation(direction);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_source_direction ON t_spatial_relation(source_area_id, direction);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_target_direction ON t_spatial_relation(target_area_id, direction);
      CREATE INDEX IF NOT EXISTS idx_spatial_relation_deleted ON t_spatial_relation(deleted_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_spatial_relation;
      DROP TABLE IF EXISTS t_spatial_area;
      DROP TABLE IF EXISTS t_region;
      DROP TABLE IF EXISTS t_world_map;
    `,
  },
  {
    id: 'm08b_b02_location_spatial_integration',
    description:
      'M08-B02: Add spatial_area_id column to t_location for Location↔SpatialArea binding — Location can be bound to a SpatialArea for spatial context queries',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-B02: Location Spatial Integration
      -- =====================================================================
      -- Adds spatial_area_id to t_location, enabling Location↔SpatialArea binding.
      -- A Location can be bound to at most one SpatialArea (1:1 nullable FK).
      -- Unbound Locations have spatial_area_id = NULL.
      --
      -- FK validation is enforced at service layer (not DB-level FK constraint),
      -- consistent with A19/A28 ALTER TABLE pattern in this codebase.
      -- Delete guard: SpatialAreaService.deleteSpatialArea checks for bound
      -- Locations before allowing deletion (E_0507).
      -- =====================================================================

      ALTER TABLE t_location ADD COLUMN spatial_area_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_location_spatial_area ON t_location(spatial_area_id);
      CREATE INDEX IF NOT EXISTS idx_location_project_spatial_area ON t_location(project_id, spatial_area_id);
    `,
    down: `
      DROP INDEX IF EXISTS idx_location_project_spatial_area;
      DROP INDEX IF EXISTS idx_location_spatial_area;
      -- SQLite does not support DROP COLUMN before 3.35.0; spatial_area_id column remains but is unused
    `,
  },
  {
    id: 'm08b_b04_coordinate_scale',
    description:
      'M08-B04: Add scale_json column to t_world_map for MapScale persistence — enables scale/calibration storage per WorldMap',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-B04: Coordinate/Scale
      -- =====================================================================
      -- Adds scale_json to t_world_map, enabling MapScale persistence.
      -- A WorldMap with scale_json = NULL is "uncalibrated" (default).
      -- scale_json stores the MapScale object as JSON:
      --   { "metersPerUnit": 1.0, "unit": "METER", "label": "1 m = 1 unit" }
      --
      -- Backward-compatible: existing rows have scale_json = NULL.
      -- No FK constraint — scale_json is a JSON value column.
      -- =====================================================================

      ALTER TABLE t_world_map ADD COLUMN scale_json TEXT;
    `,
    down: `
      -- SQLite does not support DROP COLUMN before 3.35.0; scale_json column remains but is unused
    `,
  },
  {
    id: 'm08b_b07_terrain_normalization',
    description:
      'M08-B07: Create t_terrain and t_terrain_source tables for Terrain Normalization — one Terrain per WorldMap, source provenance tracking',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-B07: Terrain Normalization
      -- =====================================================================
      -- t_terrain: one normalized terrain per WorldMap (0..1)
      -- Stores the B07 normalization output: canonical bounds, model/heightmap
      -- metadata, and B04 scale (read-only copy).
      --
      -- Design:
      -- - One terrain per WorldMap (UNIQUE world_map_id)
      -- - project_id FK for cascade delete and project-scoped queries
      -- - world_map_id FK to t_world_map for referential integrity
      -- - status: PENDING / NORMALIZED / FAILED
      -- - JSON columns for structured data (model, heightmap, bounds, scale)
      -- - Soft delete (deleted_at) consistent with RepositoryBase pattern
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_terrain (
        id                    TEXT PRIMARY KEY NOT NULL,
        project_id            TEXT NOT NULL,
        world_map_id          TEXT NOT NULL,
        status                TEXT NOT NULL DEFAULT 'PENDING',
        normalization_version TEXT NOT NULL,
        model_json            TEXT,
        heightmap_json        TEXT,
        canonical_bounds_json TEXT,
        world_map_scale_json  TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at            TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_terrain_world_map ON t_terrain(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_project ON t_terrain(project_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_status ON t_terrain(status);
      CREATE INDEX IF NOT EXISTS idx_terrain_deleted ON t_terrain(deleted_at);

      -- =====================================================================
      -- t_terrain_source: provenance tracking for terrain sources
      -- Tracks which source assets contributed to a terrain and their
      -- normalization metadata. Used for lifecycle remapping (Clone/Import).
      --
      -- Design:
      -- - UNIQUE(terrain_id, source_asset_id): one source per terrain
      -- - source_asset_id FK to t_asset for referential integrity
      -- - source_type: MODEL / HEIGHTMAP
      -- - source_hash_sha256: content hash for provenance/determinism
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_terrain_source (
        id                    TEXT PRIMARY KEY NOT NULL,
        project_id            TEXT NOT NULL,
        terrain_id            TEXT NOT NULL,
        source_asset_id       TEXT NOT NULL,
        source_type           TEXT NOT NULL,
        adapter_id            TEXT NOT NULL,
        source_hash_sha256    TEXT NOT NULL,
        normalization_version TEXT NOT NULL,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE CASCADE,
        FOREIGN KEY (source_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_terrain_source_terrain ON t_terrain_source(terrain_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_source_project ON t_terrain_source(project_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_source_asset ON t_terrain_source(source_asset_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_terrain_source_unique ON t_terrain_source(terrain_id, source_asset_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_terrain_source;
      DROP TABLE IF EXISTS t_terrain;
    `,
  },
  {
    id: 'm08b_b08_terrain_editing',
    description:
      'M08-B08: Add terrain editing support — elevation mapping, edit regions, edit operations, region semantics',
    scope: DATABASE_SCOPES.PROJECT,
    up: `
      -- =====================================================================
      -- M08-B08: Terrain Editing
      -- =====================================================================
      -- Adds editable terrain state on top of B07 immutable base terrain.
      -- B07 base (model_json, heightmap_json, canonical_bounds_json) remains
      -- IMMUTABLE — B08 operations overlay declarative edits.
      --
      -- Design:
      -- - elevation_mapping_json: converts heightmap pixel values to meters
      -- - t_terrain_edit_region: terrain-scoped spatial subdivisions
      -- - t_terrain_edit_operation: declarative edit operations (elevation/flatten/slope)
      -- - t_terrain_region_semantics: semantic layers per region (water/vegetation/infra/passability)
      --
      -- BOUNDARY: No mesh mutation, no derived binary, no Undo/Redo, no B09 entities.
      -- =====================================================================

      -- Add elevation mapping to t_terrain (1:1 with terrain, no separate table needed)
      ALTER TABLE t_terrain ADD COLUMN elevation_mapping_json TEXT;

      -- =====================================================================
      -- t_terrain_edit_region: terrain-scoped spatial subdivisions
      -- =====================================================================
      -- A region is a named area within a terrain for applying edits.
      -- projectId + terrainId scoped (NOT WorldMap Region from B01).
      -- extent_json: 2D bounding box in canonical Y-up meters.
      -- Soft delete (deleted_at) consistent with RepositoryBase pattern.
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_terrain_edit_region (
        id                    TEXT PRIMARY KEY NOT NULL,
        project_id            TEXT NOT NULL,
        terrain_id            TEXT NOT NULL,
        name                  TEXT NOT NULL,
        type                  TEXT NOT NULL DEFAULT 'ZONE',
        extent_json           TEXT,
        description           TEXT,
        metadata              TEXT,
        sort_order            INTEGER NOT NULL DEFAULT 0,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at            TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_region_terrain ON t_terrain_edit_region(terrain_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_region_project ON t_terrain_edit_region(project_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_region_deleted ON t_terrain_edit_region(deleted_at);

      -- =====================================================================
      -- t_terrain_edit_operation: declarative terrain edit operations
      -- =====================================================================
      -- Represents CURRENT edit state, not undo history or event sourcing.
      -- sort_order determines deterministic application order.
      -- region_id is nullable: null = applies to entire terrain.
      -- enabled: disabled operations are skipped during state computation.
      -- parameters_json: strictly validated per operation_type.
      --
      -- B07 base terrain is IMMUTABLE — operations overlay on top.
      -- For model terrain: operations are declarative intent, NOT mesh vertex edits.
      -- For heightmap: ElevationMapping on t_terrain required for meter-based ops.
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_terrain_edit_operation (
        id                    TEXT PRIMARY KEY NOT NULL,
        project_id            TEXT NOT NULL,
        terrain_id            TEXT NOT NULL,
        region_id             TEXT,
        operation_type        TEXT NOT NULL,
        parameters_json       TEXT NOT NULL,
        sort_order            INTEGER NOT NULL DEFAULT 0,
        enabled               INTEGER NOT NULL DEFAULT 1,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at            TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE CASCADE,
        FOREIGN KEY (region_id) REFERENCES t_terrain_edit_region(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_operation_terrain ON t_terrain_edit_operation(terrain_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_operation_project ON t_terrain_edit_operation(project_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_operation_region ON t_terrain_edit_operation(region_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_operation_type ON t_terrain_edit_operation(operation_type);
      CREATE INDEX IF NOT EXISTS idx_terrain_edit_operation_deleted ON t_terrain_edit_operation(deleted_at);

      -- =====================================================================
      -- t_terrain_region_semantics: semantic layers per edit region
      -- =====================================================================
      -- One semantics record per region (1:1 with t_terrain_edit_region).
      -- Contains typed semantic facts for B09 consumption.
      -- All fields are nullable — a region may have only passability, or only
      -- vegetation, or any combination.
      -- No soft delete — cascade deleted with region.
      -- =====================================================================

      CREATE TABLE IF NOT EXISTS t_terrain_region_semantics (
        id                                TEXT PRIMARY KEY NOT NULL,
        project_id                        TEXT NOT NULL,
        terrain_id                        TEXT NOT NULL,
        region_id                         TEXT NOT NULL,
        water_type                        TEXT,
        water_surface_elevation_meters    REAL,
        water_metadata                    TEXT,
        vegetation_category               TEXT,
        vegetation_density                REAL,
        vegetation_metadata               TEXT,
        infrastructure_type               TEXT,
        infrastructure_metadata           TEXT,
        passability                       TEXT,
        semantic_type                     TEXT,
        created_at                        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at                        TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE CASCADE,
        FOREIGN KEY (region_id) REFERENCES t_terrain_edit_region(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_terrain_region_semantics_region ON t_terrain_region_semantics(region_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_region_semantics_terrain ON t_terrain_region_semantics(terrain_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_region_semantics_project ON t_terrain_region_semantics(project_id);
      CREATE INDEX IF NOT EXISTS idx_terrain_region_semantics_passability ON t_terrain_region_semantics(passability);
      CREATE INDEX IF NOT EXISTS idx_terrain_region_semantics_semantic_type ON t_terrain_region_semantics(semantic_type);
    `,
    down: `
      DROP TABLE IF EXISTS t_terrain_region_semantics;
      DROP TABLE IF EXISTS t_terrain_edit_operation;
      DROP TABLE IF EXISTS t_terrain_edit_region;
      -- SQLite does not support DROP COLUMN before 3.35.0; elevation_mapping_json column remains but is unused
    `,
  },
  {
    id: 'm08b_b09_place_landmark',
    scope: DATABASE_SCOPES.PROJECT,
    description:
      'M08-B09: Create t_place table for Place/Landmark/MapFeature entities — enables named positioned features on WorldMap with optional Location and Terrain references',
    up: `
      -- t_place: Named, positioned features on a WorldMap.
      -- B09 scope: Place IS the MapFeature. Single table for all Place/POI/Landmark types.
      -- Position: SpatialPosition (x/y required, z optional, meters, Y-up) stored as JSON.
      -- Location relation: optional FK to t_location with provenance tracking (MANUAL/COPIED/IMPORTED).
      -- Terrain relation: optional FK to t_terrain / t_terrain_edit_region — read reference only.
      -- WorldMap hierarchy: world_map_id (required), region_id (optional).
      -- Soft delete: deleted_at IS NULL = active.
      CREATE TABLE IF NOT EXISTS t_place (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        world_map_id TEXT NOT NULL,
        region_id TEXT,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'CUSTOM',
        description TEXT,
        position_json TEXT,
        location_id TEXT,
        location_provenance TEXT,
        terrain_id TEXT,
        terrain_region_id TEXT,
        metadata TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT,
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE,
        FOREIGN KEY (region_id) REFERENCES t_region(id) ON DELETE SET NULL,
        FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE SET NULL,
        FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE SET NULL,
        FOREIGN KEY (terrain_region_id) REFERENCES t_terrain_edit_region(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_place_project ON t_place(project_id);
      CREATE INDEX IF NOT EXISTS idx_place_world_map ON t_place(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_place_region ON t_place(region_id);
      CREATE INDEX IF NOT EXISTS idx_place_type ON t_place(type);
      CREATE INDEX IF NOT EXISTS idx_place_world_map_type ON t_place(world_map_id, type);
      CREATE INDEX IF NOT EXISTS idx_place_location ON t_place(location_id);
      CREATE INDEX IF NOT EXISTS idx_place_terrain ON t_place(terrain_id);
      CREATE INDEX IF NOT EXISTS idx_place_terrain_region ON t_place(terrain_region_id);
      CREATE INDEX IF NOT EXISTS idx_place_sort ON t_place(world_map_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_place_name ON t_place(name);
      CREATE INDEX IF NOT EXISTS idx_place_deleted ON t_place(deleted_at);
    `,
    down: `
      DROP TABLE IF EXISTS t_place;
    `,
  },
  {
    id: 'm08b_b11_route_waypoint',
    scope: DATABASE_SCOPES.PROJECT,
    description:
      'M08-B11: Create t_route and t_waypoint — stable-ID Route/Waypoint entities on a WorldMap (AUTO or HAND_DRAWN), with explicit waypoint order',
    up: `
      -- t_route: an ordered path on a WorldMap.
      -- distance_meters is derived truth (sum of 2D segment lengths over waypoints),
      -- recomputed by the service on every waypoint change. ETA is NOT stored (B12 derives it).
      -- planning_json: provenance of AUTO plans (algorithm, grid cell, crossed constrained regions).
      -- Soft delete: deleted_at IS NULL = active.
      CREATE TABLE IF NOT EXISTS t_route (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        world_map_id TEXT NOT NULL,
        name TEXT NOT NULL,
        route_type TEXT NOT NULL DEFAULT 'HAND_DRAWN',
        transport_mode TEXT NOT NULL DEFAULT 'WALK',
        distance_meters REAL NOT NULL DEFAULT 0,
        planning_json TEXT,
        description TEXT,
        metadata TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT,
        CHECK (route_type IN ('AUTO', 'HAND_DRAWN')),
        CHECK (distance_meters >= 0),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_route_project ON t_route(project_id);
      CREATE INDEX IF NOT EXISTS idx_route_world_map ON t_route(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_route_sort ON t_route(world_map_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_route_type ON t_route(route_type);
      CREATE INDEX IF NOT EXISTS idx_route_deleted ON t_route(deleted_at);

      -- t_waypoint: stable-ID point on a route. "sequence" is the explicit 0-based order
      -- (kept contiguous by the service); never an array index, never a UI coordinate string.
      -- place_id: optional link to a Place (SET NULL if the Place row is hard-deleted).
      CREATE TABLE IF NOT EXISTS t_waypoint (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        route_id TEXT NOT NULL,
        world_map_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        position_json TEXT NOT NULL,
        name TEXT,
        place_id TEXT,
        metadata TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (sequence >= 0),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
        FOREIGN KEY (route_id) REFERENCES t_route(id) ON DELETE CASCADE,
        FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE,
        FOREIGN KEY (place_id) REFERENCES t_place(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_waypoint_route_seq ON t_waypoint(route_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_waypoint_project ON t_waypoint(project_id);
      CREATE INDEX IF NOT EXISTS idx_waypoint_world_map ON t_waypoint(world_map_id);
      CREATE INDEX IF NOT EXISTS idx_waypoint_place ON t_waypoint(place_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_waypoint;
      DROP TABLE IF EXISTS t_route;
    `,
  },
  {
    id: 'm08b_b12_transport_speed_profile',
    scope: DATABASE_SCOPES.PROJECT,
    description:
      'M08-B12: Create t_transport_speed_profile — Project-scoped transport speeds (meters per second) used to derive route ETA',
    up: `
      -- t_transport_speed_profile: a Project's explicit speed for one transport mode.
      -- Project-scoped preference/domain data (NOT WorldMap export truth, NEVER Global DB).
      -- speed_meters_per_second is the only stored unit (finite, > 0). A mode with no row
      -- falls back to the centrally defined configurable default (CUSTOM has none).
      -- One row per (project, mode): CUSTOM therefore holds the project's single custom speed.
      CREATE TABLE IF NOT EXISTS t_transport_speed_profile (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        transport_mode TEXT NOT NULL,
        speed_meters_per_second REAL NOT NULL,
        label TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (speed_meters_per_second > 0),
        CHECK (transport_mode IN ('WALK', 'HORSE', 'CAR', 'TRAIN', 'FLIGHT', 'SHIP', 'CUSTOM')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_transport_speed_project_mode ON t_transport_speed_profile(project_id, transport_mode);
      CREATE INDEX IF NOT EXISTS idx_transport_speed_project ON t_transport_speed_profile(project_id);
    `,
    down: `
      DROP TABLE IF EXISTS t_transport_speed_profile;
    `,
  },
];

/** Get all migrations for a specific scope */
export function getMigrationsForScope(scope: string): MigrationDefinition[] {
  switch (scope) {
    case DATABASE_SCOPES.APP_REGISTRY:
      return [...REGISTRY_MIGRATIONS, PRE_M14_WORKSPACE_STATE_MIGRATION];
    case DATABASE_SCOPES.GLOBAL:
      return [...GLOBAL_MIGRATIONS, PRE_M14_LIBRARY_CATALOG_MIGRATION];
    case DATABASE_SCOPES.PROJECT:
      return [
        ...PROJECT_MIGRATIONS,
        M09_PROMPT_WORKSPACE_MIGRATION,
        M10_PORTFOLIO_PRODUCTION_MIGRATION,
        M10_PORTFOLIO_WORKSPACE_MIGRATION,
        M10_PORTFOLIO_CHARACTER_MIGRATION,
        M10_PORTFOLIO_DIRECTOR_MIGRATION,
        M10_PORTFOLIO_GENERATION_MIGRATION,
        M11_WORKFLOW_MIGRATION,
        M13_EXECUTION_MIGRATION,
        PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION,
        PRE_M14_CHARACTER_RELATION_MIGRATION,
        PRE_M14_STORY_CAST_MIGRATION,
        PRE_M14_WORK_LINK_MIGRATION,
        PRE_M14_WRITING_DESK_MIGRATION,
        PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION,
        CR07_WORLD_MAP_SPATIAL_MIGRATION,
        M14_CHARACTER_PROFILE_MIGRATION,
        M14_CHARACTER_COLLECTION_SCOPE_MIGRATION,
        M14_CHARACTER_ACTION_LINK_MIGRATION,
        M14_WORK_LIBRARY_ENTRY_MIGRATION,
        M15_GEMINI_EXCHANGE_MIGRATION,
        M16_CREATIVE_CANDIDATES_MIGRATION,
        M17_GEMINI_CREATIVE_RUN_MIGRATION,
        M18_FILM_COVERAGE_DAILIES_MIGRATION,
        M20_ASSEMBLY_CUT_MIGRATION,
      ];
    default:
      return [];
  }
}

/** Get all builtin migrations */
export function getAllBuiltinMigrations(): MigrationDefinition[] {
  return [
    ...REGISTRY_MIGRATIONS,
    PRE_M14_WORKSPACE_STATE_MIGRATION,
    ...GLOBAL_MIGRATIONS,
    PRE_M14_LIBRARY_CATALOG_MIGRATION,
    ...PROJECT_MIGRATIONS,
    M09_PROMPT_WORKSPACE_MIGRATION,
    M10_PORTFOLIO_PRODUCTION_MIGRATION,
    M10_PORTFOLIO_WORKSPACE_MIGRATION,
    M10_PORTFOLIO_CHARACTER_MIGRATION,
    M10_PORTFOLIO_DIRECTOR_MIGRATION,
    M10_PORTFOLIO_GENERATION_MIGRATION,
    M11_WORKFLOW_MIGRATION,
    M13_EXECUTION_MIGRATION,
    PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION,
    PRE_M14_CHARACTER_RELATION_MIGRATION,
    PRE_M14_STORY_CAST_MIGRATION,
    PRE_M14_WORK_LINK_MIGRATION,
    PRE_M14_WRITING_DESK_MIGRATION,
    PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION,
    CR07_WORLD_MAP_SPATIAL_MIGRATION,
    M14_CHARACTER_PROFILE_MIGRATION,
    M14_CHARACTER_COLLECTION_SCOPE_MIGRATION,
    M14_CHARACTER_ACTION_LINK_MIGRATION,
    M14_WORK_LIBRARY_ENTRY_MIGRATION,
    M15_GEMINI_EXCHANGE_MIGRATION,
    M16_CREATIVE_CANDIDATES_MIGRATION,
    M17_GEMINI_CREATIVE_RUN_MIGRATION,
    M18_FILM_COVERAGE_DAILIES_MIGRATION,
    M20_ASSEMBLY_CUT_MIGRATION,
  ];
}
