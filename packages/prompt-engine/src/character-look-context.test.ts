import { it, expect } from 'vitest';
import { CharacterService } from '@hairuibo/character-core';
import { ScriptService } from '@hairuibo/screenplay-engine';
import {
  withCharacterLookScenes,
  characterLookScenes,
  withCharacterLookNotes,
} from '@hairuibo/shared-types';
import { usePromptFactFixture } from './testing/fact-fixture';
import {
  resolveScriptCharacterSelection,
  readPromptFactsSync,
  buildPromptContext,
  loadDirectorCore,
  generateWorkspaceDirector,
} from './index';
const f = usePromptFactFixture();
it('the old text-only adapter drops state images; the image-capable host sends exactly one image and the public Core plan still validates', async () => {
  const fixturePath = '../tests/support/neutral-planning.mjs';
  const { createPublicNeutralFixture } = await import(/* @vite-ignore */ fixturePath);
  const { director, transport } = await createPublicNeutralFixture('t2v', f.projectId),
    context = structuredClone(director.context),
    id = context.coreContext.characters[0].characterId;
  context.coreContext.characters[0].clothing = '黑色防水外套';
  context.coreContext.characters[0].currentState = '雨夜形象';
  context.coreContext.materials.referenceImages = [
    {
      materialId: crypto.randomUUID(),
      kind: 'image',
      subjectBindings: [id],
      referencePurpose: 'appearance',
      modelInput: {
        kind: 'image',
        mimeType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
      },
    },
  ];
  transport.capabilities = { multimodal: false };
  transport.requests = [];
  const core = await loadDirectorCore();
  await core.generateDirectorPlan({
    context: context.coreContext,
    skillId: 'director',
    tokenMode: 'balanced',
    apiAdapter: transport,
    creativeProfile: 'MOVIE',
  });
  expect(transport.requests.length).toBeGreaterThan(0);
  expect(
    transport.requests.every(
      (request: { attachments?: unknown[] }) => !request.attachments?.length,
    ),
  ).toBe(true);
  transport.requests = [];
  transport.capabilities = { multimodal: true };
  const result = await generateWorkspaceDirector(context, transport);
  expect(result.planning.validation.errors).toEqual([]);
  transport.requests = [];
  const scenePropImage = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQzwAEjFAMAAJVAQKeL1hPAAAAAElFTkSuQmCC';
  context.coreContext.materials.referenceImages.push({
    materialId: crypto.randomUUID(),
    kind: 'image',
    referencePurpose: 'environment',
    subjectBindings: [],
    modelInput: {
      kind: 'image',
      mimeType: 'image/png',
      data: scenePropImage,
    },
  });
  const skippedCharResult = await generateWorkspaceDirector(context, transport, {
    skipCharacterSheetImages: true,
  });
  expect(skippedCharResult.planning.validation.errors).toEqual([]);
  const requestsWithAttachments = transport.requests.filter(
    (request: { attachments?: { data?: string }[]; prompt: string }) =>
      Boolean(request.attachments?.length),
  );
  expect(requestsWithAttachments.length).toBeGreaterThan(0);
  expect(
    requestsWithAttachments.every(
      (request: { attachments?: { data?: string }[]; prompt: string }) =>
        request.attachments?.length === 1 &&
        request.attachments[0]?.data === scenePropImage &&
        request.prompt.includes('黑色防水外套'),
    ),
  ).toBe(true);
}, 30000);
it('selects the assigned costume by native scene ID, inherits identity, and carries appearance into Core instead of just a name', async () => {
  const service = new CharacterService(f.projectDb),
    scripts = new ScriptService(f.projectDb);
  service.updateState(f.projectId, f.character.defaultStateId, {
    profileFields: {
      face: '圆脸，左眉小痣',
      hairStyle: '黑色短发',
      height: '168cm',
      topWear: '灰色常服',
    },
    generalNotesOverride: '人物弧光：逐渐勇敢',
  });
  const heading = scripts.addBlock(f.projectId, {
    documentId: f.script.document.id,
    index: 1,
    type: 'SCENE_HEADING',
    text: '第二场 内景 礼堂 夜',
  });
  scripts.addBlock(f.projectId, {
    documentId: f.script.document.id,
    index: 2,
    type: 'ACTION',
    text: `${f.character.name}收好手机。`,
  });
  const look = service.createState({
    projectId: f.projectId,
    characterId: f.character.id,
    name: '晚宴礼服',
  });
  service.updateState(f.projectId, look.id, {
    profileFields: { topWear: '深蓝礼服', accessories: '银色项链' },
    metadata: withCharacterLookNotes(
      withCharacterLookScenes(null, [
        { scriptId: f.script.document.id, headingBlockId: heading.id },
      ]),
      '左臂擦伤，额前碎发湿润',
    ),
  });
  const readers = {
    ...f.readers,
    characterCandidates: () => [{ id: f.character.id, name: f.character.name }],
    characterStates: (p: string, c: string) => service.listStates(p, c),
  };
  const input = { kind: 'SCRIPT' as const, sceneHeadingBlockId: heading.id },
    selected = { ...f.selection, characters: [] };
  delete selected.sceneId;
  const selection = resolveScriptCharacterSelection(f.projectId, input, selected, readers);
  expect(selection.characters).toEqual([{ characterId: f.character.id, stateId: look.id }]);
  const facts = readPromptFactsSync(f.projectId, selection, readers),
    context = await buildPromptContext(facts, input, {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    });
  expect(context.coreContext.characters[0]).toMatchObject({
    currentState: '晚宴礼服',
    face: '圆脸，左眉小痣',
    hairstyle: '黑色短发',
    body: '168cm',
    clothing: '深蓝礼服',
    accessories: '银色项链',
  });
  expect(JSON.stringify(context.coreContext.characters)).not.toContain('灰色常服');
  expect(context.coreContext.characters[0]?.generalState).toContain('左臂擦伤');
  expect(JSON.stringify(context.coreContext.characters)).not.toContain('人物弧光');
  const copy = service.copyState(f.projectId, look.id, '雨夜礼服');
  expect(characterLookScenes(copy.metadata)).toEqual([]);
  expect(copy.profileFields?.['topWear']).toBe('深蓝礼服');
  expect(() =>
    service.updateState(f.projectId, copy.id, {
      metadata:
        look.metadata ??
        withCharacterLookScenes(null, [
          { scriptId: f.script.document.id, headingBlockId: heading.id },
        ]),
    }),
  ).toThrow('该场已使用');
});
it('rejects foreign or deleted scene assignments without changing state data', () => {
  const service = new CharacterService(f.projectDb),
    before = service.getState(f.projectId, f.character.defaultStateId);
  expect(() =>
    service.updateState(f.projectId, before.id, {
      profileFields: { topWear: '不应写入' },
      metadata: withCharacterLookScenes(null, [
        { scriptId: f.script.document.id, headingBlockId: crypto.randomUUID() },
      ]),
    }),
  ).toThrow('有效剧本');
  expect(service.getState(f.projectId, before.id)).toEqual(before);
});
