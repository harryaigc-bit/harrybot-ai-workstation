/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { withCharacterBehaviors } from '@hairuibo/shared-types';
import { blur, byText, press, settle, typeInto } from '../testing/dom-helpers';
import { ALL_FIELDS, SECTIONS } from './profile-sections';
import { setupCharacters } from './testing/characters-harness';
import type { CharactersSeed } from './testing/characters-harness';

const rig = setupCharacters();

const seed: CharactersSeed = (fake) => {
  const drama = fake.seedCollection('雾港纪事', 'SHORT_DRAMA', '雾港纪事');
  const lin = fake.seedCharacter(drama.id, '林见月', '调查记者');
  fake.seedCharacter(drama.id, '陆沉舟', '男二');
  const state = fake.states.get(lin.defaultStateId);
  if (state) {
    fake.states.set(state.id, {
      ...state,
      ageLabel: '32',
      coreBiographyOverride: '长期追查渡轮事故。',
      profileFields: { gender: '女', height: '168 cm', catchphrase: '先看证据。' },
    });
  }
  fake.relations.push({
    id: 'r-1',
    fromCharacterId: lin.id,
    fromName: '林见月',
    toCharacterId: 'c-other',
    toName: '陆沉舟',
    label: '同盟',
    tone: 'POSITIVE',
  });
  fake.events.push({
    id: 'e-1',
    projectId: 'p-1',
    eventType: 'LIFE_EVENT',
    title: '警觉',
    description: '抵达雾港',
    storyTimeLabel: '第 1 集',
    exactDate: null,
    orderIndex: 0,
    metadata: null,
    createdAt: '',
    updatedAt: '',
    characterIds: [lin.id],
  });
};

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const editor = (): Element =>
  document.querySelector('[data-od-id="character-profile-editor"]') ?? document.body;
const field = (id: string): HTMLInputElement | HTMLTextAreaElement => {
  const input = editor().querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[data-bind="c-${id}"]`,
  );
  if (!input) throw new Error(`profile field ${id} not found`);
  return input;
};
const openSection = (id: string): Promise<void> =>
  press(u3().querySelector(`[data-profile-section="${id}"]`));
const saveSection = (): Promise<void> => press(byText(editor(), '.foot button', '保存'));
const cancelSection = (): Promise<void> => press(byText(editor(), '.foot button', '取消'));

async function openCharacter(name: string): Promise<void> {
  if (!u3().querySelector('.char-wall-card-open')) {
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(byText(u2(), '.nav-row', '雾港纪事'));
  }
  await press(byText(u3(), '.char-wall-card-open', name));
}

const afterSave = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('角色库 基础资料', () => {
  it('shows legacy behaviors in all three editable fields with only a shortcut inside the editor', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const actor = fake.characters.find(({ name }) => name === '林见月')!;
      const state = fake.states.get(actor.defaultStateId)!;
      fake.states.set(state.id, { ...state, metadata: withCharacterBehaviors(null, [{
        id: 'legacy-behavior', kind: 'HABIT_ACTION', name: '捏紧证件',
        triggers: ['被追问时'], videoPrompt: '右手拇指压紧证件边缘。',
      }, {
        id: 'legacy-expression', kind: 'MICRO_EXPRESSION', name: '敛起眉峰',
        triggers: ['看见证人时'], videoPrompt: '两眉收紧。',
      }]) });
    });
    await openCharacter('林见月');
    expect(u3().textContent).not.toContain('查看特征行为');
    const card = u3().querySelector('[data-profile-section="act"]');
    expect(card?.textContent).toContain('捏紧证件');
    expect(card?.textContent).toContain('敛起眉峰');
    expect(card?.querySelector('.character-profile-empty-chips')).toBeNull();
    await openSection('act');
    expect(field('habits').value).toContain('捏紧证件：被追问时');
    expect(field('emotionActions').value).toContain('敛起眉峰');
    expect(field('signatureActions').value).toContain('捏紧证件');
    await typeInto(field('habits'), '主动松开证件');
    await saveSection();
    const state = rig.fake.states.get(rig.fake.characters[0]!.defaultStateId)!;
    expect(state.baseBehaviorHabitsOverride).toBe('主动松开证件');
    expect(state.profileFields?.['emotionActions']).toContain('敛起眉峰');
    expect(state.profileFields?.['signatureActions']).toContain('捏紧证件');
    await openSection('act');
    await press(byText(editor(), 'button', '前往特征行为页编辑 →'));
    expect(document.querySelector('[data-od-id="character-profile-editor"]')).toBeNull();
    expect(u3().querySelector('[role="tab"][data-v="behavior"]')?.getAttribute('aria-selected')).toBe('true');
  });
  it('shows seven summary cards and opens all 33 fields in their section dialogs', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    expect(ALL_FIELDS).toHaveLength(33);
    const titles = [...u3().querySelectorAll('.character-profile-card-title')].map(
      (el) => el.textContent,
    );
    expect(titles).toEqual(SECTIONS.map((section) => section.title));
    expect(SECTIONS.map((section) => section.fields.length)).toEqual([6, 8, 5, 6, 4, 3, 1]);
    expect(u3().querySelectorAll('input, textarea')).toHaveLength(0);
    const labels: (string | null)[] = [];
    for (const section of SECTIONS) {
      await openSection(section.id);
      labels.push(...[...editor().querySelectorAll('.field > label')].map((el) => el.textContent));
      await cancelSection();
    }
    expect(labels).toEqual(ALL_FIELDS.map((field) => field.label));
    expect(u3().textContent).not.toContain('编辑角色的基本事实');
  });

  it('reads each field from where it is stored', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('base');
    expect(field('name').value).toBe('林见月');
    expect(field('label').value).toBe('调查记者');
    expect(field('age').value).toBe('32');
    expect(field('brief').value).toBe('长期追查渡轮事故。');
    expect(field('gender').value).toBe('女');
    await cancelSection();
    await openSection('look');
    expect(field('height').value).toBe('168 cm');
    expect(field('hairColor').value).toBe('');
    await cancelSection();
    await openSection('lang');
    expect(field('catchphrase').value).toBe('先看证据。');
  });

  it('saves each section to the existing stores and refreshes card summaries', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('look');
    await typeInto(field('hairColor'), '深棕');
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
    await saveSection();
    await afterSave();
    expect(u3().querySelector('[data-od-id="char-sec-look"]')?.textContent).toContain('深棕');
    await openSection('base');
    await typeInto(field('age'), '33');
    await typeInto(field('label'), '主角');
    await typeInto(field('name'), '林见月（青年）');
    await saveSection();
    await afterSave();
    const stateId = rig.fake.characters[0]?.defaultStateId ?? '';
    expect(rig.fake.api.updateCharacterState).toHaveBeenCalledWith({
      projectId: 'p-1',
      stateId,
      profileFields: { hairColor: '深棕' },
    });
    expect(rig.fake.api.updateCharacterState).toHaveBeenCalledWith({
      projectId: 'p-1',
      stateId,
      ageLabel: '33',
    });
    expect(rig.fake.api.updateCharacter).toHaveBeenCalledWith({
      projectId: 'p-1',
      characterId: rig.fake.characters[0]?.id,
      roleLabel: '主角',
    });
    expect(rig.fake.api.renameCharacter).toHaveBeenCalledWith({
      projectId: 'p-1',
      characterId: rig.fake.characters[0]?.id,
      newName: '林见月（青年）',
    });
    expect(u3().querySelector('.chead h1')?.textContent).toBe('林见月（青年）');
    expect(u3().querySelector('.save-state')?.textContent).toBe('已自动保存');
    await press(u3().querySelector('.character-ip-overview-back'));
    expect(u3().textContent).toContain('林见月（青年）');
  });

  it('clearing a field saves null so the value is really removed', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('look');
    await typeInto(field('height'), '');
    await saveSection();
    await afterSave();
    const stateId = rig.fake.characters[0]?.defaultStateId ?? '';
    expect(rig.fake.api.updateCharacterState).toHaveBeenCalledWith({
      projectId: 'p-1',
      stateId,
      profileFields: { height: null },
    });
    expect(rig.fake.states.get(stateId)?.profileFields).toEqual({
      gender: '女',
      catchphrase: '先看证据。',
    });
  });

  it('refuses an over-long value with a Chinese message and never writes it', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('base');
    await typeInto(field('gender'), '女'.repeat(101));
    await saveSection();
    await blur(field('gender'));
    expect(editor().textContent).toContain('「性别」最多 100 个字符。');
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
    await typeInto(field('name'), '   ');
    await saveSection();
    expect(editor().textContent).toContain('角色姓名不能为空。');
    expect(rig.fake.api.renameCharacter).not.toHaveBeenCalled();
  });

  it('reports a rejected write on the save indicator and keeps the text editable', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('cloth');
    rig.fake.api.updateCharacterState.mockRejectedValueOnce(new Error('保存没有成功，请重试'));
    await typeInto(field('shoes'), '短靴');
    await saveSection();
    await afterSave();
    expect(u3().querySelector('.save-state')?.textContent).toBe('保存失败，请重试');
    expect(field('shoes').value).toBe('短靴');
    expect(editor().textContent).toContain('保存没有成功，请重试');
    await saveSection();
    expect(document.querySelector('[data-od-id="character-profile-editor"]')).toBeNull();
    await openSection('cloth');
    expect(field('shoes').value).toBe('短靴');
  });

  it('keeps each character’s data separate when switching between characters', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('base');
    expect(field('gender').value).toBe('女');
    await typeInto(field('gender'), '旧角色草稿');
    await press(u3().querySelector('.character-ip-overview-back'));
    await press(byText(u3(), '.char-wall-card-open', '陆沉舟'));
    expect(document.querySelector('[data-od-id="character-profile-editor"]')).toBeNull();
    await openSection('base');
    expect(field('name').value).toBe('陆沉舟');
    expect(field('gender').value).toBe('');
    expect(field('label').value).toBe('男二');
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
  });

  it('cancels a draft without writing or changing the card', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('look');
    await typeInto(field('height'), '180 cm');
    await cancelSection();
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
    expect(u3().querySelector('[data-od-id="char-sec-look"]')?.textContent).toContain('168 cm');
    await openSection('look');
    expect(field('height').value).toBe('168 cm');
  });

  it('isolates section drafts even if another card is activated while the editor is mounted', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await openSection('base');
    await typeInto(field('gender'), '未保存');
    await openSection('look');
    expect(field('height').value).toBe('168 cm');
    await saveSection();
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus in the dialog and returns it to the card on Escape', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    const card = u3().querySelector<HTMLButtonElement>('[data-profile-section="base"]');
    card?.focus();
    await openSection('base');
    const save = byText(editor(), '.foot button', '保存') as HTMLButtonElement;
    save.focus();
    await act(async () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      ),
    );
    expect(document.activeElement).toBe(field('name'));
    await act(async () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(document.activeElement).toBe(save);
    await act(async () =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(document.querySelector('[data-od-id="character-profile-editor"]')).toBeNull();
    expect(document.activeElement).toBe(card);
  });

  it('shows 人物关系 and 状态节点 as the engine records them', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    expect(u3().querySelector('[data-od-id="character-relations"]')?.textContent).toContain(
      '陆沉舟',
    );
    expect(u3().querySelector('[data-od-id="character-relations"]')?.textContent).toContain('同盟');
    expect(u3().querySelector('[data-od-id="character-state-nodes"]')?.textContent).toContain(
      '第 1 集',
    );
    await openCharacter('陆沉舟');
    expect(u3().textContent).toContain('暂无人物关系');
    expect(u3().textContent).toContain('暂无状态节点');
  });

  it('cannot be edited in a read-only project', async () => {
    await rig.mount(seed, { readOnly: true });
    await openCharacter('林见月');
    await openSection('base');
    expect(field('gender').readOnly).toBe(true);
    expect(field('gender').title).toContain('只读');
    await typeInto(field('gender'), '男');
    await afterSave();
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
    expect(byText(editor(), '.foot button', '保存')).toBeNull();
    const copy = u3().querySelector<HTMLButtonElement>('[data-act="copy"]');
    expect(copy?.disabled).toBe(true);
  });

  it('displays AI-populated visualMetadata, appearanceNotes and state overrides in read-only summary rows', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const id = fake.characters[0]?.defaultStateId ?? '';
      const existing = fake.states.get(id);
      if (!existing) throw new Error('missing state');
      fake.states.set(id, {
        ...existing,
        birthDateOverride: '1964-05-12',
        birthplaceOverride: '武汉汉口',
        baseVoiceReferenceOverride: '沙哑略带地方口音',
        generalNotesOverride: '全剧灵魂人物',
        visualMetadata: JSON.stringify({
          bodyType: '微驼清瘦',
          face: '眼袋深重、眼神倔强',
          costumePalette: '深蓝褪色工服',
          signatureItems: '破旧红色双肩包',
          visualNotes: '雨夜路灯冷色调反光',
        }),
        metadata: JSON.stringify({
          appearanceNotes: '常年穿洗得发白的深蓝保洁工服',
          relatedAssetCards: [
            {
              id: 'clothing-1',
              role: 'clothing',
              referenceId: null,
              label: '泛白保洁工服',
              notes: '袖口磨毛带褪色印字',
            },
          ],
        }),
      });
    });
    await openCharacter('林见月');
    expect(u3().querySelectorAll('input, textarea')).toHaveLength(0);
    expect(u3().querySelector('[data-od-id="char-sec-base"]')?.textContent).toContain('1964-05-12');
    expect(u3().querySelector('[data-od-id="char-sec-base"]')?.textContent).toContain('武汉汉口');
    const lookCard = u3().querySelector('[data-od-id="char-sec-look"]');
    expect(lookCard?.textContent).toContain('微驼清瘦');
    expect(lookCard?.textContent).toContain('常年穿洗得发白的深蓝保洁工服');
    const clothCard = u3().querySelector('[data-od-id="char-sec-cloth"]');
    expect(clothCard?.textContent).toContain('已补充');
    expect(clothCard?.textContent).toContain('深蓝褪色工服');
    expect(clothCard?.textContent).toContain('泛白保洁工服 · 袖口磨毛带褪色印字');
    expect(u3().querySelector('[data-od-id="char-sec-lang"]')?.textContent).toContain(
      '沙哑略带地方口音',
    );
    expect(u3().querySelector('[data-od-id="char-sec-story"]')?.textContent).toContain(
      '全剧灵魂人物',
    );
  });
});

describe('角色库 character actions', () => {
  it('adds a character to the open collection and opens it on 基础资料', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(byText(u2(), '.nav-row', '雾港纪事'));
    await press(u3().querySelector('[data-od-id="char-wall-add"]'));
    await typeInto(document.querySelector('.dialog input'), '阿岚');
    await press(document.querySelector('[data-od-id="char-create-submit"]'));
    await settle();
    expect(rig.fake.api.createCharacter).toHaveBeenCalledWith({
      projectId: 'p-1',
      collectionId: rig.fake.collections[0]?.id,
      name: '阿岚',
    });
    expect(u3().querySelector('.chead h1')?.textContent).toBe('阿岚');
  });

  it('复制为独立副本 from a 作品 saves the copy into the 通用角色库 with its profile and leaves the 作品 as it is', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    await press(u3().querySelector('[data-act="copy"]'));
    await settle();
    // the copy is made in the general library (its own project id), carrying the 基础资料
    expect(rig.fake.api.createCharacter).toHaveBeenCalledWith(
      // (the stand-in API shows the same character on both sides, so the copy takes the next free name)
      expect.objectContaining({
        projectId: 'general-character-library',
        name: expect.stringContaining('林见月'),
      }),
    );
    expect(rig.fake.api.updateCharacterState).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'general-character-library',
        profileFields: expect.objectContaining({ gender: '女' }),
      }),
    );
    expect(document.body.textContent).toContain('保存到通用角色库');
    // nothing is copied inside the 作品 any more, and the open character stays selected
    expect(rig.fake.api.copyCharacter).not.toHaveBeenCalled();
    expect(u3().querySelector('.chead h1')?.textContent).toBe('林见月');
  });

  it('shows the references and requires the checkbox before deleting a referenced character', async () => {
    await rig.mount(seed);
    await openCharacter('林见月');
    rig.fake.guard(rig.fake.characters[0]?.id ?? '', ['剧本 3 场', '作品关系图 1 处']);
    await press(u3().querySelector('.character-ip-overview-back'));
    await act(async () => {
      u3()
        .querySelector(`[data-od-id="char-wall-card-${rig.fake.characters[0]?.id}"]`)
        ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await settle();
    await press(byText(document, '.menu button', '删除角色'));
    await settle();
    const dialog = document.querySelector('.dialog');
    expect(dialog?.textContent).toContain('剧本 3 场');
    expect(dialog?.textContent).toContain('作品关系图 1 处');
    const confirm = byText(document, '.dialog .foot button', '删除角色') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const box = document.querySelector<HTMLInputElement>('.dialog input[type="checkbox"]');
    await act(async () => box?.click());
    expect(confirm.disabled).toBe(false);
    await press(confirm);
    await settle();
    expect(rig.fake.api.deleteCharacter).toHaveBeenCalledWith({
      projectId: 'p-1',
      characterId: expect.any(String),
      force: true,
    });
    expect(u3().textContent).not.toContain('林见月');
  });

  it('deletes an unreferenced character without force', async () => {
    await rig.mount(seed);
    await openCharacter('陆沉舟');
    await press(u3().querySelector('[aria-label="更多操作"]'));
    await settle();
    await press(byText(document, '.menu button', '删除角色'));
    await settle();
    const box = document.querySelector<HTMLInputElement>('.dialog input[type="checkbox"]');
    await act(async () => box?.click());
    await press(byText(document, '.dialog .foot button', '删除角色'));
    await settle();
    expect(rig.fake.api.deleteCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ force: false }),
    );
  });
});
