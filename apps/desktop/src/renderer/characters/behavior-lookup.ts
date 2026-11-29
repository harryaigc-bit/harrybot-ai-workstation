import type {
  Character,
  CharacterBehavior,
  CharacterBehaviorExpansionInput,
  CharacterBehaviorSceneAnchor,
  CharacterBehaviorScriptSceneSummary,
  CharacterBehaviorTimelineEventSummary,
  CharacterState,
} from '@hairuibo/shared-types';
import {
  collectCharacterBehaviors,
  matchCharacterBehaviorsInText,
  resolveEffectiveBehaviorsForState,
} from '@hairuibo/shared-types';
import { charactersFrom, eventsFrom, statesFrom } from './character-shapes';

export interface CharacterBehaviorEntry {
  readonly character: Character;
  readonly state: CharacterState;
  readonly states: readonly CharacterState[];
  readonly behaviors: readonly CharacterBehavior[];
  readonly timelineEvents?: readonly CharacterBehaviorTimelineEventSummary[];
}

export function summarizeLookState(state: CharacterState | undefined): string | null {
  if (!state) return null;
  const pf = state.profileFields ?? {};
  const parts = [
    pf['face'],
    pf['hairStyle'],
    pf['topWear'],
    pf['bottomWear'],
    pf['accessories'],
    pf['props'],
  ].filter((part): part is string => typeof part === 'string' && part.trim() !== '');
  return parts.length > 0 ? parts.join('；') : null;
}

/**
 * Loads all active characters of a project along with their unified `characterBehaviors`
 * (preserving `lookBinding` and timeline event context). Gracefully returns `[]` in lightweight hosts.
 */
export async function loadProjectCharacterBehaviors(
  projectId: string,
): Promise<readonly CharacterBehaviorEntry[]> {
  if (!projectId) return [];
  const api = window.hairuiboAPI as
    | (typeof window.hairuiboAPI & {
        listCharactersByProject?: (req: { projectId: string }) => Promise<unknown>;
        listCharacterStates?: (req: {
          projectId: string;
          characterId: string;
        }) => Promise<unknown>;
        listTimelineEvents?: (req: {
          projectId: string;
          characterId: string;
        }) => Promise<unknown>;
      })
    | undefined;
  if (
    typeof api?.listCharactersByProject !== 'function' ||
    typeof api?.listCharacterStates !== 'function'
  ) {
    return [];
  }
  try {
    const characters = charactersFrom(await api.listCharactersByProject({ projectId })).filter(
      (item) => item.archiveStatus === 'ACTIVE',
    );
    const out: CharacterBehaviorEntry[] = [];
    for (const character of characters) {
      const states = statesFrom(
        await api.listCharacterStates({ projectId, characterId: character.id }),
      );
      const defaultState =
        states.find((item) => item.id === character.defaultStateId) ?? states[0];
      if (!defaultState) continue;
      const collected = collectCharacterBehaviors(states, defaultState.id);
      if (collected.length === 0) continue;

      let timelineEvents: readonly CharacterBehaviorTimelineEventSummary[] | undefined;
      if (typeof api.listTimelineEvents === 'function') {
        try {
          timelineEvents = eventsFrom(
            await api.listTimelineEvents({ projectId, characterId: character.id }),
          );
        } catch {
          timelineEvents = undefined;
        }
      }
      out.push({
        character,
        state: defaultState,
        states,
        behaviors: collected,
        ...(timelineEvents ? { timelineEvents } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export interface BehaviorResolutionOptions {
  readonly stateIdByCharacter?: Readonly<Record<string, string>>;
  readonly activeScene?: CharacterBehaviorSceneAnchor;
  readonly scriptScenes?: readonly CharacterBehaviorScriptSceneSummary[];
}

export function effectiveBehaviorsForEntry(
  entry: CharacterBehaviorEntry,
  options?: BehaviorResolutionOptions,
): readonly CharacterBehavior[] {
  const defaultStateId = entry.character.defaultStateId ?? entry.state.id;
  const selectedStateId = options?.stateIdByCharacter?.[entry.character.id];
  if (!selectedStateId && !options?.activeScene) return entry.behaviors;
  return resolveEffectiveBehaviorsForState(
    entry.behaviors,
    {
      defaultStateId,
      states: entry.states,
      ...(options?.scriptScenes ? { scriptScenes: options.scriptScenes } : {}),
      ...(entry.timelineEvents ? { timelineEvents: entry.timelineEvents } : {}),
    },
    {
      stateId: selectedStateId ?? defaultStateId,
      ...(options?.activeScene ? { scene: options.activeScene } : {}),
    },
  );
}

export function buildBehaviorExpansionInputs(
  entries: readonly CharacterBehaviorEntry[],
  promptText: string,
  options?: {
    readonly includeAlwaysActive?: boolean;
    readonly characterIds?: readonly string[];
  } & BehaviorResolutionOptions,
): CharacterBehaviorExpansionInput[] {
  const scoped = options?.characterIds?.length
    ? entries.filter((item) => options.characterIds!.includes(item.character.id))
    : entries;
  const out: CharacterBehaviorExpansionInput[] = [];
  for (const entry of scoped) {
    const resolvedBehaviors = effectiveBehaviorsForEntry(entry, options);
    const matches = matchCharacterBehaviorsInText(promptText, resolvedBehaviors, {
      includeAlwaysActive: options?.includeAlwaysActive ?? false,
    });
    for (const match of matches) {
      const target = match.behavior.targetStateId
        ? entry.states.find((s) => s.id === match.behavior.targetStateId)
        : undefined;
      out.push({
        characterName: entry.character.name,
        behavior: match.behavior,
        matched: match.matched,
        ...(target ? { targetStateName: target.name, targetLookSummary: summarizeLookState(target) } : {}),
      });
    }
  }
  return out;
}
