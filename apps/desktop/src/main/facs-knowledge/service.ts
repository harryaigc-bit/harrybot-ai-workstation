/**
 * FACS Knowledge IPC service facade.
 *
 * One method per channel. Each call: validate the raw Renderer request →
 * read from the Main runtime snapshot → map to a DTO → wrap in a stable
 * envelope. Read-only by construction: no method writes, and there is no path,
 * SQL, provider, F02 or canonical-authority input anywhere in the request
 * contract.
 */

import { FACS_KNOWLEDGE_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import type {
  FacsKnowledgeChannel,
  FacsKnowledgeResponse,
  FacsKnowledgeResponseMap,
  FacsKnowledgeStatusDto,
} from '@hairuibo/ipc-contracts';
import { FACS_KNOWLEDGE_CHANNELS } from '@hairuibo/ipc-contracts';
import {
  anatomyDto,
  builtInExpressionDto,
  expressionSummaryDto,
  performanceProfileDto,
  provenanceSummaryDto,
  resolvedPerformanceDto,
  runtimeCapabilityDto,
  safeKnowledgeDto,
  scrubText,
  searchResultDto,
  toErrorDto,
} from './dto';
import type { FacsKnowledgeRuntime } from './runtime';
import {
  validateAuRequest,
  validateExpressionId,
  validateListBuiltIns,
  validateProfileRequest,
  validateProvenanceRequest,
  validateResolve,
  validateRuntimeCapability,
  validateSearch,
} from './validation';

const E = FACS_KNOWLEDGE_ERROR_CODES;

/** Research-internal domains are never reported to the Renderer. */
const HIDDEN_DOMAINS: ReadonlySet<string> = new Set(['f02-reference']);

type Handler<TChannel extends FacsKnowledgeChannel> = (
  request: unknown,
) => Promise<ExtractData<FacsKnowledgeResponseMap[TChannel]>>;

type ExtractData<T> = T extends FacsKnowledgeResponse<infer D> ? D : never;

function ok<T>(data: T): FacsKnowledgeResponse<T> {
  return { ok: true, data };
}

export interface FacsKnowledgeIpcLogger {
  (message: string, detail?: unknown): void;
}

export class FacsKnowledgeIpcService {
  constructor(
    private readonly runtime: FacsKnowledgeRuntime,
    private readonly log: FacsKnowledgeIpcLogger = (): void => undefined,
  ) {}

  /** Entry point used by the Electron handler and by tests. */
  async handle<TChannel extends FacsKnowledgeChannel>(
    channel: TChannel,
    request: unknown,
  ): Promise<FacsKnowledgeResponseMap[TChannel]> {
    try {
      const handler = this.handlers()[channel] as Handler<TChannel> | undefined;
      if (handler === undefined) {
        throw new HairuiboError(E.KNOWLEDGE_INVALID_QUERY, 'Unknown FACS knowledge operation');
      }
      return ok(await handler(request)) as FacsKnowledgeResponseMap[TChannel];
    } catch (error) {
      this.log(`facs-knowledge ${String(channel).slice(0, 64)} failed`, error);
      return { ok: false, error: toErrorDto(error) } as FacsKnowledgeResponseMap[TChannel];
    }
  }

  private handlers(): { readonly [TKey in FacsKnowledgeChannel]: Handler<TKey> } {
    const channels = FACS_KNOWLEDGE_CHANNELS;
    return {
      [channels.GET_STATUS]: () => this.getStatus(),
      [channels.SEARCH]: async (request) => {
        const { query, limit } = validateSearch(request);
        const { repository } = await this.runtime.getPackServices();
        return repository.searchKnowledge(query, limit).map(searchResultDto);
      },
      [channels.GET_FACIAL_KNOWLEDGE]: async (request) => {
        const { auCode } = validateAuRequest(request);
        const { repository } = await this.runtime.getPackServices();
        return repository.getFacialKnowledgeByAU(auCode).map(safeKnowledgeDto);
      },
      [channels.GET_ANATOMY]: async (request) => {
        const { auCode } = validateAuRequest(request);
        const { repository } = await this.runtime.getPackServices();
        return anatomyDto(repository.getAnatomyByAU(auCode));
      },
      [channels.GET_BUILTIN_EXPRESSION]: async (request) => {
        const { id } = validateExpressionId(request);
        const { systemExpressions } = await this.runtime.getPackServices();
        return builtInExpressionDto(systemExpressions.getBuiltInExpression(id));
      },
      [channels.LIST_BUILTIN_EXPRESSIONS]: async (request) => {
        const { tier } = validateListBuiltIns(request);
        const { systemExpressions } = await this.runtime.getPackServices();
        return systemExpressions.listBuiltInExpressions(tier).map(expressionSummaryDto);
      },
      [channels.GET_PERFORMANCE_PROFILE]: async (request) => {
        const { profileId } = validateProfileRequest(request);
        const { performance } = await this.runtime.getPackServices();
        if (performance === null) {
          throw new HairuiboError(
            E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
            'Performance knowledge is not loaded',
            { domain: 'performance' },
          );
        }
        return performanceProfileDto(performance.getPerformanceProfile(profileId));
      },
      [channels.RESOLVE_PERFORMANCE]: async (request) => {
        const input = validateResolve(request);
        const resolver = await this.runtime.getResolver(input.expression.scope);
        return resolvedPerformanceDto(resolver.resolve(input));
      },
      [channels.GET_RUNTIME_CAPABILITY]: async (request) => {
        const { providerId } = validateRuntimeCapability(request);
        const { repository } = await this.runtime.getPackServices();
        const providers =
          providerId === undefined
            ? repository.listRuntimeProviders()
            : [repository.getRuntimeProvider(providerId)];
        return providers.map(runtimeCapabilityDto);
      },
      [channels.GET_PROVENANCE_SUMMARY]: async (request) => {
        const { knowledgeId } = validateProvenanceRequest(request);
        const { repository } = await this.runtime.getPackServices();
        return provenanceSummaryDto(repository.getProvenanceByKnowledgeId(knowledgeId, 'summary'));
      },
    };
  }

  private async getStatus(): Promise<FacsKnowledgeStatusDto> {
    const snapshot = await this.runtime.getSnapshot();
    const active = snapshot.loader?.active ?? null;
    const usable = snapshot.state === 'READY' || snapshot.state === 'DEGRADED';
    const domains = snapshot.availableDomains.filter((domain) => !HIDDEN_DOMAINS.has(domain));
    return {
      state: snapshot.state,
      sourcePackId: active?.sourcePackId ?? null,
      contentVersion: active?.contentVersion ?? null,
      formatVersion: active?.formatVersion ?? null,
      schemaVersion: active?.schemaVersion ?? null,
      degradedModules: (snapshot.loader?.degradedModules ?? []).map((module) => ({
        moduleId: module.moduleId,
        reason: scrubText(module.reason),
      })),
      availableDomains: domains,
      expressionScopes: [
        ...(domains.includes('expression') ? (['SYSTEM'] as const) : []),
        // The user store is wired on demand from the app's Global database.
        ...(usable ? (['USER'] as const) : []),
      ],
      canonicalStatus: 'NOT_READY',
      errorCode: snapshot.errorCode,
    };
  }
}
