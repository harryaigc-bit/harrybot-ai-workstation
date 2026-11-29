/**
 * Project AI Settings Repository
 *
 * Data access layer for ProjectAISettings in project.db.
 * 1:1 relationship with Project — each project has exactly one AI settings record.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Entity Types ----

export interface ProjectAISettings {
  readonly id: string;
  readonly projectId: string;
  readonly defaultTextModelProfileId: string | null;
  readonly defaultImageModelProfileId: string | null;
  readonly defaultVideoModelProfileId: string | null;
  readonly defaultVisionModelProfileId: string | null;
  readonly defaultAudioModelProfileId: string | null;
  readonly routingMode: string;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateProjectAISettingsInput {
  readonly projectId: string;
  readonly defaultTextModelProfileId?: string;
  readonly defaultImageModelProfileId?: string;
  readonly defaultVideoModelProfileId?: string;
  readonly defaultVisionModelProfileId?: string;
  readonly defaultAudioModelProfileId?: string;
  readonly routingMode?: string;
  readonly metadata?: string;
}

export interface UpdateProjectAISettingsInput {
  readonly defaultTextModelProfileId?: string | null;
  readonly defaultImageModelProfileId?: string | null;
  readonly defaultVideoModelProfileId?: string | null;
  readonly defaultVisionModelProfileId?: string | null;
  readonly defaultAudioModelProfileId?: string | null;
  readonly routingMode?: string;
  readonly metadata?: string | null;
}

/** Valid routing modes */
const VALID_ROUTING_MODES: readonly string[] = ['MANUAL', 'DEFAULT', 'AUTO_RESERVED'];

// ---- Repository ----

export class ProjectAISettingsRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_project_ai_settings';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ProjectAISettings {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      defaultTextModelProfileId: row['default_text_model_profile_id'] as string | null,
      defaultImageModelProfileId: row['default_image_model_profile_id'] as string | null,
      defaultVideoModelProfileId: row['default_video_model_profile_id'] as string | null,
      defaultVisionModelProfileId: row['default_vision_model_profile_id'] as string | null,
      defaultAudioModelProfileId: row['default_audio_model_profile_id'] as string | null,
      routingMode: row['routing_mode'] as string,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  /** Get AI settings by project ID */
  getByProjectId(projectId: string): ProjectAISettings | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE project_id = ?`)
      .get(projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Create AI settings for a project */
  create(input: CreateProjectAISettingsInput): ProjectAISettings {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const routingMode = input.routingMode ?? 'DEFAULT';

    if (!VALID_ROUTING_MODES.includes(routingMode)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_AI_SETTINGS_INVALID,
        `Invalid routing mode: ${routingMode}. Valid modes: ${VALID_ROUTING_MODES.join(', ')}`,
        { routingMode },
      );
    }

    const sql = `INSERT INTO ${this.tableName} (
      id, project_id, default_text_model_profile_id, default_image_model_profile_id,
      default_video_model_profile_id, default_vision_model_profile_id,
      default_audio_model_profile_id, routing_mode, metadata, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    try {
      this.db
        .prepare(sql)
        .run(
          id,
          input.projectId,
          input.defaultTextModelProfileId ?? null,
          input.defaultImageModelProfileId ?? null,
          input.defaultVideoModelProfileId ?? null,
          input.defaultVisionModelProfileId ?? null,
          input.defaultAudioModelProfileId ?? null,
          routingMode,
          input.metadata ?? null,
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          DB_ERROR_CODES.RECORD_ALREADY_EXISTS,
          `AI settings already exist for project: ${input.projectId}`,
          { projectId: input.projectId },
        );
      }
      if (message.includes('FOREIGN KEY constraint failed')) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
          `Project not found for AI settings: ${input.projectId}`,
          { projectId: input.projectId },
        );
      }
      throw new HairuiboError(
        DB_ERROR_CODES.REGISTRY_WRITE_FAILED,
        `Failed to create AI settings: ${message}`,
        { projectId: input.projectId },
      );
    }

    const created = this.getByProjectId(input.projectId);
    if (created === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Created AI settings not found for project: ${input.projectId}`,
        { projectId: input.projectId },
      );
    }
    return created;
  }

  /** Update AI settings for a project */
  update(projectId: string, input: UpdateProjectAISettingsInput): ProjectAISettings {
    const existing = this.getByProjectId(projectId);
    if (existing === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `AI settings not found for project: ${projectId}`,
        { projectId },
      );
    }

    const now = new Date().toISOString();
    const values: Record<string, unknown> = { updated_at: now };

    if (input.defaultTextModelProfileId !== undefined)
      values['default_text_model_profile_id'] = input.defaultTextModelProfileId;
    if (input.defaultImageModelProfileId !== undefined)
      values['default_image_model_profile_id'] = input.defaultImageModelProfileId;
    if (input.defaultVideoModelProfileId !== undefined)
      values['default_video_model_profile_id'] = input.defaultVideoModelProfileId;
    if (input.defaultVisionModelProfileId !== undefined)
      values['default_vision_model_profile_id'] = input.defaultVisionModelProfileId;
    if (input.defaultAudioModelProfileId !== undefined)
      values['default_audio_model_profile_id'] = input.defaultAudioModelProfileId;
    if (input.routingMode !== undefined) {
      if (!VALID_ROUTING_MODES.includes(input.routingMode)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_AI_SETTINGS_INVALID,
          `Invalid routing mode: ${input.routingMode}`,
          { routingMode: input.routingMode },
        );
      }
      values['routing_mode'] = input.routingMode;
    }
    if (input.metadata !== undefined) values['metadata'] = input.metadata;

    const setClauses = Object.keys(values)
      .map((key) => `${key} = ?`)
      .join(', ');
    const sql = `UPDATE ${this.tableName} SET ${setClauses} WHERE project_id = ?`;
    this.db.prepare(sql).run(...Object.keys(values).map((key) => values[key]), projectId);

    return assertDefined(
      this.getByProjectId(projectId),
      'Expected defined value (this.getByProjectId(projectId)) in project-ai-settings-repository.ts',
    );
  }

  /** Delete AI settings for a project (used during hard delete) */
  deleteByProjectId(projectId: string): void {
    const sql = `DELETE FROM ${this.tableName} WHERE project_id = ?`;
    this.db.prepare(sql).run(projectId);
  }
}
