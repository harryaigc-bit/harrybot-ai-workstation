/**
 * AI Model Profile Repository
 *
 * Manages AI model profiles in the AppRegistry database.
 * Each model belongs to a provider and declares its capabilities.
 *
 * Key design decisions:
 * - capabilities: JSON array of AIModelCapability strings (e.g., ["TEXT_GENERATION", "STREAMING"])
 * - parameterSchema: JSON AIParameterSchema for dynamic UI rendering
 * - M02 does NOT hardcode vendor-specific parameters
 * - Model ID is the vendor's model ID, not our business ID
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity, nowIso } from '../repositories';
import { AI_MODEL_CAPABILITIES, type AIModelCapability } from '@hairuibo/shared-types';
import { HairuiboError, AI_ERROR_CODES } from '@hairuibo/error-codes';

/** AI Model Profile entity */
export interface AIModelProfile extends BaseEntity {
  readonly providerId: string;
  readonly modelId: string; // Vendor model ID (e.g., "gpt-4o", "MiniMax-Text-01")
  readonly displayName: string;
  readonly modelFamily: string | null;
  readonly enabled: boolean;
  readonly capabilities: string; // JSON array of AIModelCapability strings
  readonly parameterSchema: string | null; // JSON AIParameterSchema
  readonly limits: string | null; // JSON: { maxTokens, contextWindow, rateLimits, ... }
  readonly pricingMetadata: string | null; // JSON: pricing info (optional)
  readonly qualityMetadata: string | null; // JSON: quality benchmarks (optional)
  readonly routingMetadata: string | null; // JSON: routing hints (optional)
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
  readonly supportsStreaming: boolean | null;
  readonly supportsTools: boolean | null;
  readonly supportsStructuredOutput: boolean | null;
}

/** Input for creating an AI model profile */
export interface CreateAIModelProfileInput {
  readonly providerId: string;
  readonly modelId: string;
  readonly displayName: string;
  readonly modelFamily?: string;
  readonly enabled?: boolean;
  readonly capabilities?: readonly AIModelCapability[]; // Will be JSON-serialized
  readonly parameterSchema?: string; // JSON string
  readonly limits?: string; // JSON string
  readonly pricingMetadata?: string; // JSON string
  readonly qualityMetadata?: string; // JSON string
  readonly routingMetadata?: string; // JSON string
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
  readonly supportsStreaming?: boolean;
  readonly supportsTools?: boolean;
  readonly supportsStructuredOutput?: boolean;
}

/** Input for updating an AI model profile */
export interface UpdateAIModelProfileInput {
  readonly modelId?: string;
  readonly displayName?: string;
  readonly modelFamily?: string | null;
  readonly enabled?: boolean;
  readonly capabilities?: readonly AIModelCapability[]; // Will be JSON-serialized
  readonly parameterSchema?: string | null;
  readonly limits?: string | null;
  readonly pricingMetadata?: string | null;
  readonly qualityMetadata?: string | null;
  readonly routingMetadata?: string | null;
  readonly contextWindow?: number | null;
  readonly maxOutputTokens?: number | null;
  readonly supportsStreaming?: boolean | null;
  readonly supportsTools?: boolean | null;
  readonly supportsStructuredOutput?: boolean | null;
}

/** Valid capabilities set for validation */
const VALID_CAPABILITIES = new Set<string>(AI_MODEL_CAPABILITIES);

/** Validate capabilities array */
function validateCapabilities(capabilities: readonly string[]): void {
  for (const cap of capabilities) {
    if (!VALID_CAPABILITIES.has(cap)) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_MODEL_CAPABILITY_INVALID,
        `Invalid AI model capability: ${cap}`,
        { capability: cap },
      );
    }
  }
}

/** AI Model Profile Repository */
export class AIModelProfileRepository extends RepositoryBase<
  AIModelProfile,
  CreateAIModelProfileInput,
  UpdateAIModelProfileInput
> {
  protected readonly tableName = 't_ai_model_profile';

  constructor(db: Database.Database) {
    super(db);
  }

  protected mapRow(row: Record<string, unknown>): AIModelProfile {
    return {
      id: row['id'] as string,
      providerId: row['provider_id'] as string,
      modelId: row['model_id'] as string,
      displayName: row['display_name'] as string,
      modelFamily: (row['model_family'] as string | null) ?? null,
      enabled: Boolean(row['enabled']),
      capabilities: row['capabilities'] as string,
      parameterSchema: (row['parameter_schema'] as string | null) ?? null,
      limits: (row['limits'] as string | null) ?? null,
      pricingMetadata: (row['pricing_metadata'] as string | null) ?? null,
      qualityMetadata: (row['quality_metadata'] as string | null) ?? null,
      routingMetadata: (row['routing_metadata'] as string | null) ?? null,
      contextWindow: (row['context_window'] as number | null) ?? null,
      maxOutputTokens: (row['max_output_tokens'] as number | null) ?? null,
      supportsStreaming:
        row['supports_streaming'] === null ? null : Boolean(row['supports_streaming']),
      supportsTools: row['supports_tools'] === null ? null : Boolean(row['supports_tools']),
      supportsStructuredOutput:
        row['supports_structured_output'] === null
          ? null
          : Boolean(row['supports_structured_output']),
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateAIModelProfileInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    // Validate capabilities
    const caps = input.capabilities ?? [];
    validateCapabilities(caps);

    // Validate parameterSchema is valid JSON if provided
    if (input.parameterSchema !== undefined) {
      try {
        JSON.parse(input.parameterSchema);
      } catch {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_MODEL_PARAMETER_SCHEMA_INVALID,
          'parameterSchema must be valid JSON',
          { providerId: input.providerId, modelId: input.modelId },
        );
      }
    }

    return {
      id,
      provider_id: input.providerId,
      model_id: input.modelId,
      display_name: input.displayName,
      model_family: input.modelFamily ?? null,
      enabled: input.enabled !== false ? 1 : 0,
      capabilities: JSON.stringify(caps),
      parameter_schema: input.parameterSchema ?? null,
      limits: input.limits ?? null,
      pricing_metadata: input.pricingMetadata ?? null,
      quality_metadata: input.qualityMetadata ?? null,
      routing_metadata: input.routingMetadata ?? null,
      context_window: input.contextWindow ?? null,
      max_output_tokens: input.maxOutputTokens ?? null,
      supports_streaming:
        input.supportsStreaming === undefined ? null : input.supportsStreaming ? 1 : 0,
      supports_tools: input.supportsTools === undefined ? null : input.supportsTools ? 1 : 0,
      supports_structured_output:
        input.supportsStructuredOutput === undefined
          ? null
          : input.supportsStructuredOutput
            ? 1
            : 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
  }

  protected mapUpdateInput(input: UpdateAIModelProfileInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.modelId !== undefined) {
      values['model_id'] = input.modelId;
    }
    if (input.displayName !== undefined) {
      values['display_name'] = input.displayName;
    }
    if (input.modelFamily !== undefined) {
      values['model_family'] = input.modelFamily;
    }
    if (input.enabled !== undefined) {
      values['enabled'] = input.enabled ? 1 : 0;
    }
    if (input.capabilities !== undefined) {
      validateCapabilities(input.capabilities);
      values['capabilities'] = JSON.stringify(input.capabilities);
    }
    if (input.parameterSchema !== undefined) {
      if (input.parameterSchema !== null) {
        try {
          JSON.parse(input.parameterSchema);
        } catch {
          throw new HairuiboError(
            AI_ERROR_CODES.AI_MODEL_PARAMETER_SCHEMA_INVALID,
            'parameterSchema must be valid JSON',
            {},
          );
        }
      }
      values['parameter_schema'] = input.parameterSchema;
    }
    if (input.limits !== undefined) {
      values['limits'] = input.limits;
    }
    if (input.pricingMetadata !== undefined) {
      values['pricing_metadata'] = input.pricingMetadata;
    }
    if (input.qualityMetadata !== undefined) {
      values['quality_metadata'] = input.qualityMetadata;
    }
    if (input.routingMetadata !== undefined) {
      values['routing_metadata'] = input.routingMetadata;
    }
    if (input.contextWindow !== undefined) {
      values['context_window'] = input.contextWindow;
    }
    if (input.maxOutputTokens !== undefined) {
      values['max_output_tokens'] = input.maxOutputTokens;
    }
    if (input.supportsStreaming !== undefined) {
      values['supports_streaming'] =
        input.supportsStreaming === null ? null : input.supportsStreaming ? 1 : 0;
    }
    if (input.supportsTools !== undefined) {
      values['supports_tools'] = input.supportsTools === null ? null : input.supportsTools ? 1 : 0;
    }
    if (input.supportsStructuredOutput !== undefined) {
      values['supports_structured_output'] =
        input.supportsStructuredOutput === null ? null : input.supportsStructuredOutput ? 1 : 0;
    }
    return values;
  }

  /** Find models by provider ID */
  findByProviderId(providerId: string, includeDeleted = false): AIModelProfile[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE provider_id = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(providerId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find a model by provider ID and model ID (unique constraint) */
  findByProviderAndModelId(
    providerId: string,
    modelId: string,
    includeDeleted = false,
  ): AIModelProfile | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND model_id = ?`
      : `SELECT * FROM ${this.tableName} WHERE provider_id = ? AND model_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(providerId, modelId) as
      Record<string, unknown> | undefined;
    if (row === undefined) {
      return null;
    }
    return this.mapRow(row);
  }

  /** Find models by model family */
  findByModelFamily(modelFamily: string, includeDeleted = false): AIModelProfile[] {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE model_family = ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE model_family = ? AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(modelFamily) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all enabled models */
  findAllEnabled(): AIModelProfile[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE enabled = 1 AND deleted_at IS NULL ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all() as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find models that have a specific capability */
  findByCapability(capability: AIModelCapability, includeDeleted = false): AIModelProfile[] {
    // JSON array contains query — SQLite LIKE for JSON array of strings
    const searchPattern = `"${capability}"`;
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE capabilities LIKE ? ORDER BY created_at DESC`
      : `SELECT * FROM ${this.tableName} WHERE capabilities LIKE ? AND deleted_at IS NULL AND enabled = 1 ORDER BY created_at DESC`;
    const rows = this.db.prepare(sql).all(`%${searchPattern}%`) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Parse capabilities JSON string to array */
  parseCapabilities(model: AIModelProfile): AIModelCapability[] {
    try {
      const parsed = JSON.parse(model.capabilities) as string[];
      return parsed.filter((c): c is AIModelCapability => VALID_CAPABILITIES.has(c));
    } catch {
      return [];
    }
  }

  /** Set model enabled status */
  setEnabled(id: string, enabled: boolean): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET enabled = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(enabled ? 1 : 0, now, id);
  }
}
