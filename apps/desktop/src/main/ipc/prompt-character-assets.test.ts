import { it, expect } from 'vitest';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { withCharacterReferenceAssets } from './prompt-character-assets';
it('drops manual left-panel materials in SCRIPT mode and attaches only automatic character state sheets', () => {
  const draft: PromptWorkspaceDraft = {
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'SCRIPT' },
    controls: {},
    selection: {
      characters: [{ characterId: 'person', stateId: 'evening' }],
      assets: ['old-sheet', 'manual'],
    },
    assetSelections: [
      {
        owner: 'asset',
        id: 'old-sheet',
        type: 'image',
        role: { role: 'character-reference', purpose: '角色状态参考：daytime' },
        subjectBindings: ['person'],
      },
      { owner: 'asset', id: 'manual', type: 'image', role: { role: 'scene-reference' } },
    ],
    materialPlacements: [
      { materialId: 'old-sheet', slot: 'referenceImages', referencePurpose: 'appearance' },
      { materialId: 'manual', slot: 'referenceImages', referencePurpose: 'environment' },
    ],
  };
  const before = structuredClone(draft),
    readers = {
      character: () => {
        throw Error('Explicit state required');
      },
      characterReferences: () => [{ assetId: 'new-sheet', purpose: 'appearance' as const }],
    };
  const next = withCharacterReferenceAssets('project', draft, readers);
  expect(next.selection.assets).toEqual(['new-sheet']);
  expect(next.assetSelections.map((item) => item.id)).toEqual(['new-sheet']);
  expect(next.assetSelections.find((item) => item.id === 'new-sheet')).toMatchObject({
    subjectBindings: ['person'],
    role: { role: 'character-reference' },
  });
  expect(next.materialPlacements).toEqual([
    {
      materialId: 'new-sheet',
      slot: 'referenceImages',
      referencePurpose: 'appearance',
    },
  ]);
  expect(draft).toEqual(before);
  expect(withCharacterReferenceAssets('project', next, readers)).toEqual(next);
});

it('keeps manual left-panel materials in NATURAL_LANGUAGE mode while clearing stale character-state markers', () => {
  const draft: PromptWorkspaceDraft = {
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 'i2v',
      targetModel: 'h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '雨夜街头' },
    controls: {},
    selection: {
      characters: [],
      assets: ['old-sheet', 'manual'],
    },
    assetSelections: [
      {
        owner: 'asset',
        id: 'old-sheet',
        type: 'image',
        role: { role: 'character-reference', purpose: '角色状态参考：daytime' },
        subjectBindings: ['person'],
      },
      { owner: 'asset', id: 'manual', type: 'image', role: { role: 'scene-reference' } },
    ],
    materialPlacements: [
      { materialId: 'old-sheet', slot: 'referenceImages', referencePurpose: 'appearance' },
      { materialId: 'manual', slot: 'referenceImages', referencePurpose: 'environment' },
    ],
  };
  const next = withCharacterReferenceAssets('project', draft, {
    character: () => {
      throw Error('Unused');
    },
    characterReferences: () => [],
  });
  expect(next.selection.assets).toEqual(['manual']);
  expect(next.assetSelections.map((item) => item.id)).toEqual(['manual']);
  expect(next.materialPlacements).toEqual([
    { materialId: 'manual', slot: 'referenceImages', referencePurpose: 'environment' },
  ]);
});

it('attaches targetStateId appearance reference sheets when searchText matches a transformation behavior', () => {
  const draft: PromptWorkspaceDraft = {
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'SCRIPT' },
    controls: {},
    selection: {
      characters: [{ characterId: 'person', stateId: 'evening' }],
      assets: [],
    },
    assetSelections: [],
    materialPlacements: [],
  };
  const readers = {
    character: () => ({
      character: { id: 'person', name: '林知夏' },
      state: {
        id: 'evening',
        name: '常服状态',
        metadata: JSON.stringify({
          characterBehaviors: [
            {
              id: 'b_morph',
              kind: 'SIGNATURE_SEQUENCE',
              name: '铠甲变身',
              triggers: ['铠甲变身'],
              videoPrompt: 'raises the morpher and transforms into crimson armor',
              targetStateId: 'armor',
            },
          ],
        }),
      },
      relations: [],
    }),
    characterReferences: (_projectId: string, _characterId: string, stateId?: string) =>
      stateId === 'armor'
        ? [{ assetId: 'armor-sheet', purpose: 'appearance' as const }]
        : [{ assetId: 'new-sheet', purpose: 'appearance' as const }],
  } as unknown as Parameters<typeof withCharacterReferenceAssets>[2];

  const next = withCharacterReferenceAssets('project', draft, readers, '林知夏启动铠甲变身');
  expect(next.selection.assets).toEqual(['new-sheet', 'armor-sheet']);
  const armorSelection = next.assetSelections.find((item) => item.id === 'armor-sheet');
  expect(armorSelection).toMatchObject({
    subjectBindings: ['person'],
    role: { role: 'character-reference' },
  });
  expect(armorSelection?.role.purpose).toContain('变身/变化后目标形象');
  expect(withCharacterReferenceAssets('project', next, readers, '林知夏启动铠甲变身')).toEqual(
    next,
  );
});
