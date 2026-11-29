/**
 * Generation Provenance Repository
 *
 * Data access layer for GenerationProvenance entities in project.db.
 * Provider-neutral record of how an Asset was generated.
 * 1:1 with Asset.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { GenerationProvenance, CreateGenerationProvenanceInput } from './types';

export class GenerationProvenanceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_generation_provenance';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): GenerationProvenance {
    return {
      id: row['id'] as string,
      assetId: row['asset_id'] as string,
      projectId: row['project_id'] as string,
      providerId: row['provider_id'] as string | null,
      modelProfileId: row['model_profile_id'] as string | null,
      generationTaskId: row['generation_task_id'] as string | null,
      generationType: row['generation_type'] as string,
      prompt: row['prompt'] as string | null,
      negativePrompt: row['negative_prompt'] as string | null,
      seed: row['seed'] as number | null,
      parameters: row['parameters'] as string | null,
      sourceProjectId: row['source_project_id'] as string | null,
      sourceStoryId: row['source_story_id'] as string | null,
      sourceSceneId: row['source_scene_id'] as string | null,
      sourceCharacterId: row['source_character_id'] as string | null,
      sourceShotId: row['source_shot_id'] as string | null,
      sourceAssetIds: row['source_asset_ids'] as string | null,
      providerRequestId: row['provider_request_id'] as string | null,
      createdAt: row['created_at'] as string,
    };
  }

  findById(id: string): GenerationProvenance | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByAssetId(assetId: string): GenerationProvenance | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE asset_id = ?`)
      .get(assetId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByProjectId(projectId: string, limit = 100, offset = 0): GenerationProvenance[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(projectId, limit, offset) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  create(input: CreateGenerationProvenanceInput): GenerationProvenance {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (
          id, asset_id, project_id, provider_id, model_profile_id, generation_task_id,
          generation_type, prompt, negative_prompt, seed, parameters,
          source_project_id, source_story_id, source_scene_id, source_character_id,
          source_shot_id, source_asset_ids, provider_request_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.assetId,
        input.projectId,
        input.providerId ?? null,
        input.modelProfileId ?? null,
        input.generationTaskId ?? null,
        input.generationType,
        input.prompt ?? null,
        input.negativePrompt ?? null,
        input.seed ?? null,
        input.parameters ?? null,
        input.sourceProjectId ?? null,
        input.sourceStoryId ?? null,
        input.sourceSceneId ?? null,
        input.sourceCharacterId ?? null,
        input.sourceShotId ?? null,
        input.sourceAssetIds ?? null,
        input.providerRequestId ?? null,
        now,
      );

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
        `Created provenance not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  deleteByAssetId(assetId: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE asset_id = ?`).run(assetId);
    return result.changes > 0;
  }
}
