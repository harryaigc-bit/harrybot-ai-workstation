/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import { LIBRARIES } from './library-meta';
import { setupDatabase } from './testing/database-harness';
import type { DatabaseSeed } from './testing/database-harness';

const rig = setupDatabase();

const seed: DatabaseSeed = (fake) => {
  const close = fake.seedCategory('SHOT', '近景');
  fake.seedCategory('SHOT', '特写', close);
  fake.seedEntry('SHOT', '中近景', {
    categoryId: close,
    description: '胸部以上',
    fields: { definition: '胸部以上的画面', relatedShotSizes: ['中景', '近景'] },
  });
  fake.seedEntry('COSTUME', '旧毛衣', {
    fields: {
      parts: [{ name: '毛衣', note: '深灰' }, { name: '围巾' }],
      promptDescription: '洗旧的羊毛毛衣',
    },
  });
  fake.seedEntry('COSTUME', '我的风衣', {
    sourceIdentity: 'USER_CREATED',
    fields: { promptDescription: '深灰风衣' },
  });
  fake.seedEntry('PROP', '黄铜钥匙', { fields: { usageNotes: '开旧码头仓库' } });
};

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const crumbs = (): string[] =>
  [...u3().querySelectorAll('.crumbs b, .crumbs button')].map((el) => el.textContent ?? '');
const dialogButton = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const openLibrary = (name: string): Promise<void> => press(byText(u2(), '.nav-row', name));

describe('数据库 home and navigation', () => {
  it('lists the ten libraries in the approved order in U2 and as cards, with their entry counts', async () => {
    await rig.mount(seed);
    expect([...u2().querySelectorAll('.nav-row .grow')].map((el) => el.textContent)).toEqual(
      LIBRARIES.map((library) => library.name),
    );
    const cards = [...u3().querySelectorAll('.dcard')];
    expect(cards).toHaveLength(10);
    expect(cards[3]?.textContent).toContain('镜头库');
    expect(cards[3]?.textContent).toContain('1 项');
    expect(cards[5]?.textContent).toContain('2 项');
    expect(crumbs()).toEqual(['数据库']);
  });

  it('whole-database import and export stay visible and disabled with the reason', async () => {
    await rig.mount(seed);
    const imp = u3().querySelector<HTMLButtonElement>('[data-act="imp"]');
    const exp = u3().querySelector<HTMLButtonElement>('[data-act="exp"]');
    expect(imp?.disabled).toBe(true);
    expect(exp?.disabled).toBe(true);
    expect(imp?.title).toContain('尚未开放');
  });

  it('goes library → categories → entry with breadcrumbs and an explicit way back', async () => {
    await rig.mount(seed);
    await openLibrary('镜头库');
    expect(u2().querySelector('.u2-title')?.textContent).toBe('镜头库');
    expect(u2().querySelector('.u2-back')?.textContent).toBe('数据库');
    await press(byText(u2(), '.nav-row', '近景'));
    expect(crumbs()).toEqual(['数据库', '镜头库', '近景']);
    expect(u2().textContent).toContain('特写');
    await press(byText(u2(), '.nav-row', '中近景'));
    expect(u3().querySelector('h1')?.textContent).toBe('中近景');
    const labels = [...u3().querySelectorAll('.dsec > h3')].map((el) => el.textContent);
    expect(labels).toEqual(expect.arrayContaining(['基础定义', '景别关联', 'Prompt 描述', '标签']));
    expect(u3().textContent).toContain('胸部以上的画面');
    expect([...u3().querySelectorAll('.chip')].map((el) => el.textContent)).toEqual(
      expect.arrayContaining(['中景', '近景']),
    );
    expect(u3().textContent).toContain('系统');

    await press(u2().querySelector('.u2-back'));
    expect(u3().querySelector('h1')?.textContent).toBe('近景');
    await press(u2().querySelector('.u2-back'));
    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('数据库');
  });

  it('breadcrumbs jump straight back up', async () => {
    await rig.mount(seed);
    await openLibrary('镜头库');
    await press(byText(u2(), '.nav-row', '近景'));
    await press(byText(u2(), '.nav-row', '中近景'));
    await press(byText(u3(), '.crumbs button', '镜头库'));
    expect(crumbs()).toEqual(['数据库', '镜头库']);
  });

  it('remembers the position across a reload of the page', async () => {
    await rig.mount(seed);
    await openLibrary('镜头库');
    await press(byText(u2(), '.nav-row', '近景'));
    await rig.unmount();
    await rig.mount(seed);
    expect(crumbs()).toEqual(['数据库', '镜头库', '近景']);
  });

  it('opens the expression library when the route asks for it (角色库 link)', async () => {
    await rig.mount(seed, { subRoute: 'expr' });
    expect(u2().querySelector('.u2-title')?.textContent).toBe('表情库');
  });
});

describe('数据库 libraries with 通用库 and 作品集', () => {
  it('offers 通用库 and the open project, and keeps the project one disabled without a project', async () => {
    await rig.mount(seed, { noProject: true });
    await openLibrary('服装库');
    // no landing page: the library opens on its general categories; 数据库 | 作品集 is a scope switch above them
    const scope = u2().querySelector('[data-od-id="u2-scope"]');
    expect(scope?.querySelector('[data-od-id="u2-scope-library"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(
      scope?.querySelector<HTMLButtonElement>('[data-od-id="u2-scope-works"]')?.disabled,
    ).toBe(true);
    expect(u2().querySelector('[data-od-id="group-project"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="work-shared-materials"]')).toBeNull();
  });

  it('shows the generic costume fields: parts and the prompt text', async () => {
    await rig.mount(seed);
    await openLibrary('服装库');
    await press(byText(u2(), '.nav-row', '旧毛衣'));
    expect(u3().textContent).toContain('成套组成');
    expect([...u3().querySelectorAll('.chip')].map((el) => el.textContent)).toEqual(
      expect.arrayContaining(['毛衣· 深灰', '围巾']),
    );
    expect(u3().textContent).toContain('洗旧的羊毛毛衣');
  });

  it('copies only to the selected work and opens the new entry', async () => {
    await rig.mount((fake) => {
      seed(fake);
      fake.seedWork('雾港纪事');
      fake.seedWork('潮汐之下');
    });
    await openLibrary('服装库');
    await press(byText(u2(), '.nav-row', '旧毛衣'));
    await press(u3().querySelector('[data-act="use"]'));
    const picker = document.querySelector<HTMLSelectElement>('#fd-work');
    expect(picker?.value).toBe('');
    expect(rig.fake.api.createWorkEntry).not.toHaveBeenCalled();
    await selectOption(picker, rig.fake.works[1]!.storyId);
    await dialogButton('复制');
    await settle();
    expect(rig.fake.api.createWorkEntry).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p-1',
      workId: rig.fake.works[1]?.storyId,
      libraryKey: 'COSTUME',
      entry: {
        name: '旧毛衣',
        description: null,
        categoryPath: [],
        fields: { parts: '毛衣 | 深灰\n围巾', promptDescription: '洗旧的羊毛毛衣' },
        tags: [],
      },
    });
    expect(rig.fake.api.workScopeCopy).not.toHaveBeenCalled();
    expect(u3().textContent).toContain('旧毛衣');
    expect(document.body.textContent).toContain('已复制到作品');
    await press(byText(u3(), '.crumbs button', '作品集'));
    expect(u3().querySelector('[data-od-id="work-shared-materials"]')).toBeNull();
    expect(u3().querySelector('[aria-label="作品"]')?.textContent).toContain('潮汐之下');
  });

  it('cannot use an entry without a project, or in a read-only project', async () => {
    await rig.mount(seed, { noProject: true });
    await openLibrary('服装库');
    await press(byText(u2(), '.nav-row', '旧毛衣'));
    const use = u3().querySelector<HTMLButtonElement>('[data-act="use"]');
    expect(use?.disabled).toBe(true);
    expect(use?.title).toBe('请先打开项目。');
    await rig.mount(seed, { readOnly: true });
    expect(u3().querySelector<HTMLButtonElement>('[data-act="use"]')?.title).toContain('只读');
  });
});

describe('数据库 project facts and explicit sync', () => {
  const withFact: DatabaseSeed = (fake) => {
    seed(fake);
    fake.seedWork('雾港纪事');
    const source = fake.seedEntry('PROP', '怀表', { fields: { usageNotes: '新的说明' } });
    fake.seedFact(source, 'UPDATE_AVAILABLE');
    fake.differ(source.id, [
      { field: 'description', changeType: 'MODIFIED', sourceValue: '新', targetValue: '旧' },
    ]);
    fake.decisions(source.id, ['UPDATE', 'KEEP_CURRENT', 'DISCONNECT']);
  };
  const openFact = async (): Promise<void> => {
    await openLibrary('道具库');
    await press(u2().querySelector('[data-od-id="u2-scope-works"]'));
    expect(u2().querySelector('[data-od-id="group-project"]')).toBeNull();
    await press(byText(u3(), '[data-od-id="work-shared-materials"] .dcard', '怀表'));
  };

  it('shows where the fact came from and which decisions are available', async () => {
    await rig.mount(withFact);
    await openFact();
    const banner = u3().querySelector('.prov');
    expect(banner?.textContent).toContain('项目共享资料');
    expect(banner?.textContent).toContain('通用库有更新');
    expect(u3().querySelector<HTMLButtonElement>('[data-act="UPDATE"]')?.disabled).toBe(false);
    expect(u3().querySelector<HTMLButtonElement>('[data-act="DISCONNECT"]')?.disabled).toBe(false);
  });

  it('can copy a legacy snapshot into a work while keeping the shared entry', async () => {
    await rig.mount(withFact);
    await openFact();
    await press(byText(u3(), '.prov button', '复制到作品'));
    await selectOption(document.querySelector('#fd-work'), rig.fake.works[0]!.storyId);
    await dialogButton('复制');
    await settle();
    expect(rig.fake.api.createWorkEntry).toHaveBeenCalledWith(expect.objectContaining({
      workId: rig.fake.works[0]?.storyId,
      entry: expect.objectContaining({ name: '怀表' }),
    }));
    expect(rig.fake.api.syncExecuteDecision).not.toHaveBeenCalled();
    await press(byText(u3(), '.crumbs button', '作品集'));
    expect(u3().querySelector('[data-od-id="work-shared-materials"]')?.textContent).toContain('怀表');
  });

  it('lists only the differences, then synchronises only after the author confirms', async () => {
    await rig.mount(withFact);
    await openFact();
    await press(u3().querySelector('[data-act="diff"]'));
    await settle();
    expect(document.querySelector('.dialog')?.textContent).toContain('简介');
    expect(document.querySelector('.dialog tbody tr')?.textContent).toContain('新');
    await dialogButton('关闭');
    await press(u3().querySelector('[data-act="UPDATE"]'));
    expect(rig.fake.api.syncExecuteDecision).not.toHaveBeenCalled();
    await dialogButton('同步');
    await settle();
    expect(rig.fake.api.syncExecuteDecision).toHaveBeenCalledWith({
      sourceEntryId: rig.fake.entries.find((entry) => entry.name === '怀表')?.id,
      scopeType: 'PROJECT',
      scopeId: 'p-1',
      decision: 'UPDATE',
    });
    expect(u3().querySelector('.prov')?.textContent).toContain('与通用库一致');
  });

  it('keeps the current fact without confirmation and disconnects after one', async () => {
    await rig.mount(withFact);
    await openFact();
    await press(u3().querySelector('[data-act="KEEP_CURRENT"]'));
    await settle();
    expect(rig.fake.api.syncExecuteDecision).toHaveBeenLastCalledWith(
      expect.objectContaining({ decision: 'KEEP_CURRENT' }),
    );
    await press(u3().querySelector('[data-act="DISCONNECT"]'));
    await dialogButton('断联');
    await settle();
    expect(rig.fake.api.syncExecuteDecision).toHaveBeenLastCalledWith(
      expect.objectContaining({ decision: 'DISCONNECT' }),
    );
    expect(u3().querySelector('.prov')?.textContent).toContain('已断联');
  });

  it('refuses every decision in a read-only project', async () => {
    await rig.mount(withFact, { readOnly: true });
    await openFact();
    for (const decision of ['UPDATE', 'KEEP_CURRENT', 'DISCONNECT']) {
      const button = u3().querySelector<HTMLButtonElement>(`[data-act="${decision}"]`);
      expect(button?.disabled).toBe(true);
      expect(button?.title).toContain('只读');
    }
  });
});

describe('数据库 authoring in the generic libraries', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const afterSave = async (): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    await settle();
  };

  it('creates an entry in the current category and opens its editor', async () => {
    await rig.mount(seed);
    await openLibrary('镜头库');
    await press(byText(u2(), '.nav-row', '近景'));
    await press(u2().querySelector('[data-od-id="add-entry"]'));
    await typeInto(document.querySelector('.dialog input'), '过肩镜头');
    await press(byText(document, '.dialog .foot button', '添加'));
    await settle();
    expect(rig.fake.api.createLibraryEntry).toHaveBeenCalledWith({
      libraryKey: 'SHOT',
      categoryId: rig.fake.categories[0]?.id,
      name: '过肩镜头',
    });
    expect(u3().querySelector('[data-od-id="library-entry-editor"]')).not.toBeNull();
    expect(u3().querySelector('h1')?.textContent).toBe('过肩镜头');
  });

  it('autosaves the whole set of fields: text, one item per line, one part per line', async () => {
    await rig.mount(seed);
    await openLibrary('服装库');
    await press(byText(u2(), '.nav-row', '我的风衣'));
    const area = (name: string): HTMLTextAreaElement =>
      u3().querySelector<HTMLTextAreaElement>(`[data-bind="db-${name}"]`) ??
      (() => {
        throw new Error(name);
      })();
    await typeInto(area('parts'), '风衣 | 深灰\n围巾');
    await afterSave();
    expect(rig.fake.api.updateLibraryEntry).toHaveBeenLastCalledWith({
      entryId: rig.fake.entries.find((entry) => entry.name === '我的风衣')?.id,
      fields: {
        promptDescription: '深灰风衣',
        parts: [{ name: '风衣', note: '深灰' }, { name: '围巾' }],
      },
    });
    await typeInto(area('promptDescription'), '');
    await afterSave();
    expect(
      rig.fake.entries.find((entry) => entry.name === '我的风衣')?.fields['promptDescription'],
    ).toBe('');
    expect(u3().querySelector('.save-state')?.textContent).toBe('已自动保存');
  });

  it('a rejected save is reported and the text stays editable', async () => {
    await rig.mount(seed);
    await openLibrary('服装库');
    await press(byText(u2(), '.nav-row', '我的风衣'));
    rig.fake.api.updateLibraryEntry.mockRejectedValueOnce(
      new Error('Prompt 描述不能超过 2000 个字符'),
    );
    const area = u3().querySelector<HTMLTextAreaElement>('[data-bind="db-promptDescription"]');
    await typeInto(area, '很长');
    await afterSave();
    expect(u3().querySelector('.save-state')?.textContent).toBe('保存失败，请重试');
    expect(area?.value).toBe('很长');
  });

  it('official entries are read-only: no editor, no add-entry for dedicated libraries', async () => {
    await rig.mount(seed);
    await openLibrary('镜头库');
    await press(byText(u2(), '.nav-row', '近景'));
    await press(byText(u2(), '.nav-row', '中近景'));
    expect(u3().querySelector('[data-od-id="library-entry-editor"]')).toBeNull();
    await press(u2().querySelector('.u2-back'));
    await press(u2().querySelector('.u2-back'));
    await press(u2().querySelector('.u2-back'));
    await openLibrary('动作库');
    expect(u2().querySelector('[data-od-id="add-entry"]')).toBeNull();
  });

  it('links an expression to an idiom from the expression library', async () => {
    await rig.mount((fake) => {
      fake.seedEntry('EXPRESSION', '警觉');
      fake.seedEntry('IDIOM', '心如刀割', { sourceIdentity: 'USER_CREATED', fields: {} });
    });
    await openLibrary('俗语库');
    await press(byText(u2(), '.nav-row', '心如刀割'));
    await press(byText(u3(), 'button.chip', '关联表情'));
    await settle();
    await selectOption(
      document.querySelector('.dialog select'),
      rig.fake.entries.find((e) => e.name === '警觉')?.id ?? '',
    );
    await dialogButton('关联');
    await settle();
    expect(rig.fake.api.updateLibraryEntry).toHaveBeenLastCalledWith({
      entryId: rig.fake.entries.find((e) => e.name === '心如刀割')?.id,
      fields: { expressionRefs: [rig.fake.entries.find((e) => e.name === '警觉')?.id] },
    });
    expect(u3().textContent).toContain('警觉');
  });
});

describe('数据库 dedicated libraries', () => {
  it('shows an action from its own domain model', async () => {
    await rig.mount((fake) => {
      const entry = fake.seedEntry('ACTION', '拖行李行走');
      fake.actions.push({
        id: 'a-1',
        entryId: entry.id,
        name: '拖行李行走',
        description: '拖着箱子走过码头',
        category: '行走',
        bodyRegion: '全身',
        mode: 'SINGLE',
        bodyParts: ['手', '腿'],
        emotionContext: '疲惫',
        promptDescription: '缓慢拖行',
      } as never);
    });
    await openLibrary('动作库');
    await press(byText(u2(), '.nav-row', '拖行李行走'));
    expect(u3().textContent).toContain('拖着箱子走过码头');
    expect(u3().textContent).toContain('大类');
    expect(u3().textContent).toContain('手、腿');
  });

  it('shows an expression with its AU codes only from its own FACS composition', async () => {
    await rig.mount((fake) => {
      const entry = fake.seedEntry('EXPRESSION', '警觉');
      fake.expressions.push({
        id: 'x-1',
        entryId: entry.id,
        name: '警觉',
        description: null,
        facsCompositionJson: '[{"auNumber":"4"},{"auNumber":"5"}]',
      } as never);
    });
    await openLibrary('表情库');
    await press(byText(u2(), '.nav-row', '警觉'));
    expect([...u3().querySelectorAll('.au')].map((el) => el.textContent)).toEqual(['AU4', 'AU5']);
  });

  it('shows a dialogue with its turns and states that the analysis API is not connected', async () => {
    await rig.mount((fake) => {
      const entry = fake.seedEntry('DIALOGUE', '钥匙交接');
      fake.dialogues.set(entry.id, {
        dialogueCase: {
          id: 'd-1',
          sceneContext: '渡轮站检票口',
          dramaticGoal: '交出钥匙',
        } as never,
        participantSlots: [{ slotId: 's1', label: '林见月' } as never],
        turns: [
          { id: 't-1', speakerSlotId: 's1', text: '先看证据。', pause: 2, tone: '冷' } as never,
        ],
      });
    });
    await openLibrary('对话库');
    await press(byText(u2(), '.nav-row', '钥匙交接'));
    expect(u3().querySelector('.turn q')?.textContent).toBe('先看证据。');
    expect(u3().textContent).toContain('渡轮站检票口');
    expect(u3().textContent).toContain('尚未接入');
    expect(byText(u3(), 'button', '查看分析结果')?.hasAttribute('disabled')).toBe(true);
  });

  it('表情库 keeps the fixed FACS 系统 block: 2D 资料 reads the AU units, 3D 编辑 opens the authoring entry', async () => {
    await rig.mount((fake) => {
      fake.facsUnits.push(
        {
          id: 'u-1',
          auNumber: '4',
          name: '眉毛下压',
          description: null,
          muscleGroup: '眉部',
          laterality: null,
          facialRegion: '上脸',
        } as never,
        {
          id: 'u-2',
          auNumber: '12',
          name: '嘴角上扬',
          description: null,
          muscleGroup: null,
          laterality: null,
          facialRegion: '下脸',
        } as never,
      );
      fake.facsSets.push({
        id: 'f-1',
        name: '默认扩展集',
        description: null,
        isDefault: 1,
        status: 'ACTIVE',
      } as never);
    });
    await openLibrary('表情库');
    const three = u2().querySelector<HTMLButtonElement>('[data-od-id="facs-3d"]');
    expect(three?.disabled).toBe(false);
    expect(three?.textContent).toContain('3D 编辑');
    await press(u2().querySelector('[data-od-id="facs-2d"]'));
    await settle();
    const page = u3().querySelector('[data-od-id="facs-2d-page"]');
    expect(page?.textContent).toContain('AU 4'); // the design's card code
    expect(page?.textContent).toContain('眉毛下压');
    expect(page?.textContent).toContain('嘴角上扬');
    expect(page?.textContent).toContain('默认扩展集');
    expect(crumbs()).toEqual(['数据库', '表情库', '2D 资料']);

    // 3D 编辑 opens the ONE integrated editor inside the same U3: no intermediate preview or list page, the
    // editor's own top bar (name, 保存, open / new) and 3D stage; the user's own expressions are opened from its menu
    await press(u2().querySelector('[data-od-id="facs-3d"]'));
    await settle();
    const editor = u3().querySelector('[data-od-id="facs-3d-page"]');
    expect(editor?.querySelector('[data-testid="authoring-workspace"]')).not.toBeNull();
    expect(editor?.querySelector('[data-od-id="model-viewport"]')).not.toBeNull();
    expect(editor?.querySelector('[data-od-id="authoring-topbar"]')).not.toBeNull();
    expect(editor?.querySelector('[data-od-id="facs-3d-new"]')?.textContent).toContain('新建表情');
    expect(editor?.textContent).not.toContain('头部预览');
    expect(u3().querySelector('.u3-top')).toBeNull(); // the editor replaces the breadcrumb row
    // a pseudo page is not a library entry: no entry detail is requested for it
    expect(rig.fake.api.getLibraryEntry).not.toHaveBeenCalled();
  });
});

const unit = (auNumber: string, name: string, extra: Record<string, unknown> = {}): never =>
  ({
    id: `u-${auNumber}`,
    auNumber,
    name,
    description: null,
    muscleGroup: null,
    laterality: null,
    facialRegion: null,
    ...extra,
  }) as never;

describe('数据库 表情库 › 2D 资料 (AU cards of the design)', () => {
  const openAuPage = async (): Promise<Element> => {
    await openLibrary('表情库');
    await press(u2().querySelector('[data-od-id="facs-2d"]'));
    await settle();
    return u3().querySelector('[data-od-id="facs-2d-page"]') as Element;
  };
  const cards = (page: Element): string[] =>
    [...page.querySelectorAll('.auc')].map((card) => card.getAttribute('data-od-id') ?? '');
  const seedUnits: DatabaseSeed = (fake) => {
    fake.facsUnits.push(
      unit('AU1', 'Inner Brow Raiser', { facialRegion: 'upper' }),
      unit('AU5', 'Upper Lid Raiser', { facialRegion: 'upper' }),
      unit('AU12', 'Lip Corner Puller', {
        facialRegion: 'lower',
        description: 'Pulls the lip corners.',
      }),
      unit('AU99', 'Some Future Unit', { facialRegion: 'lower', description: 'Not in the table.' }),
    );
  };

  it('shows the header with the real unit count, the search box and the two browse modes', async () => {
    await rig.mount(seedUnits);
    const page = await openAuPage();
    expect(page.querySelector('.auhead h1')?.textContent).toBe('AU 资料');
    expect(page.querySelector('.auhint')?.textContent).toBe('4 个动作单元');
    expect(page.querySelector('input[aria-label="搜索 AU"]')?.getAttribute('placeholder')).toBe(
      '搜索 AU 编号或名称',
    );
    expect([...page.querySelectorAll('.seg button')].map((button) => button.textContent)).toEqual([
      '全部 AU',
      '按面部分区',
    ]);
  });

  it('renders one card per unit: Chinese name, face-region tag, description and, without a picture, no picture box at all', async () => {
    await rig.mount(seedUnits);
    const page = await openAuPage();
    expect(cards(page)).toEqual(['au-card-1', 'au-card-5', 'au-card-12', 'au-card-99']);
    const first = page.querySelector('[data-od-id="au-card-1"]') as Element;
    expect(first.querySelector('strong')?.textContent).toBe('内眉上扬'); // English-named unit → Chinese name
    expect(first.querySelector('.badge')?.textContent).toBe('眉 / 额头');
    expect(first.querySelector('.brief')?.textContent).toContain('内侧眉梢向上提起');
    expect(first.querySelector('.refslot, .fmap, .cap')).toBeNull();
    expect(page.querySelector('[data-od-id="au-card-5"] .badge')?.textContent).toBe('眼 / 眼睑');
    expect(page.querySelector('[data-od-id="au-card-12"] .badge')?.textContent).toBe(
      '口 / 唇 / 下颌',
    );
    // a unit the table does not know keeps its stored English name and description, still with a region tag
    const unknown = page.querySelector('[data-od-id="au-card-99"]') as Element;
    expect(unknown.querySelector('strong')?.textContent).toBe('Some Future Unit');
    expect(unknown.querySelector('.brief')?.textContent).toBe('Not in the table.');
  });

  it('search narrows by AU number, Chinese name, English name or region; nothing found says so', async () => {
    await rig.mount(seedUnits);
    const page = await openAuPage();
    const search = page.querySelector('input[aria-label="搜索 AU"]');
    await typeInto(search, '12');
    expect(cards(page)).toEqual(['au-card-12']);
    await typeInto(search, 'au 5');
    expect(cards(page)).toEqual(['au-card-5']);
    await typeInto(search, '眉毛');
    expect(cards(page)).toEqual([]);
    expect(page.querySelector('.empty')?.textContent).toBe('没有匹配的 AU');
    await typeInto(search, '内眉');
    expect(cards(page)).toEqual(['au-card-1']);
    await typeInto(search, 'lip corner');
    expect(cards(page)).toEqual(['au-card-12']);
    await typeInto(search, '眼');
    expect(cards(page)).toContain('au-card-5');
  });

  it('按面部分区 groups the cards under the region headings with their counts', async () => {
    await rig.mount(seedUnits);
    const page = await openAuPage();
    await press(byText(page, '.seg button', '按面部分区'));
    const headings = [...page.querySelectorAll('.sec-h')].map((head) => head.textContent);
    expect(headings).toEqual(['眉 / 额头1 个 AU', '眼 / 眼睑1 个 AU', '口 / 唇 / 下颌2 个 AU']);
    await press(byText(page, '.seg button', '全部 AU'));
    expect(page.querySelectorAll('.sec-h')).toHaveLength(0);
    expect(cards(page)).toHaveLength(4);
  });

  it('a card opens the unit’s detail with the design text and the stored English facts', async () => {
    await rig.mount(seedUnits);
    const page = await openAuPage();
    await press(page.querySelector('[data-od-id="au-card-1"]'));
    const detail = document.querySelector('[data-od-id="au-card-expanded"]') as Element;
    expect(detail.textContent).toContain('内眉上扬');
    expect(detail.textContent).toContain('动作说明');
    expect(detail.textContent).toContain('额肌内侧部');
    expect(detail.textContent).toContain('Inner Brow Raiser');
    expect(detail.querySelector('.refslot, .fmap, .cap')).toBeNull();
    await press(byText(document, '.dialog .foot button', '关闭'));
    expect(document.querySelector('[data-od-id="au-card-expanded"]')).toBeNull();
  });
});
