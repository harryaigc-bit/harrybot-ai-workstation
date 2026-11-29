import { characterNames, matchCharacterNames } from '@hairuibo/prompt-domain';
import type { ParsedScriptDocument, ScriptDocument } from '@prompt-skills/h3-prompt-director';
import type { PromptSourceFacts } from './fact-contract';
import type { PromptScriptScene } from '@hairuibo/prompt-domain';
import { createHash } from 'node:crypto';

/** Project authored scene excerpts; legacy full-document callers keep their strict binding checks. */
export function projectDirectorScriptSource(
  parsed: ParsedScriptDocument,
  facts: PromptSourceFacts,
  selectedScene?: PromptScriptScene,
): ScriptDocument | undefined {
  if (selectedScene && facts.script && parsed.scenes.length) {
    const documentId = facts.script.value.document.id;
    const source = globalThis.structuredClone(parsed);
    const candidates = facts.characters.map((item) => ({
      id: item.value.character.id,
      name: item.value.character.name,
      aliases: item.value.character.aliases,
    }));
    const canonical = (name: string): string | undefined => {
      const normalized = name
        .normalize('NFKC')
        .trim()
        .replace(/[（(].*$/u, '')
        .trim()
        .toLocaleLowerCase();
      const matches = candidates.filter((item) =>
        characterNames(item).some((name) => name.toLocaleLowerCase() === normalized),
      );
      return matches.length === 1 ? matches[0]?.id : undefined;
    };
    const map = (id: string): string => {
      const authored = source.characters.find((item) => item.id === id),
        matched = canonical(authored?.name ?? '');
      return (
        matched ??
        `script-character:${documentId}:${createHash('sha256')
          .update(authored?.name ?? id)
          .digest('hex')
          .slice(0, 16)}`
      );
    };
    const sceneId = facts.scene?.value.id ?? `script-block:${selectedScene.headingBlockId}`;
    const first = source.scenes[0];
    if (!first) return undefined;
    const dialogues = source.scenes
      .flatMap((item) => item.dialogues)
      .filter((item) => item.sourceSpan.start >= selectedScene.headingTextLength);
    const actions = source.scenes
      .flatMap((item) => item.actions)
      .filter((item) => item.sourceSpan.start >= selectedScene.headingTextLength);
    const authoredCharacters = source.characters.filter(
      (character) =>
        (canonical(character.name) !== undefined || !/[【】\n：:]/u.test(character.name)) &&
        (character.firstAppearance.start >= selectedScene.headingTextLength ||
          dialogues.some((dialogue) => dialogue.characterId === character.id) ||
          actions.some((action) => action.actor === character.name)),
    );
    const authoredIds = new Set(authoredCharacters.map((character) => character.id));
    // A native SCENE_HEADING owns its body even when its prose contains an INT./EXT. line.
    const scene = {
      ...first,
      id: sceneId,
      index: selectedScene.index,
      sourceText: source.sourceText,
      sourceSpan: source.sourceSpan,
      characters: [
        ...new Set(
          source.scenes
            .flatMap((item) => item.characters)
            .filter((id) => authoredIds.has(id))
            .map(map),
        ),
      ],
      dialogues: dialogues
        .filter((dialogue) => authoredIds.has(dialogue.characterId))
        .map((dialogue) => ({
          ...dialogue,
          characterId: map(dialogue.characterId),
        })),
      actions,
      beats: source.scenes.flatMap((item) => item.beats),
    };
    const characters = authoredCharacters.map((character) => {
      const id = map(character.id);
      const selected = facts.characters.find((item) => item.value.character.id === id);
      const notes = selected?.value.effective.baseRelationshipNotes;
      return {
        ...character,
        id,
        ...(notes !== null && notes !== undefined ? { relationships: notes } : {}),
      };
    });
    const present = matchCharacterNames(
      source.sourceText.slice(selectedScene.headingTextLength),
      candidates,
    ).characters;
    for (const candidate of present) {
      if (characters.some((item) => item.id === candidate.id)) continue;
      const name =
        characterNames(candidate).find((name) => source.sourceText.includes(name)) ??
        candidate.name;
      const start = Math.max(
          selectedScene.headingTextLength,
          source.sourceText.indexOf(name, selectedScene.headingTextLength),
        ),
        prefix = source.sourceText.slice(0, start),
        span = {
          start,
          end: start + name.length,
          line: prefix.split('\n').length,
          column: start - (prefix.lastIndexOf('\n') + 1) + 1,
        };
      characters.push({
        id: candidate.id,
        name: candidate.name,
        sourceText: name,
        sourceSpan: span,
        firstAppearance: span,
      });
    }
    scene.characters = [
      ...new Set([...scene.characters, ...characters.map((character) => character.id)]),
    ];
    return { ...source, id: facts.script.value.document.id, scenes: [scene], characters };
  }
  if (
    !facts.scene ||
    !facts.script ||
    parsed.scenes.length !== 1 ||
    !facts.script.value.blocks.every((block) => block.sceneId === facts.scene?.value.id)
  )
    return undefined;
  const ids = new Map<string, string>();
  for (const character of parsed.characters) {
    const selected = facts.characters.filter(
      (item) => item.value.character.name === character.name,
    );
    const match = selected[0];
    if (selected.length !== 1 || !match) return undefined;
    ids.set(character.id, match.value.character.id);
  }
  const map = (id: string): string => ids.get(id) ?? id;
  const sceneId = facts.scene.value.id;
  const source = globalThis.structuredClone(parsed);
  source.id = facts.script.value.document.id;
  source.characters = source.characters.map((character) => {
    const selected = facts.characters.find((item) => item.value.character.id === map(character.id));
    const relationships = selected?.value.effective.baseRelationshipNotes;
    return {
      ...character,
      id: map(character.id),
      ...(relationships !== null && relationships !== undefined ? { relationships } : {}),
    };
  });
  source.scenes = source.scenes.map((scene) => ({
    ...scene,
    id: sceneId,
    characters: scene.characters.map(map),
    dialogues: scene.dialogues.map((dialogue) => ({
      ...dialogue,
      characterId: map(dialogue.characterId),
    })),
  }));
  return source;
}
