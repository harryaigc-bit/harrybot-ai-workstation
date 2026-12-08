import type { PromptModelResponse } from '@prompt-skills/h3-prompt-director';
const OFFERED = /\\?"decisionId\\?"\s*:\s*\\?"([^"\\]{1,200})\\?"/g;
export interface KnowledgeSelectionResult {
  response: PromptModelResponse;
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
