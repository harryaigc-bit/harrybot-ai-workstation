import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptSourceSnapshot } from '@hairuibo/prompt-domain';

export function missingPromptSource(owner: string): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
    `Selected ${owner} source is unavailable.`,
  );
}

export function assertPromptOwnership(
  actualId: string,
  actualProject: string,
  expectedId: string,
  projectId: string,
): void {
  if (actualId !== expectedId || actualProject !== projectId) {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
      'Selected source identity or project does not match.',
    );
  }
}

export function promptSnapshot<T>(
  owner: string,
  sourceId: string,
  projectId: string | null,
  revision: string | number | null,
  value: T,
  units?: Record<string, string | null>,
): PromptSourceSnapshot<T> {
  return {
    source: {
      owner,
      sourceId,
      projectId,
      revision,
      scope: projectId === null ? 'GLOBAL' : 'PROJECT',
      ...(units ? { units: globalThis.structuredClone(units) } : {}),
    },
    value: globalThis.structuredClone(value),
  };
}
