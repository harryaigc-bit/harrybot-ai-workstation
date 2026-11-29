/**
 * knowledgeDecisionIds in a planning reply. The Core offers the planning model its qualified knowledge decisions in
 * the request (`"decisionId": "decision:…"`) and lets it select among them; a selection of anything else makes the
 * Core abandon the whole generation with a bare `Error('KNOWLEDGE_SELECTION_INVALID')`. Real models do select other
 * things — most often, when the request offers no decision at all, the source ids of the reference library entries
 * the brief retrieved (`reflib:sounds:12`).
 *
 * The host keeps the selections the request offered and drops the rest before the reply reaches the Core: nothing the
 * Core did not offer can be bound (its own check still runs on what is kept), and an unusable selection costs the
 * author nothing instead of the generation.
 */
import type { PromptModelResponse } from '@prompt-skills/h3-prompt-director';

const OFFERED = /\\?"decisionId\\?"\s*:\s*\\?"([^"\\]{1,200})\\?"/g;

export interface KnowledgeSelectionResult {
  response: PromptModelResponse;
  /** How many selections were dropped (0: the reply is untouched). */
  dropped: number;
}

export function keepOfferedKnowledgeSelections(
  request: { readonly prompt: string; readonly systemPrompt?: string },
  response: PromptModelResponse,
  parse: (response: PromptModelResponse) => unknown,
): KnowledgeSelectionResult {
  let parsed: unknown;
  try {
    parsed = parse(response);
  } catch {
    // not JSON: the Core reports that itself
    return { response, dropped: 0 };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
    return { response, dropped: 0 };
  const selected = (parsed as { knowledgeDecisionIds?: unknown }).knowledgeDecisionIds;
  if (!Array.isArray(selected)) return { response, dropped: 0 };
  const offered = new Set<string>();
  for (const match of `${request.systemPrompt ?? ''}\n${request.prompt}`.matchAll(OFFERED))
    if (match[1]) offered.add(match[1]);
  const kept = selected.filter(
    (item): item is string => typeof item === 'string' && offered.has(item),
  );
  if (kept.length === selected.length) return { response, dropped: 0 };
  const cleaned = { ...parsed, knowledgeDecisionIds: kept };
  return {
    response:
      response.data !== undefined
        ? { ...response, data: cleaned }
        : { ...response, text: JSON.stringify(cleaned) },
    dropped: selected.length - kept.length,
  };
}
