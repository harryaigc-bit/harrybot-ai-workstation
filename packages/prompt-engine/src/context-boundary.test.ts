import { expect, it } from 'vitest';
import { CharacterService } from '@hairuibo/character-core';
import { ScriptService } from '@hairuibo/screenplay-engine';
import type {
  PromptConfiguration,
  PromptInput,
  PromptInputControls,
} from '@hairuibo/prompt-domain';
import { buildPromptContext, readPromptFacts } from './index';
import { usePromptFactFixture } from './testing/fact-fixture';

const fixture = usePromptFactFixture();
const config: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'h3',
  modelVersion: 'h3-version',
  outputMode: 'hairuibo_native_h3',
};

it('preserves unordered source selection identity and changes for real public-service edits', async () => {
  const characters = new CharacterService(fixture.projectDb);
  const second = characters.createCharacter({
    projectId: fixture.projectId,
    collectionId: fixture.character.collectionId,
    name: '周遥',
  });
  const selection = {
    ...fixture.selection,
    characters: [
      ...fixture.selection.characters,
      { characterId: second.character.id, stateId: second.defaultState.id },
    ],
  };
  const first = await buildPromptContext(
    await readPromptFacts(fixture.projectId, selection, fixture.readers),
    { kind: 'SCRIPT' },
    config,
  );
  const reordered = await buildPromptContext(
    await readPromptFacts(
      fixture.projectId,
      { ...selection, characters: [...selection.characters].reverse() },
      fixture.readers,
    ),
    { kind: 'SCRIPT' },
    config,
  );
  expect(reordered.sourceFingerprint).toBe(first.sourceFingerprint);
  new ScriptService(fixture.projectDb).addBlock(fixture.projectId, {
    documentId: fixture.script.document.id,
    index: 1,
    type: 'DIALOGUE',
    text: '你到了吗？',
  });
  const edited = await buildPromptContext(
    await readPromptFacts(fixture.projectId, selection, fixture.readers),
    { kind: 'SCRIPT' },
    config,
  );
  expect(edited.sourceFingerprint).not.toBe(first.sourceFingerprint);
  expect(edited.script?.parsed.sourceText).toContain('你到了吗？');
});

it.each([
  null,
  [],
  { kind: 'NATURAL_LANGUAGE', text: 123 },
  { kind: 'INVALID', text: '等待' },
  { kind: 'NATURAL_LANGUAGE', text: '等待', h3GrammarPreference: 'base' },
])('rejects malformed input at the real public boundary (%j)', async (malformed) => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  await expect(buildPromptContext(facts, malformed as PromptInput, config)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0005',
  });
});

it.each([
  null,
  { required: [123] },
  { forbidden: null },
  { targetDuration: Number.NaN },
  { h3MaxSegmentDuration: 15 },
])('rejects malformed controls at the real public boundary (%j)', async (malformed) => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  await expect(
    buildPromptContext(facts, { kind: 'SCRIPT' }, config, malformed as PromptInputControls),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0005' });
});
