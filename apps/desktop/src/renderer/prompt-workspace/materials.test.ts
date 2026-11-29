import { describe, expect, it } from 'vitest';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import {
  addMaterial,
  dropIncompatible,
  incompatibilities,
  materialsOf,
  modeSwitchText,
  otherRoles,
  placementsFor,
  removeMaterial,
  rewriteMentions,
  roleKeyOf,
  setRole,
} from './materials';
import type { MaterialChange } from './materials';
import { MODE_NAMES, modelChoices } from './prompt-model';

const draft = (): PromptWorkspaceDraft => ({
  configuration: {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 'r2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  },
  selection: { characters: [{ characterId: 'c-1' }], assets: [] },
  input: { kind: 'NATURAL_LANGUAGE', text: '' },
  controls: {},
  assetSelections: [],
  materialPlacements: [],
});

const image = (id: string): { id: string; label: string; mimeType: string } => ({
  id,
  label: id,
  mimeType: 'image/png',
});
const video = (id: string): { id: string; label: string; mimeType: string } => ({
  id,
  label: id,
  mimeType: 'video/mp4',
});

function expectChange(result: MaterialChange | { error: string }): MaterialChange {
  if ('error' in result) throw new Error(result.error);
  return result;
}

function withImages(count: number, mode: 'i2v' | 'fl2v' | 'r2v' | 'rv2v' = 'r2v'): MaterialChange {
  let state: MaterialChange = { draft: draft(), memory: {} };
  for (let index = 1; index <= count; index += 1) {
    state = expectChange(addMaterial(state.draft, state.memory, mode, image(`a${index}`)));
  }
  return state;
}

describe('adding reference materials', () => {
  it('keeps membership, order and the placement of the current mode in the draft', () => {
    const { draft: next } = withImages(2);
    expect(next.selection.assets).toEqual(['a1', 'a2']);
    expect(next.assetSelections.map((item) => [item.id, item.type, item.owner])).toEqual([
      ['a1', 'image', 'asset'],
      ['a2', 'image', 'asset'],
    ]);
    expect(next.assetSelections[0]?.subjectBindings).toEqual(['c-1']);
    expect(next.materialPlacements).toEqual([
      { materialId: 'a1', slot: 'referenceImages' },
      { materialId: 'a2', slot: 'referenceImages' },
    ]);
  });

  it('refuses a kind the mode does not take, with the design’s reason', () => {
    const none = addMaterial(draft(), {}, 't2v', image('a1'));
    expect(none).toEqual({ error: '当前模式无需参考素材' });
    expect(addMaterial(draft(), {}, 'i2v', video('v1'))).toEqual({
      error: '当前模式不支持视频素材',
    });
    expect(addMaterial(draft(), {}, 'r2v', { id: 'x', label: 'x', mimeType: 'audio/mp3' })).toEqual(
      {
        error: '参考素材只支持图片和视频。',
      },
    );
  });

  it('stops at the mode’s count and at the design’s maximum', () => {
    const two = withImages(2, 'fl2v');
    expect(addMaterial(two.draft, two.memory, 'fl2v', image('a3'))).toEqual({
      error: '当前模式仅支持首帧与尾帧',
    });
    const nine = withImages(9);
    expect(addMaterial(nine.draft, nine.memory, 'r2v', image('a10'))).toEqual({
      error: '参考图片最多9张',
    });
    const videos = (['v1', 'v2', 'v3'] as const).reduce<MaterialChange>(
      (state, id) => expectChange(addMaterial(state.draft, state.memory, 'r2v', video(id))),
      { draft: draft(), memory: {} },
    );
    expect(addMaterial(videos.draft, videos.memory, 'r2v', video('v4'))).toEqual({
      error: '参考视频最多3个',
    });
    expect(addMaterial(nine.draft, nine.memory, 'r2v', image('a3'))).toEqual({
      error: '这个素材已经在参考素材里。',
    });
  });

  it('removes a material and the role it held', () => {
    const start = withImages(2, 'rv2v');
    const roled = setRole(start.draft, start.memory, 'rv2v', 'a1', 'char');
    const removed = removeMaterial(roled.draft, roled.memory, 'rv2v', 'a1');
    expect(removed.draft.selection.assets).toEqual(['a2']);
    expect(removed.memory['a1']).toBeUndefined();
    expect(removed.draft.materialPlacements.map((item) => item.materialId)).toEqual(['a2']);
  });
});

describe('roles', () => {
  it('a role sets the slot and purpose the compiler needs', () => {
    const start = withImages(2, 'rv2v');
    const roled = setRole(start.draft, start.memory, 'rv2v', 'a1', 'scene');
    expect(roled.draft.materialPlacements[0]).toEqual({
      materialId: 'a1',
      slot: 'referenceImages',
      referencePurpose: 'environment',
    });
    const frames = withImages(2, 'fl2v');
    const first = setRole(frames.draft, frames.memory, 'fl2v', 'a1', 'first');
    const last = setRole(first.draft, first.memory, 'fl2v', 'a2', 'last');
    expect(last.draft.materialPlacements.map((item) => [item.materialId, item.slot])).toEqual([
      ['a1', 'firstFrame'],
      ['a2', 'lastFrame'],
    ]);
  });

  it('a unique role moves to the new material instead of conflicting', () => {
    const start = withImages(2, 'fl2v');
    const first = setRole(start.draft, start.memory, 'fl2v', 'a1', 'first');
    const moved = setRole(first.draft, first.memory, 'fl2v', 'a2', 'first');
    expect(roleKeyOf(moved.memory, 'a1', 'image', 'fl2v')).toBeNull();
    expect(roleKeyOf(moved.memory, 'a2', 'image', 'fl2v')).toBe('first');
  });

  it('clearing a role returns the material to the mode’s default slot', () => {
    const start = withImages(1, 'i2v');
    const roled = setRole(start.draft, start.memory, 'i2v', 'a1', 'base');
    expect(roled.draft.materialPlacements[0]?.slot).toBe('inputImage');
    const cleared = setRole(roled.draft, roled.memory, 'i2v', 'a1', null);
    expect(cleared.draft.materialPlacements[0]?.slot).toBe('referenceImages');
  });

  it('the role of another mode is remembered by asset id and comes back with that mode', () => {
    const start = withImages(2, 'rv2v');
    const roled = setRole(start.draft, start.memory, 'rv2v', 'a2', 'char');
    expect(otherRoles(roled.memory, 'a2', 'image', 'r2v')).toEqual([
      { mode: 'rv2v', label: '角色参考' },
    ]);
    const asR2v = placementsFor(roled.draft, roled.memory, 'r2v');
    expect(asR2v.every((item) => item.referencePurpose === undefined)).toBe(true);
    const back = placementsFor(roled.draft, roled.memory, 'rv2v');
    expect(back.find((item) => item.materialId === 'a2')?.referencePurpose).toBe('identity');
  });
});

describe('switching the generation mode', () => {
  it('lists what no longer fits: everything of a disabled kind, the part past the count otherwise', () => {
    const start = withImages(4);
    expect(incompatibilities(start.draft, 'r2v')).toEqual([]);
    expect(incompatibilities(start.draft, 'fl2v')).toEqual([
      { kind: 'image', cap: 2, count: 4, drop: [2, 3] },
    ]);
    expect(incompatibilities(start.draft, 'v2v')).toEqual([
      { kind: 'image', cap: 0, count: 4, drop: [0, 1, 2, 3] },
    ]);
    expect(modeSwitchText(MODE_NAMES, 'fl2v', incompatibilities(start.draft, 'fl2v'))).toBe(
      '切换到首尾帧后，当前超出的2张参考图片（仅保留前 2 张）将不再适用，将被清空。是否清空并切换？',
    );
    expect(modeSwitchText(MODE_NAMES, 'v2v', incompatibilities(start.draft, 'v2v'))).toContain(
      '仅保留源视频输入',
    );
  });

  it('drops the incompatible materials and fixes the @图片N references in the brief', () => {
    const start = withImages(4);
    const withText = {
      ...start.draft,
      input: { kind: 'NATURAL_LANGUAGE' as const, text: '@图片1 走向 @图片3，再看 @图片4 。' },
    };
    const bad = incompatibilities(withText, 'fl2v');
    const result = dropIncompatible(withText, start.memory, 'fl2v', bad);
    expect(result.draft.selection.assets).toEqual(['a1', 'a2']);
    expect(result.draft.input).toEqual({ kind: 'NATURAL_LANGUAGE', text: '@图片1 走向，再看。' });
    expect(materialsOf(result.draft, 'image')).toHaveLength(2);
  });
});

describe('rewriteMentions', () => {
  it('renumbers later references when earlier images are removed', () => {
    expect(rewriteMentions('@图片2 与 @图片3', [0])).toBe('@图片1 与 @图片2');
    expect(rewriteMentions('@图片1 与 @图片3', [0])).toBe('与 @图片2');
    expect(rewriteMentions('没有引用', [0, 1])).toBe('没有引用');
  });
});

describe('model choices (D-2)', () => {
  const target = (id: string, name: string, compileAvailable: boolean, reason?: string): never =>
    ({
      definition: { id, displayName: name, version: '1' },
      compileAvailable,
      unavailableReason: reason,
    }) as never;

  it('always shows the six frozen models; the registry decides which can be chosen', () => {
    const options = {
      targets: [
        target('minimax_h3', 'MiniMax H3', true),
        target('seedance_2_5', 'Seedance 2.5', true),
        target('kling_3_0', 'Kling 3.0', false, '编译器未实现'),
        target('runway_gen_4_5', 'Runway Gen-4.5', true),
      ],
      planning: [],
    };
    const choices = modelChoices(options);
    expect(choices.map((choice) => choice.label)).toEqual([
      'MiniMax H3',
      'Seedance 2.5',
      'Seedance 2.0',
      'Kling 3.0',
      'Veo 3.1',
      'Gemini Omni 1.2 Flash',
    ]);
    expect(choices.map((choice) => choice.enabled)).toEqual([true, true, false, false, false, false]);
    expect(choices[2]?.reason).toBe('当前版本没有登记这个模型，暂不可用。');
    expect(choices[3]?.reason).toBe('编译器未实现');
    expect(choices.some((choice) => choice.label.includes('Runway'))).toBe(false);
  });

  it('before the capabilities are known nothing is offered as working', () => {
    const choices = modelChoices(null);
    expect(choices).toHaveLength(6);
    expect(choices.every((choice) => !choice.enabled && choice.reason === '模型能力尚未载入')).toBe(
      true,
    );
  });
});
