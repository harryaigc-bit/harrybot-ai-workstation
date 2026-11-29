/**
 * AU Knowledge port for the Authoring UI.
 *
 * A thin projection over the EXISTING read-only FACS Knowledge bridge
 * (`facsKnowledgeSearch`, `facsKnowledgeGetAnatomy`). It does not hold its own AU data, does not
 * define regions, and adds no network / LLM / third-party lookups: search is the knowledge
 * runtime's deterministic index (AU code, muscle, region).
 *
 * The knowledge base has no per-AU display "name"; the observable summary is what it offers, so
 * that is what the list item carries. `region` is the knowledge base's own `primaryRegion` text —
 * nothing here maps AUs onto a hand-written brow / eye / nose / mouth table.
 */

import { AU_NUMBER_PATTERN, FACS_AUTHORING_CATALOG } from '@hairuibo/ipc-contracts';
import { localizeAuSummary } from './zh-messages';
import type {
  FacsAnatomyDto,
  FacsKnowledgeResponse,
  FacsKnowledgeSearchResultDto,
} from '@hairuibo/ipc-contracts';

export interface AuKnowledgeTransport {
  search(
    query: string,
    limit: number,
  ): Promise<FacsKnowledgeResponse<readonly FacsKnowledgeSearchResultDto[]>>;
  getAnatomy(auCode: string): Promise<FacsKnowledgeResponse<FacsAnatomyDto>>;
}

/** Production wiring over the preload bridge. */
export const browserAuKnowledgeTransport: AuKnowledgeTransport = {
  search: (query, limit) => window.hairuiboAPI.facsKnowledgeSearch({ query, limit }),
  getAnatomy: (auCode) => window.hairuiboAPI.facsKnowledgeGetAnatomy({ auCode }),
};

export interface AUListItemViewModel {
  /** Canonical-form code, e.g. `AU12`. */
  readonly code: string;
  readonly number: number;
  /** Knowledge observable summary (display only); empty when the knowledge base has none. */
  readonly summary: string;
  /** Knowledge `primaryRegion`; null until anatomy detail was read for this AU. */
  readonly region: string | null;
}

export interface AUDetailViewModel extends AUListItemViewModel {
  readonly muscles: readonly string[];
  readonly secondaryRegions: readonly string[];
  /** Knowledge text describing whether the AU can occur on one side; display only. */
  readonly lateralityCapability: string | null;
}

export type AuPortFailure = 'UNAVAILABLE' | 'NOT_FOUND' | 'INVALID_INPUT';
export type AuPortResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly reason: AuPortFailure };

export interface ListAusOptions {
  /** Also read anatomy per AU so `region` is filled (one read per AU; failures leave null). */
  readonly withRegions?: boolean;
}

export interface AuKnowledgePort {
  listAUs(options?: ListAusOptions): Promise<AuPortResult<readonly AUListItemViewModel[]>>;
  searchAUs(query: string): Promise<AuPortResult<readonly AUListItemViewModel[]>>;
  getAU(code: string): Promise<AuPortResult<AUDetailViewModel>>;
}

const SEARCH_LIMIT = 100;

const auNumberOf = (code: string): number => Number(code.slice(2));

function toListItems(results: readonly FacsKnowledgeSearchResultDto[]): AUListItemViewModel[] {
  const seen = new Set<string>();
  const items: AUListItemViewModel[] = [];
  for (const result of results) {
    if (result.domain !== 'anatomy' || !AU_NUMBER_PATTERN.test(result.id) || seen.has(result.id))
      continue;
    seen.add(result.id);
    items.push({
      code: result.id,
      number: auNumberOf(result.id),
      summary: result.summary,
      region: null,
    });
  }
  return items.sort((left, right) => left.number - right.number);
}

function failureOf(response: { readonly error: { readonly category: string } }): AuPortFailure {
  switch (response.error.category) {
    case 'NOT_FOUND':
      return 'NOT_FOUND';
    case 'INVALID_INPUT':
      return 'INVALID_INPUT';
    default:
      return 'UNAVAILABLE';
  }
}

export function createAuKnowledgePort(transport: AuKnowledgeTransport): AuKnowledgePort {
  const guard = async <T>(run: () => Promise<AuPortResult<T>>): Promise<AuPortResult<T>> => {
    try {
      return await run();
    } catch {
      return { ok: false, reason: 'UNAVAILABLE' };
    }
  };

  const getAU = (code: string): Promise<AuPortResult<AUDetailViewModel>> =>
    guard(async () => {
      if (!AU_NUMBER_PATTERN.test(code)) return { ok: false, reason: 'INVALID_INPUT' };
      const response = await transport.getAnatomy(code);
      if (!response.ok) return { ok: false, reason: failureOf(response) };
      const anatomy = response.data;
      return {
        ok: true,
        data: {
          code: anatomy.auCode,
          number: auNumberOf(anatomy.auCode),
          summary: anatomy.observableSummary ?? '',
          region: anatomy.primaryRegion,
          muscles: anatomy.muscles,
          secondaryRegions: anatomy.secondaryRegions,
          lateralityCapability: anatomy.lateralityCapability,
        },
      };
    });

  return {
    listAUs: (options) =>
      guard(async () => {
        const response = await transport.search('AU', SEARCH_LIMIT);
        if (!response.ok) return { ok: false, reason: failureOf(response) };
        const items = toListItems(response.data);
        if (options?.withRegions !== true) return { ok: true, data: items };
        const details = await Promise.all(items.map((item) => getAU(item.code)));
        return {
          ok: true,
          data: items.map((item, index) => {
            const detail = details[index];
            return detail?.ok === true ? { ...item, region: detail.data.region } : item;
          }),
        };
      }),
    searchAUs: (query) =>
      guard(async () => {
        const trimmed = query.trim();
        if (trimmed === '') return { ok: false, reason: 'INVALID_INPUT' };
        const response = await transport.search(trimmed, SEARCH_LIMIT);
        if (!response.ok) return { ok: false, reason: failureOf(response) };
        return { ok: true, data: toListItems(response.data) };
      }),
    getAU,
  };
}

/** The sealed anatomy pack supplies research detail; the audited reference inventory supplies
 * the full authoring surface, including non-driving records with explicit semantics. */
export function mergeAuthoringCatalog(items: readonly AUListItemViewModel[]) {
  const knowledge = new Map(items.map((item) => [item.code, item]));
  return FACS_AUTHORING_CATALOG.map((action) => ({
    ...action,
    summary: [
      action.summary,
      localizeAuSummary(action.code, knowledge.get(action.code)?.summary ?? ''),
      action.note,
    ]
      .filter(Boolean)
      .join('\n'),
  }));
}
