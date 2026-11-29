import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptFactSelection } from './selection';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const singleIds = ['storyId', 'sceneId', 'scriptId', 'locationId'] as const;
const idLists = [
  'assets',
  'expressionIds',
  'actionSequenceIds',
  'dialogueCaseIds',
  'idiomEntryIds',
  'anchorIds',
  'blockingPresetIds',
  'placeIds',
  'routeIds',
] as const;
const fields = new Set<string>([
  ...singleIds,
  ...idLists,
  'characters',
  'libraryRefs',
  'requiredFacts',
]);
const LIBRARY_TABLE = /^[a-z][a-z0-9_]{0,63}$/;

function invalid(message: string): never {
  throw new HairuiboError(PROMPT_ERROR_CODES.PROMPT_INVALID_SELECTION, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function assertPromptSourceId(id: string, field: string): void {
  if (typeof id !== 'string' || !uuid.test(id)) invalid(`Invalid source ID: ${field}`);
}

export function validatePromptFactSelection(
  projectId: string,
  selection: PromptFactSelection,
): PromptFactSelection {
  assertPromptSourceId(projectId, 'projectId');
  if (
    !isRecord(selection) ||
    !Array.isArray(selection.characters) ||
    !Array.isArray(selection.assets)
  ) {
    invalid('Source selection requires characters and assets arrays.');
  }
  if (Object.keys(selection).some((key) => !fields.has(key)))
    invalid('Unknown source selection field.');
  for (const key of singleIds) {
    const id = selection[key];
    if (id !== undefined) assertPromptSourceId(id, key);
  }
  for (const item of selection.characters) {
    if (
      !isRecord(item) ||
      Object.keys(item).some((key) => key !== 'characterId' && key !== 'stateId')
    )
      invalid('Invalid Character selection.');
    assertPromptSourceId(item.characterId, 'characterId');
    if (item.stateId !== undefined) assertPromptSourceId(item.stateId, 'stateId');
  }
  for (const key of idLists) {
    const ids = selection[key] ?? [];
    if (!Array.isArray(ids) || ids.length > 100 || new Set(ids).size !== ids.length)
      invalid(`Invalid bounded selection: ${key}`);
    for (const id of ids) assertPromptSourceId(id, key);
  }
  if (
    selection.characters.length > 100 ||
    new Set(selection.characters.map((item) => item.characterId)).size !==
      selection.characters.length
  )
    invalid('Duplicate or excessive Character selections.');
  if (selection.libraryRefs !== undefined) {
    const refs: unknown = selection.libraryRefs;
    if (!Array.isArray(refs) || refs.length > 50) invalid('Invalid library references.');
    const seen = new Set<string>();
    for (const ref of refs as unknown[]) {
      if (
        !isRecord(ref) ||
        Object.keys(ref).some((key) => key !== 'table' && key !== 'id') ||
        typeof ref['table'] !== 'string' ||
        !LIBRARY_TABLE.test(ref['table']) ||
        typeof ref['id'] !== 'number' ||
        !Number.isSafeInteger(ref['id']) ||
        ref['id'] < 1
      )
        invalid('Invalid library reference.');
      const key = `${String(ref['table'])}:${String(ref['id'])}`;
      if (seen.has(key)) invalid('Duplicate library reference.');
      seen.add(key);
    }
  }
  if (
    selection.requiredFacts !== undefined &&
    (!Array.isArray(selection.requiredFacts) ||
      selection.requiredFacts.length > 100 ||
      selection.requiredFacts.some(
        (field) => typeof field !== 'string' || !/^[a-zA-Z][a-zA-Z0-9.]{0,100}$/.test(field),
      ))
  )
    invalid('Invalid required fact fields.');
  return globalThis.structuredClone(selection);
}
