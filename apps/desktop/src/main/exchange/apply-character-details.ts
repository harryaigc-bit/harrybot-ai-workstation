import type Database from 'better-sqlite3';
import { CharacterRelationService, CharacterService } from '@hairuibo/character-core';
import { characterLookScenes, CHARACTER_TIMELINE_EVENT_TYPES, withCharacterLookScenes, type CharacterLookScene, type CreativeReplyPatches } from '@hairuibo/shared-types';
import { StoryCastService, StoryService } from '@hairuibo/story-engine';
import { readExchangeWardrobeBinding } from '../../shared/gemini-exchange';

type CharacterPatch = NonNullable<CreativeReplyPatches['characterPatches']>[number];
type ScreenplayPatch = NonNullable<CreativeReplyPatches['screenplayPatches']>[number];

export function exchangeCharacterNames(
  characters: CharacterService,
  cast: StoryCastService,
  projectId: string,
  storyId: string,
  collectionId: string | null,
): Map<string, string> {
  const nameMap = new Map<string, string>();
  const ambiguous = new Set<string>();
  const add = (name: string, id: string): void => {
    const normalized = name.trim().normalize('NFKC').toLowerCase();
    if (!normalized || ambiguous.has(normalized)) return;
    const existing = nameMap.get(normalized);
    if (existing && existing !== id) {
      nameMap.delete(normalized);
      ambiguous.add(normalized);
    } else nameMap.set(normalized, id);
  };
  const castIds = new Set(cast.list(projectId, storyId).map((row) => row.characterId));
  for (const character of characters.listCharacters(projectId, collectionId ? { collectionId } : {}))
    if (collectionId || castIds.has(character.id)) castIds.add(character.id);
  for (const id of castIds) {
    const character = characters.getCharacter(projectId, id);
    if (character.archivedAt) continue;
    add(character.name, character.id);
    for (const alias of character.aliases?.split(/[、，,;；\n]/u) ?? []) add(alias, character.id);
  }
  return nameMap;
}

function characterByName(names: ReadonlyMap<string, string>, name: string): string | undefined {
  return names.get(name.trim().normalize('NFKC').toLowerCase());
}

/** Unknown names remain in the screenplay cast and saved textual relationships. */
export function applyExchangeCastRelations(
  db: Database.Database,
  projectId: string,
  names: ReadonlyMap<string, string>,
  formal: ReadonlyMap<string, CharacterPatch>,
): void {
  const service = new CharacterRelationService(db);
  const keys = new Set(service.listForProject(projectId)
    .map((row) => JSON.stringify([row.fromCharacterId, row.toCharacterId, row.label])));
  for (const [fromCharacterId, character] of formal) {
    for (const relation of character.relationships ?? []) {
      const toCharacterId = characterByName(names, relation.targetName);
      const text = relation.relation.trim();
      if (!toCharacterId || toCharacterId === fromCharacterId || !text) continue;
      const label = text.replace(/\s+/gu, ' ').slice(0, 40);
      const key = JSON.stringify([fromCharacterId, toCharacterId, label]);
      if (keys.has(key)) continue;
      service.create({
        projectId, fromCharacterId, toCharacterId, label,
        ...(label !== text ? { note: text.slice(0, 500) } : {}),
      });
      keys.add(key);
    }
  }
}

export function bindExchangeSceneCast(
  stories: StoryService,
  characters: CharacterService,
  projectId: string,
  sceneId: string,
  names: ReadonlyMap<string, string>,
  screenplay: ScreenplayPatch,
): string[] {
  const existing = new Set(stories.listSceneCharacterReferences({ projectId, sceneId })
    .records.map((row) => row.characterId));
  const missing = new Set<string>();
  for (const name of screenplay.castList) {
    const characterId = characterByName(names, name);
    if (!characterId) {
      missing.add(name);
      continue;
    }
    if (existing.has(characterId)) continue;
    stories.addCharacterToScene({ projectId, sceneId, characterId }, characters);
    existing.add(characterId);
  }
  return [...missing];
}

function isScriptHeading(heading: CharacterLookScene | undefined, scene: CharacterLookScene): boolean {
  return scene.scriptId === heading?.scriptId && scene.headingBlockId === heading?.headingBlockId;
}

export function savedExchangeWardrobe(
  characters: CharacterService, projectId: string, names: ReadonlyMap<string, string>,
  cast: readonly string[], heading: CharacterLookScene | undefined,
): string[] {
  if (!heading) return [];
  return [...new Set(cast)].flatMap((name) => {
    const id = characterByName(names, name);
    if (!id) return [];
    const matched = characters.listStates(projectId, id).filter(({ metadata }) =>
      characterLookScenes(metadata).some((scene) => isScriptHeading(heading, scene)));
    return matched.length === 1 ? [name + ':' + matched[0]!.id] : [];
  });
}

function withWardrobeSceneRefs(raw: string, sceneId: string, selected: boolean): string {
  try {
    const data = JSON.parse(raw) as { geminiExchangeLook?: { boundSceneRefs?: string[]; pendingSceneRefs?: string[] } };
    const look = data.geminiExchangeLook;
    if (!look) return raw;
    const refs = Array.isArray(look.boundSceneRefs) ? look.boundSceneRefs.filter((id) => id !== sceneId) : [];
    look.boundSceneRefs = selected ? [...refs, sceneId] : refs;
    if (Array.isArray(look.pendingSceneRefs)) look.pendingSceneRefs = look.pendingSceneRefs.filter((id) => id !== sceneId);
    return JSON.stringify(data);
  } catch {
    return raw;
  }
}

export function bindExchangeWardrobe(
  characters: CharacterService,
  projectId: string,
  names: ReadonlyMap<string, string>,
  cast: readonly string[],
  heading: CharacterLookScene | undefined,
  values: readonly string[],
  replaceSceneId?: string,
): string[] {
  const castIds = new Set(cast.map((name) => characterByName(names, name)));
  const assigned = new Map<string, string>();
  const containsHeading = (scene: CharacterLookScene): boolean => isScriptHeading(heading, scene);
  return [...new Set(values.map((value) => {
    const binding = readExchangeWardrobeBinding(value);
    if (!binding) return value;
    const characterId = characterByName(names, binding.characterName);
    if (!characterId || !castIds.has(characterId) || !heading)
      throw new Error('找不到此场的造型绑定对象：' + binding.characterName);
    const states = characters.listStates(projectId, characterId);
    const state = states.find(({ id }) => id === binding.stateId);
    if (!state) throw new Error('所选造型不属于本场角色：' + binding.characterName);
    const previous = states.filter((other) => other.id !== state.id && characterLookScenes(other.metadata).some(containsHeading));
    if ((assigned.has(characterId) && assigned.get(characterId) !== state.id) || (!replaceSceneId && previous.length))
      throw new Error('本场已有不同的造型绑定，请先确认要使用哪一套：' + binding.characterName);
    if (replaceSceneId) for (const other of previous) {
      const remaining = characterLookScenes(other.metadata).filter((scene) => !containsHeading(scene));
      const updated = withCharacterLookScenes(other.metadata, remaining);
      characters.updateState(projectId, other.id, { metadata: withWardrobeSceneRefs(updated, replaceSceneId, false) });
    }
    const scenes = characterLookScenes(state.metadata);
    if (!scenes.some(containsHeading)) {
      const updated = withCharacterLookScenes(state.metadata, [...scenes, heading]);
      characters.updateState(projectId, state.id, {
        metadata: replaceSceneId ? withWardrobeSceneRefs(updated, replaceSceneId, true) : updated,
      });
    }
    assigned.set(characterId, state.id);
    return binding.characterName + ' · ' + state.name;
  }))];
}

export function bindDeferredWardrobe(
  characters: CharacterService, projectId: string, names: ReadonlyMap<string, string>,
  cast: readonly string[], sceneId: string, heading: CharacterLookScene | undefined,
): void {
  if (!heading) return;
  for (const name of new Set(cast)) {
    const characterId = characterByName(names, name);
    if (!characterId) continue;
    const states = characters.listStates(projectId, characterId);
    if (states.some((state) => characterLookScenes(state.metadata).some(({ scriptId, headingBlockId }) =>
      scriptId === heading.scriptId && headingBlockId === heading.headingBlockId))) continue;
    const planned = states.flatMap((state) => {
      try {
        const data = JSON.parse(state.metadata ?? '{}') as {
          geminiExchangeLook?: { pendingSceneRefs?: string[] };
        };
        const pending = data?.geminiExchangeLook?.pendingSceneRefs;
        return Array.isArray(pending) && pending.includes(sceneId) ? [{ state, data, pending }] : [];
      } catch {
        return [];
      }
    });
    if (planned.length !== 1) continue;
    const { state, data, pending } = planned[0]!;
    data.geminiExchangeLook!.pendingSceneRefs = pending.filter((id) => id !== sceneId);
    characters.updateState(projectId, state.id, {
      metadata: withCharacterLookScenes(JSON.stringify(data), [...characterLookScenes(state.metadata), heading]),
    });
  }
}

export function applyExchangeCharacterTimeline(
  db: Database.Database,
  characters: CharacterService,
  projectId: string,
  characterId: string,
  events: NonNullable<CharacterPatch['timelineEvents']>,
  lookStates: ReadonlyMap<string, string>,
  resolveScene: (ref: string) => string,
): void {
  const existing = characters.listTimelineEvents(projectId, { characterId, limit: 10_000 });
  const keys = new Set<string>();
  for (const event of events) {
    const key = event.eventKey ?? JSON.stringify([event.title, event.storyTimeLabel ?? '', event.exactDate ?? '']);
    if (keys.has(key)) throw new Error('同一角色的时间线事件标识重复。');
    keys.add(key);
    const sceneId = event.sceneRef ? resolveScene(event.sceneRef) : undefined;
    const stateId = event.resultingLookKey ? lookStates.get(event.resultingLookKey) : undefined;
    if (event.resultingLookKey && !stateId) throw new Error('角色时间线引用的造型不存在。');
    const requestedType = event.eventType.toUpperCase();
    const eventType = CHARACTER_TIMELINE_EVENT_TYPES.some((type) => type === requestedType) ? requestedType : 'CUSTOM';
    const prior = existing.find((item) => {
      try {
        const saved = JSON.parse(item.metadata ?? '{}') as { geminiExchangeEventKey?: string };
        return saved?.geminiExchangeEventKey === key;
      } catch {
        return false;
      }
    });
    const metadata = JSON.stringify({
      ...(prior?.metadata ? JSON.parse(prior.metadata) as Record<string, unknown> : {}),
      geminiExchangeEventKey: key,
      ...(requestedType === eventType ? {} : { originalEventType: event.eventType }),
      ...(sceneId ? { sceneId } : {}),
    });
    const data = {
      eventType, title: event.title, metadata,
      ...(event.description === undefined ? {} : { description: event.description }),
      ...(event.storyTimeLabel === undefined ? {} : { storyTimeLabel: event.storyTimeLabel }),
      ...(event.exactDate === undefined ? {} : { exactDate: event.exactDate }),
      ...(event.orderIndex === undefined ? {} : { orderIndex: event.orderIndex }),
    };
    const stored = prior
      ? characters.updateTimelineEvent(projectId, prior.id, data)
      : characters.createTimelineEvent({ projectId, ...data });
    const participant = characters.getTimelineParticipantRepository().findByEventId(stored.id)
      .find((row) => row.characterId === characterId);
    if (!participant) {
      characters.addTimelineParticipant({
        projectId, eventId: stored.id, characterId,
        ...(stateId ? { resultingStateId: stateId } : {}),
      });
    } else if (stateId && stateId !== participant.resultingStateId) {
      db.prepare('UPDATE t_character_timeline_event_participant SET resulting_state_id = ? WHERE id = ? AND project_id = ?')
        .run(stateId, participant.id, projectId);
    }
  }
}
