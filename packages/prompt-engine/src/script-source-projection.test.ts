import { expect, it } from 'vitest';
import { readPromptFacts, buildPromptContext, loadDirectorCore } from './index';
import { usePromptFactFixture } from './testing/fact-fixture';
import { projectDirectorScriptSource } from './script-source-projection';
import { randomUUID } from 'node:crypto';

const fixture = usePromptFactFixture();

it('sends only the chosen native scene to Core and keeps unbound authored characters usable', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  if (!facts.script) throw new Error('Missing fixture script');
  delete facts.scene;
  facts.characters = [];
  facts.requiredFacts = ['script.directorSource'];
  const base = facts.script.value.blocks[0]!;
  const first = randomUUID(),
    second = randomUUID();
  facts.script.value = {
    ...facts.script.value,
    blocks: [
      {
        ...base,
        id: first,
        index: 0,
        sceneId: null,
        type: 'SCENE_HEADING',
        text: '第1场 外/内景 天井 日',
      },
      { ...base, id: randomUUID(), index: 1, sceneId: null, text: '林岚：我把手机收起来。' },
      {
        ...base,
        id: second,
        index: 2,
        sceneId: null,
        type: 'SCENE_HEADING',
        text: '第2场 内景 车站 夜',
      },
      { ...base, id: randomUUID(), index: 3, sceneId: null, text: '林岚：末班车还没来。' },
    ],
  };
  const before = structuredClone(facts);
  const configuration = {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  } as const;
  const context = await buildPromptContext(
    facts,
    { kind: 'SCRIPT', sceneHeadingBlockId: second },
    configuration,
  );
  const core = await loadDirectorCore();
  expect(context.script?.directorSource?.scenes).toHaveLength(1);
  expect(context.script?.directorSource?.scenes[0]?.id).toBe(`script-block:${second}`);
  expect(context.coreContext.creationText).toContain('末班车还没来');
  expect(context.coreContext.creationText).not.toContain('手机');
  expect(context.script?.parsed.sourceText).toBe('第2场 内景 车站 夜\n林岚：末班车还没来。');
  expect(context.gaps.some((gap) => gap.field === 'script.directorSource')).toBe(false);
  expect(core.mapScriptDocumentToDirectorIR(context.script!.directorSource!).scenes).toHaveLength(
    1,
  );
  expect(core.understandDrama(context.script!.directorSource!).sourceDocument?.scenes).toHaveLength(
    1,
  );
  const character = context.script?.directorSource?.characters[0];
  expect(character?.name).toBe('林岚');
  expect(context.coreContext.characters).toContainEqual(
    expect.objectContaining({ characterId: character?.id, displayName: '林岚' }),
  );
  const earlier = await buildPromptContext(
    facts,
    { kind: 'SCRIPT', sceneHeadingBlockId: first },
    configuration,
  );
  expect(earlier.script?.directorSource?.characters[0]?.id).toBe(character?.id);
  expect(earlier.sourceFingerprint).not.toBe(context.sourceFingerprint);
  expect(facts).toEqual(before);
  await expect(
    buildPromptContext(facts, { kind: 'SCRIPT', sceneHeadingBlockId: randomUUID() }, configuration),
  ).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0002',
    message: expect.stringContaining('重新选择场次'),
  });
});
it('projects only explicit native block/Scene binding and exact unique Character identity while preserving parser evidence', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const core = await loadDirectorCore();
  const parsed = new core.ScreenplayParser().parse({
    text: 'EXT. 雨棚 - NIGHT\n林岚：我看到了。\n林岚将手机收入口袋。',
  });
  const before = globalThis.structuredClone(parsed);
  const source = projectDirectorScriptSource(parsed, facts);
  expect(source?.id).toBe(fixture.script.document.id);
  expect(source?.scenes[0]?.id).toBe(fixture.scene.id);
  expect(source?.characters[0]?.id).toBe(fixture.character.id);
  expect(source?.scenes[0]?.dialogues[0]?.characterId).toBe(fixture.character.id);
  expect(source?.scenes[0]?.actions).toEqual(parsed.scenes[0]?.actions);
  expect(parsed).toEqual(before);
});
it('does not guess a Scene or Character binding for multiple scenes, unbound blocks or ambiguous names', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const core = await loadDirectorCore();
  const parsed = new core.ScreenplayParser().parse({ text: 'EXT. 雨棚 - NIGHT\n林岚：我看到了。' });
  const unbound = globalThis.structuredClone(facts);
  if (unbound.script?.value.blocks[0])
    unbound.script.value.blocks[0] = { ...unbound.script.value.blocks[0], sceneId: null };
  expect(projectDirectorScriptSource(parsed, unbound)).toBeUndefined();
  const multiple = new core.ScreenplayParser().parse({
    text: 'EXT. 雨棚 - NIGHT\n林岚：我看到了。\nINT. 客厅 - NIGHT\n林岚：等一下。',
  });
  expect(projectDirectorScriptSource(multiple, facts)).toBeUndefined();
  const ambiguous = globalThis.structuredClone(facts);
  const character = ambiguous.characters[0];
  if (character) ambiguous.characters.push(globalThis.structuredClone(character));
  expect(projectDirectorScriptSource(parsed, ambiguous)).toBeUndefined();
});
it('reports unbound Script strategy facts explicitly and blocks when the caller requires that projection', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  if (facts.script?.value.blocks[0])
    facts.script.value.blocks[0] = { ...facts.script.value.blocks[0], sceneId: null };
  const config = {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  } as const;
  const context = await buildPromptContext(facts, { kind: 'SCRIPT' }, config);
  expect(context.gaps).toContainEqual(
    expect.objectContaining({
      field: 'script.directorSource',
      status: 'unmapped',
      required: false,
    }),
  );
  facts.requiredFacts = ['script.directorSource'];
  await expect(buildPromptContext(facts, { kind: 'SCRIPT' }, config)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0003',
  });
});
