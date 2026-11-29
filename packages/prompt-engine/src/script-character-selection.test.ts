import { CharacterService } from '@hairuibo/character-core';
import { it, expect } from 'vitest';
import { readPromptFactsSync, buildPromptContext, resolveScriptCharacterSelection } from './index';
import { usePromptFactFixture } from './testing/fact-fixture';
import { randomUUID } from 'node:crypto';
const f = usePromptFactFixture();
it('automatically binds native-script prose and aliases to a real character without treating camera text as a person', async () => {
  const heading = randomUUID(),
    base = f.script.blocks[0]!;
  new CharacterService(f.projectDb).updateCharacter(f.projectId, f.character.id, {
    aliases: '小岚',
  });
  const doc: typeof f.script = {
    ...f.script,
    blocks: [
      {
        ...base,
        id: heading,
        index: 0,
        sceneId: null,
        type: 'SCENE_HEADING',
        text: '第1场 外景 天井 日',
      },
      {
        ...base,
        id: randomUUID(),
        index: 1,
        sceneId: null,
        type: 'ACTION',
        text: `【升降镜头】从天井升到二楼
小岚（30岁）走入院内，收好手机。
小岚
我们回家吧。`,
      },
    ],
  };
  const readers = {
    ...f.readers,
    script: () => doc,
    characterCandidates: () => [{ id: f.character.id, name: f.character.name, aliases: '小岚' }],
  };
  const input = { kind: 'SCRIPT' as const, sceneHeadingBlockId: heading },
    selected = { ...f.selection, characters: [] };
  delete selected.sceneId;
  const selection = resolveScriptCharacterSelection(f.projectId, input, selected, readers);
  expect(selection.characters).toEqual([{ characterId: f.character.id }]);
  expect(selected.characters).toEqual([]);
  const facts = readPromptFactsSync(f.projectId, selection, readers);
  const context = await buildPromptContext(facts, input, {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  });
  expect(context.coreContext.characters).toContainEqual(
    expect.objectContaining({ characterId: f.character.id, displayName: f.character.name }),
  );
  expect(context.script?.directorSource?.characters.map((x) => x.id)).toContain(f.character.id);
  expect(context.script?.directorSource?.characters.some((x) => x.name.includes('镜头'))).toBe(
    false,
  );
});
it('uses only the selected scene, preserves a chosen state, and rejects ambiguous aliases', () => {
  const heading = f.script.blocks[0]!.id;
  const doc: typeof f.script = {
    ...f.script,
    blocks: [
      { ...f.script.blocks[0]!, id: heading, type: 'SCENE_HEADING', index: 0, text: '第一场' },
      { ...f.script.blocks[0]!, id: randomUUID(), type: 'ACTION', index: 1, text: '小岚走来。' },
    ],
  };
  const readers = {
    ...f.readers,
    script: () => doc,
    characterCandidates: () => [
      { id: f.character.id, name: '林岚', aliases: '小岚' },
      { id: f.foreignCharacter.id, name: '第二人', aliases: '小岚' },
    ],
  };
  const input = { kind: 'SCRIPT' as const, sceneHeadingBlockId: heading };
  expect(() =>
    resolveScriptCharacterSelection(
      f.projectId,
      input,
      { ...f.selection, characters: [] },
      readers,
    ),
  ).toThrow('对应多个角色');
  expect(
    resolveScriptCharacterSelection(f.projectId, input, f.selection, readers).characters,
  ).toEqual(f.selection.characters);
});

it('does not inject scene script characters into coreContext during single-segment generation when selection.characters is empty', async () => {
  const heading = randomUUID(),
    base = f.script.blocks[0]!;
  const doc: typeof f.script = {
    ...f.script,
    blocks: [
      {
        ...base,
        id: heading,
        index: 0,
        sceneId: null,
        type: 'SCENE_HEADING',
        text: '第1场 外景 老街 日',
      },
      {
        ...base,
        id: randomUUID(),
        index: 1,
        sceneId: null,
        type: 'ACTION',
        text: `${f.character.name}站在巷口。\n陌生路人贴上一张通知书。`,
      },
    ],
  };
  const readers = {
    ...f.readers,
    script: () => doc,
    characterCandidates: () => [{ id: f.character.id, name: f.character.name, aliases: null }],
  };
  const selection = { ...f.selection, characters: [], assets: [] };
  delete selection.sceneId;
  const input = {
    kind: 'SCRIPT' as const,
    sceneHeadingBlockId: heading,
    portfolioSegmentId: randomUUID(),
  };
  const facts = readPromptFactsSync(f.projectId, selection, readers);
  const context = await buildPromptContext(facts, input, {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  });
  expect(context.coreContext.characters).toEqual([]);
});
