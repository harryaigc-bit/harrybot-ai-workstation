/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import { setupDatabase } from './testing/database-harness';

const rig = setupDatabase();
const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const openLibrary = async (key: string): Promise<void> => {
  await press(u2().querySelector(`[data-od-id="lib-${key}"]`));
  await settle(6);
  // U2 shows one scope at a time: these tests work in 作品集 (a library without that part has no switch)
  const works = u2().querySelector<HTMLButtonElement>('[data-od-id="u2-scope-works"]');
  if (works && !works.disabled) {
    await press(works);
    await settle(4);
  }
};
const dialogInput = (): Element | null => document.querySelector('#fd-title');
const dialogButton = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const workRows = (): string[] =>
  [...u2().querySelectorAll('[data-od-id^="work-"]:not([data-od-id="work-new"])')].map(
    (el) => el.textContent ?? '',
  );

describe('数据库 › 作品集: one work registry with the 写作台 / 作品集 / 角色库', () => {
  it('lists the works of the project (made anywhere) under 作品集, each with its entry count, and a + 新建作品 row', async () => {
    await rig.mount((fake) => {
      const work = fake.seedWork('雾港纪事');
      fake.seedWork('潮汐之下');
      fake.workEntries.push({
        id: 'we-0',
        projectId: 'p-1',
        workId: work.storyId,
        libraryKey: 'EXPRESSION',
        categoryPath: [],
        name: '克制的笑',
        description: null,
        fields: {},
        tags: [],
        createdAt: '',
        updatedAt: '',
      });
    });
    await openLibrary('expression');
    expect(u2().querySelector('[data-od-id="project-part-label"]')?.textContent).toBe('作品集');
    expect(workRows()).toEqual(['《雾港纪事》1', '《潮汐之下》0']);
    expect(u2().querySelector('[data-od-id="work-new"]')).not.toBeNull();
    // read from the shared registry (listWorks), nothing is kept per library
    expect(rig.fake.api.listWorks).toHaveBeenCalledWith({ projectId: 'p-1' });
  });

  it('a new work folder is the registry’s work: a new name creates it, the same name binds the existing one', async () => {
    await rig.mount((fake) => {
      fake.seedWork('雾港纪事');
    });
    await openLibrary('scene');
    await press(u2().querySelector('[data-od-id="work-new"]'));
    await typeInto(dialogInput(), '  潮汐之下 ');
    await dialogButton('新建 / 关联');
    await settle(8);
    expect(rig.fake.api.bindWorkFolder).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      title: '潮汐之下',
    });
    expect(rig.fake.works[1]).toMatchObject({ locked: false });
    expect(rig.fake.works.map((work) => work.title)).toEqual(['雾港纪事', '潮汐之下']);
    expect(document.body.textContent).toContain('已新建作品《潮汐之下》');
    // the page of the new work opens
    expect(u3().querySelector('[data-od-id="work-library-page"]')?.textContent).toContain(
      '《潮汐之下》',
    );
    // the same name (other spacing) binds the existing work: no duplicate
    await press(u2().querySelector('[data-od-id="work-new"]'));
    await typeInto(dialogInput(), '雾港纪事 ');
    await dialogButton('新建 / 关联');
    await settle(8);
    expect(rig.fake.works).toHaveLength(2);
    expect(document.body.textContent).toContain('已关联到已有作品《雾港纪事》');
    expect(u3().querySelector('[data-od-id="work-library-page"]')?.textContent).toContain(
      '《雾港纪事》',
    );
    expect(
      u2().querySelector('[data-od-id^="work-"][aria-selected="true"]')?.textContent,
    ).toContain('雾港纪事');
  });

  it('a category chosen for a new work creates it complete (角色库 collection + 作品集 work), like the other modules', async () => {
    await rig.mount(() => undefined);
    await openLibrary('costume');
    await press(u2().querySelector('[data-od-id="work-new"]'));
    await typeInto(dialogInput(), '长夜将明');
    await selectOption(document.querySelector('#fd-category'), 'MOVIE');
    await dialogButton('新建 / 关联');
    await settle(8);
    expect(rig.fake.api.bindWorkFolder).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      title: '长夜将明',
      category: 'MOVIE',
    });
    expect(rig.fake.works[0]).toMatchObject({ locked: true, inPortfolio: true });
    expect(document.body.textContent).toContain('作品集和角色库');
  });

  it('a work page is the standard 数据库 page: heading, search, 新增条目, cards; entries belong to that work only', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('雾港纪事').storyId;
      fake.seedWork('潮汐之下');
    });
    await openLibrary('expression');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    expect(u3().querySelector('h1')?.textContent).toBe('《雾港纪事》');
    expect(u3().querySelector('[data-od-id="work-entry-empty"]')?.textContent).toContain(
      '还没有自己的条目',
    );
    expect(u3().querySelector('[data-od-id="work-entry-query"]')).not.toBeNull();
    // 新增条目
    await press(u3().querySelector('[data-od-id="work-entry-add"]'));
    await typeInto(document.querySelector('#fd-name'), '克制的笑');
    await dialogButton('添加');
    await settle(8);
    expect(rig.fake.api.createWorkEntry).toHaveBeenCalledWith({
      projectId: 'p-1',
      workId: work,
      libraryKey: 'EXPRESSION',
      entry: { name: '克制的笑', categoryPath: [] },
    });
    // the entry page (edit, autosave) and back to the page of the work
    expect(u3().querySelector('[data-od-id="work-entry-editor"]')?.textContent).toContain(
      '克制的笑',
    );
    await typeInto(u3().querySelector('#we-facsComposition'), 'AU6 + AU12');
    await new Promise((resolve) => setTimeout(resolve, 900));
    await settle(8);
    expect(rig.fake.api.updateWorkEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        entry: expect.objectContaining({
          name: '克制的笑',
          fields: { facsComposition: 'AU6 + AU12' },
        }),
      }),
    );
    await press(byText(u3(), '.crumbs button', '《雾港纪事》'));
    await settle(8);
    expect(u3().querySelector('.ref-card-btn')?.textContent).toContain('克制的笑');
    expect(u2().querySelector(`[data-od-id="work-${work}"] .sub`)?.textContent).toBe('1');
    // the other work has none of it
    const other = rig.fake.works[1]?.storyId ?? '';
    await press(u2().querySelector(`[data-od-id="work-${other}"]`));
    await settle(6);
    expect(u3().querySelector('.ref-card-btn')).toBeNull();
  });

  it('场景库: the work’s 3D 作品地图 is a card beside its scene entries', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('雾港纪事').storyId;
    });
    await openLibrary('scene');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    expect(u3().querySelector('[data-od-id="work-map-card"]')?.textContent).toContain(
      '作品地图 · 3D 空间',
    );
  });

  it('对话库 and 俗语库 have no 作品集 part', async () => {
    await rig.mount(() => undefined);
    await openLibrary('dialogue');
    expect(u2().querySelector('[data-od-id="project-part-label"]')).toBeNull();
    await press(u2().querySelector('.u2-back'));
    await settle(4);
    await openLibrary('idiom');
    expect(u2().querySelector('[data-od-id="work-new"]')).toBeNull();
  });

  it('without an open project there is nothing to create works in', async () => {
    await rig.mount(() => undefined, { noProject: true });
    await openLibrary('costume');
    expect(u2().querySelector('[data-od-id="work-new"]')).toBeNull();
    // the 作品集 side of the scope switch is there, but cannot be opened without a project
    const works = u2().querySelector<HTMLButtonElement>('[data-od-id="u2-scope-works"]');
    expect(works?.disabled).toBe(true);
    expect(works?.title).toContain('打开项目后才有作品集');
  });

  it('a read-only project cannot add works or entries', async () => {
    let work = '';
    await rig.mount(
      (fake) => {
        work = fake.seedWork('雾港纪事').storyId;
      },
      { readOnly: true },
    );
    await openLibrary('prop');
    expect(u2().querySelector<HTMLButtonElement>('[data-od-id="work-new"]')?.disabled).toBe(true);
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="work-entry-add"]')?.disabled).toBe(
      true,
    );
  });

  it('right-click 删除作品… → the dialog lists what goes → confirming deletes for real, refreshes the list and leaves the open work', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('雾港纪事').storyId;
      fake.seedWork('潮汐之下');
      fake.workEntries.push({
        id: 'we-0',
        projectId: 'p-1',
        workId: work,
        libraryKey: 'EXPRESSION',
        categoryPath: [],
        name: '克制的笑',
        description: null,
        fields: {},
        tags: [],
        createdAt: '',
        updatedAt: '',
      });
    });
    await openLibrary('expression');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    expect(u3().querySelector('[data-od-id="work-library-page"]')).not.toBeNull();
    await act(async () => {
      u2()
        .querySelector(`[data-od-id="work-${work}"]`)
        ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    expect([...document.querySelectorAll('.menu button')].map((el) => el.textContent)).toEqual([
      '打开',
      '重命名',
      '删除作品…',
    ]);
    await press(byText(document, '.menu button', '删除作品…'));
    await settle(6);
    expect(document.querySelector('.dialog')?.textContent).toContain('确认删除作品「雾港纪事」？');
    expect(
      document.querySelector('[data-od-id="delete-work-library-entries"]')?.textContent,
    ).toContain('1 个条目');
    // nothing is deleted by opening the dialog (or by cancelling it)
    expect(rig.fake.api.deleteWork).not.toHaveBeenCalled();
    await dialogButton('确认删除');
    await settle(10);
    expect(rig.fake.api.deleteWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: work,
      acknowledgeImpact: true,
    });
    // the dialog is closed, the registry is read again, the work and its entries are gone
    expect(document.querySelector('.dialog')).toBeNull();
    expect(rig.fake.works.map((item) => item.title)).toEqual(['潮汐之下']);
    expect(rig.fake.workEntries).toEqual([]);
    expect(document.body.textContent).toContain('已删除作品「雾港纪事」');
    // the open page was the deleted work's: back to the library's own view (the 数据库 scope)
    expect(u3().querySelector('[data-od-id="work-library-page"]')).toBeNull();
    expect(u3().querySelector('h1')?.textContent).toBe('表情库');
    await press(u2().querySelector('[data-od-id="u2-scope-works"]'));
    expect(workRows()).toEqual(['《潮汐之下》0']);
  });

  it('a work deleted elsewhere (another module) is no longer selected here', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('雾港纪事').storyId;
    });
    await openLibrary('prop');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    rig.fake.works.length = 0;
    const { emitStructureChanged } = await import('../shell/structure-events');
    await act(async () => {
      emitStructureChanged({ projectId: 'p-1', scope: 'work', source: 'writing' });
    });
    await settle(8);
    expect(u3().querySelector('[data-od-id="work-library-page"]')).toBeNull();
    expect(workRows()).toEqual([]);
  });

  it('promotes a generic WorkEntry (PROP) and a multi-beat ACTION WorkEntry into the Global Library with dedup tracking', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('炎龙传说').storyId;
      fake.seedCategory('PROP', '召唤器道具');
      fake.workEntries.push(
        {
          id: 'we-prop-1',
          projectId: 'p-1',
          workId: work,
          libraryKey: 'PROP',
          categoryPath: ['变身器'],
          name: '炎龙召唤器',
          description: '火晶石驱动的腕带式召唤器',
          fields: {
            usageNotes: '旋转晶石后发出红光',
            promptDescription: 'red metallic wrist morpher with glowing fire crystal',
          },
          tags: ['召唤器'],
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'we-act-1',
          projectId: 'p-1',
          workId: work,
          libraryKey: 'ACTION',
          categoryPath: ['招牌序列'],
          name: '炎龙铠甲变身',
          description: '亮器合体流程',
          fields: {
            triggers: '变身, 召唤铠甲',
            promptDescription: '抬手激活召唤器，赤红烈焰环绕全身合体为铠甲战士',
            beatsJson: JSON.stringify([
              { id: 'b1', title: '亮召唤器', durationHint: '1.5秒', action: '举手旋转火晶石' },
              { id: 'b2', title: '烈焰合体', durationHint: '2秒', action: '火焰包裹全身成型' },
            ]),
          },
          tags: ['变身'],
          createdAt: '',
          updatedAt: '',
        },
      );
    });

    // 1. Promote PROP -> creates Global LibraryCatalog entry & saves syncedGlobalEntryId
    await openLibrary('prop');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    await press(byText(u3(), '.ref-card-btn', '炎龙召唤器'));
    await settle(6);
    expect(u3().querySelector('[data-od-id="work-entry-promote"]')).not.toBeNull();
    await press(u3().querySelector('[data-od-id="work-entry-promote"]'));
    await settle(6);
    await dialogButton('存入通用总库');
    await settle(8);
    expect(rig.fake.api.createLibraryEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        libraryKey: 'PROP',
        name: '炎龙召唤器',
        fields: {
          usageNotes: '旋转晶石后发出红光',
          promptDescription: 'red metallic wrist morpher with glowing fire crystal',
        },
      }),
    );
    expect(u3().querySelector('[data-od-id="work-entry-global-link"]')).not.toBeNull();

    // 2. Promote ACTION with beats -> creates DatabaseEntry + Action(SEQUENCE) + ActionSequence + Phases
    await press(u2().querySelector('.u2-back'));
    await settle(4);
    await openLibrary('action');
    await press(u2().querySelector(`[data-od-id="work-${work}"]`));
    await settle(6);
    await press(byText(u3(), '.ref-card-btn', '炎龙铠甲变身'));
    await settle(6);
    await press(u3().querySelector('[data-od-id="work-entry-promote"]'));
    await settle(6);
    await dialogButton('存入通用总库');
    await settle(8);
    expect(rig.fake.api.createDbEntry).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'ACTION', name: '炎龙铠甲变身' }),
    );
    expect(rig.fake.api.createAction).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '炎龙铠甲变身',
        mode: 'SEQUENCE',
        promptDescription: '抬手激活召唤器，赤红烈焰环绕全身合体为铠甲战士',
      }),
    );
    expect(rig.fake.api.createActionSequence).toHaveBeenCalled();
    expect(rig.fake.api.createActionPhase).toHaveBeenCalledTimes(2);
  });

  it('renders dedicated image slots and Codex generation buttons on SCENE and PROP cards and editor', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('雾港纪事').storyId;
      fake.workEntries.push(
        {
          id: 'we-scene-harbor',
          projectId: 'p-1',
          workId: work,
          libraryKey: 'SCENE',
          categoryPath: [],
          name: '雨夜旧码头',
          description: '木质栈道与迷雾灯塔',
          fields: { lightingNote: '冷青夜雨霓虹反光' },
          tags: [],
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'we-prop-watch',
          projectId: 'p-1',
          workId: work,
          libraryKey: 'PROP',
          categoryPath: [],
          name: '银色怀表',
          description: '表盖刻有家徽',
          fields: {},
          tags: [],
          createdAt: '',
          updatedAt: '',
        },
      );
    });

    const dispatched: { projectId: string; text: string; provider?: string }[] = [];
    const onCompose = (event: Event): void => {
      dispatched.push((event as CustomEvent<{ projectId: string; text: string; provider?: string }>).detail);
    };
    window.addEventListener('hairuibo:assistant:compose', onCompose);
    try {
      await openLibrary('prop');
      await press(u2().querySelector(`[data-od-id="work-${work}"]`));
      await settle(6);

      expect(u3().querySelector('[data-od-id="work-entry-upload-we-prop-watch"]')).not.toBeNull();
      const codexCardBtn = u3().querySelector('[data-od-id="work-entry-codex-we-prop-watch"]');
      expect(codexCardBtn).not.toBeNull();
      await press(codexCardBtn);
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0]).toMatchObject({
        projectId: 'p-1',
        provider: 'codex',
      });
      expect(dispatched[0]!.text).toContain('workEntryId=we-prop-watch');
      expect(dispatched[0]!.text).toContain('银色怀表');

      // Entering the detail editor shows the 参考图片 section and Codex button
      await press(u3().querySelector('[data-od-id="work-entry-we-prop-watch"]'));
      await settle(6);
      expect(u3().querySelector('[data-od-id="work-entry-media-section"]')).not.toBeNull();
      const editorCodexBtn = u3().querySelector('[data-od-id="work-entry-codex-gen"]');
      expect(editorCodexBtn).not.toBeNull();
      await press(editorCodexBtn);
      expect(dispatched).toHaveLength(2);
      expect(dispatched[1]!.text).toContain('save_generated_image');

      // Return to library root and verify SCENE cards also render visual media slots
      await press(u2().querySelector('.u2-back'));
      await settle(4);
      await openLibrary('scene');
      await press(u2().querySelector(`[data-od-id="work-${work}"]`));
      await settle(6);
      expect(u3().querySelector('[data-od-id="work-entry-codex-we-scene-harbor"]')).not.toBeNull();
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', onCompose);
    }
  });

  it('shows distinguishable multi-state cards, opens the image preview lightbox, and persists edited stage/scenes/note', async () => {
    let work = '';
    await rig.mount((fake) => {
      work = fake.seedWork('栖霞里往事').storyId;
      fake.workEntries.push({
        id: 'we-alley',
        projectId: 'p-1',
        workId: work,
        libraryKey: 'SCENE',
        categoryPath: ['外景'],
        name: '栖霞里老街与19号院黑木大门',
        description: '江南青石板老街与19号院黑木大门',
        fields: {},
        tags: [],
        createdAt: '',
        updatedAt: '',
      });
    });

    interface MockRef {
      referenceId: string;
      assetId: string;
      domainType: string;
      targetType: string;
      targetId: string;
      role: string;
      context?: string | null;
    }
    const refs: MockRef[] = [
      {
        referenceId: 'ref-cover',
        assetId: 'asset-cover',
        domainType: 'DATABASE',
        targetType: 'WORK_ENTRY',
        targetId: 'we-alley',
        role: 'COVER',
        context: JSON.stringify({
          stage: '日常日景',
          scenes: [3],
          note: '平时青苔石阶',
        }),
      },
      {
        referenceId: 'ref-ny',
        assetId: 'asset-ny',
        domainType: 'DATABASE',
        targetType: 'WORK_ENTRY',
        targetId: 'we-alley',
        role: 'REFERENCE',
        context: JSON.stringify({
          stage: '除夕夜·红灯笼',
          scenes: [21, 22],
          note: '门挂双排红灯笼',
        }),
      },
    ];
    const assetStore: Record<
      string,
      {
        assetId: string;
        projectId: string;
        name: string;
        description: string | null;
        mimeType: string;
        lifecycleState: 'ACTIVE';
        deletedAt: null;
        type: 'IMAGE';
        currentVersionId: string;
      }
    > = {
      'asset-cover': {
        assetId: 'asset-cover',
        projectId: 'p-1',
        name: '黑木大门日景.png',
        description: '平时青苔石阶',
        mimeType: 'image/png',
        lifecycleState: 'ACTIVE',
        deletedAt: null,
        type: 'IMAGE',
        currentVersionId: 'ver-cover',
      },
      'asset-ny': {
        assetId: 'asset-ny',
        projectId: 'p-1',
        name: '黑木大门除夕夜.png',
        description: '门挂双排红灯笼',
        mimeType: 'image/png',
        lifecycleState: 'ACTIVE',
        deletedAt: null,
        type: 'IMAGE',
        currentVersionId: 'ver-ny',
      },
    };

    const listAssetReferences = vi.fn(
      async (req: { projectId: string; targetType: string; targetId: string }) => ({
        references: refs.filter(
          (r) => r.targetType === req.targetType && r.targetId === req.targetId,
        ),
        total: refs.length,
      }),
    );
    const getAsset = vi.fn(async (req: { projectId: string; assetId: string }) => {
      return assetStore[req.assetId]!;
    });
    const detachAssetReference = vi.fn(async (req: { projectId: string; referenceId: string }) => {
      const idx = refs.findIndex((r) => r.referenceId === req.referenceId);
      if (idx >= 0) refs.splice(idx, 1);
      return { referenceId: req.referenceId, detached: true };
    });
    const attachAssetReference = vi.fn(
      async (req: {
        projectId: string;
        assetId: string;
        domainType: string;
        targetType: string;
        targetId: string;
        role: string;
        context?: Record<string, unknown>;
      }) => {
        const referenceId = `ref-new-${refs.length + 1}`;
        refs.push({
          referenceId,
          assetId: req.assetId,
          domainType: req.domainType,
          targetType: req.targetType,
          targetId: req.targetId,
          role: req.role,
          context: req.context ? JSON.stringify(req.context) : null,
        });
        return {
          referenceId,
          assetId: req.assetId,
          targetType: req.targetType,
          targetId: req.targetId,
          role: req.role,
        };
      },
    );
    const updateAsset = vi.fn(
      async (req: { projectId: string; assetId: string; description?: string }) => {
        const asset = assetStore[req.assetId];
        if (asset && req.description !== undefined) {
          asset.description = req.description;
        }
        return asset;
      },
    );
    const readAssetVersionBytes = vi.fn(async () => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
    }));

    Object.assign(window.hairuiboAPI, {
      listAssetReferences,
      getAsset,
      detachAssetReference,
      attachAssetReference,
      updateAsset,
      readAssetVersionBytes,
    });

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-work-entry-img');
    URL.revokeObjectURL = vi.fn();

    try {
      await openLibrary('scene');
      await press(u2().querySelector(`[data-od-id="work-${work}"]`));
      await settle(8);

      const gridCardText =
        u3().querySelector('[data-od-id="work-entry-we-alley"]')?.textContent ?? '';
      expect(gridCardText).toContain('2 个状态');
      expect(gridCardText).toContain('日常日景');
      expect(gridCardText).toContain('除夕夜·红灯笼');

      await press(u3().querySelector('[data-od-id="work-entry-we-alley"]'));
      await settle(8);

      const mediaSection = u3().querySelector('[data-od-id="work-entry-media-section"]');
      expect(mediaSection).not.toBeNull();
      const mediaText = mediaSection?.textContent ?? '';
      expect(mediaText).toContain('日常日景');
      expect(mediaText).toContain('第 3 场');
      expect(mediaText).toContain('除夕夜·红灯笼');
      expect(mediaText).toContain('第 21、22 场');

      await press(u3().querySelector('[data-od-id="work-entry-img-preview-asset-ny"]'));
      await settle(6);

      const dialog = document.querySelector('[data-od-id="work-entry-image-preview"]');
      expect(dialog).not.toBeNull();

      await typeInto(dialog?.querySelector('#wl-state-stage'), '除夕夜·大红灯笼壁画');
      await typeInto(dialog?.querySelector('#wl-state-scenes'), '21, 22, 23');
      await typeInto(dialog?.querySelector('#wl-state-note'), '除夕夜双排红灯笼微雪');
      await press(dialog?.querySelector('[data-od-id="wl-state-save"]'));
      await settle(8);

      expect(detachAssetReference).toHaveBeenCalledWith({
        projectId: 'p-1',
        referenceId: 'ref-ny',
      });
      expect(attachAssetReference).toHaveBeenCalledWith({
        projectId: 'p-1',
        assetId: 'asset-ny',
        domainType: 'DATABASE',
        targetType: 'WORK_ENTRY',
        targetId: 'we-alley',
        role: 'REFERENCE',
        context: {
          stage: '除夕夜·大红灯笼壁画',
          scenes: [21, 22, 23],
          note: '除夕夜双排红灯笼微雪',
        },
      });
      expect(updateAsset).toHaveBeenCalledWith({
        projectId: 'p-1',
        assetId: 'asset-ny',
        description: '除夕夜双排红灯笼微雪',
      });
    } finally {
      await rig.unmount();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });
});
