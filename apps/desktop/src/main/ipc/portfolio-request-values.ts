import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
export function invalidPortfolioRequest(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT,
    'Malformed Portfolio production request.',
  );
}
export function portfolioRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidPortfolioRequest();
  return value as Record<string, unknown>;
}
export function portfolioKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  if (
    Object.keys(value).some((key) => ![...required, ...optional].includes(key)) ||
    required.some((key) => value[key] === undefined)
  )
    invalidPortfolioRequest();
}
export function portfolioId(value: unknown): void {
  if (typeof value !== 'string') invalidPortfolioRequest();
  assertPromptSourceId(value, 'Portfolio reference');
}
export function portfolioValues(value: Record<string, unknown>): void {
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    if (key === 'sessionId') continue;
    if (key === 'versionId' || key === 'versionIds') {
      const ids = key === 'versionId' ? [item] : item;
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 4096 ||
        new Set(ids).size !== ids.length
      )
        invalidPortfolioRequest();
      for (const id of ids)
        if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(id))
          invalidPortfolioRequest();
    } else if (key.endsWith('Id')) portfolioId(item);
    else if (key.endsWith('Ids')) {
      if (!Array.isArray(item) || item.length > 4096 || new Set(item).size !== item.length)
        invalidPortfolioRequest();
      for (const id of item) portfolioId(id);
    } else if (
      [
        'timeSeconds',
        'totalDurationSeconds',
        'durationSeconds',
        'displayScale',
        'targetDurationSeconds',
        'maxSegmentSeconds',
      ].includes(key)
    ) {
      if (
        typeof item !== 'number' ||
        !Number.isFinite(item) ||
        item < 0 ||
        (key !== 'timeSeconds' && item === 0)
      )
        invalidPortfolioRequest();
    } else if (
      [
        'confirmArchive',
        'confirmReplace',
        'adopt',
        'manualConfirmed',
        'latest',
        'replaceEmptySegments',
      ].includes(key)
    ) {
      if (typeof item !== 'boolean') invalidPortfolioRequest();
    } else if (
      ['title', 'label', 'notes', 'role', 'usage', 'relationshipNotes', 'text', 'failure'].includes(
        key,
      )
    ) {
      const bound = key === 'text' ? 512000 : key === 'failure' ? 1000 : 2000;
      if (
        typeof item !== 'string' ||
        item.length > bound ||
        (['title', 'text', 'failure'].includes(key) && !item.trim())
      )
        invalidPortfolioRequest();
    }
  }
}
