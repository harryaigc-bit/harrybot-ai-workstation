/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { setupDatabase } from '../testing/database-harness';

const rig = setupDatabase();
const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const dialog = (): Element | null => document.querySelector('[data-od-id="reference-entry"]');
const cardNames = (): string[] =>
  [...u3().querySelectorAll('.dcards > .dcard h3')].map((el) => el.textContent ?? '');
const rowNames = (): string[] =>
  [...u2().querySelectorAll('.u2-scroll > .nav-row .grow')].map((el) => el.textContent ?? '');
/** The category rows of the one tree in the left column (first row = the open category itself). */
const treeRows = (): string[] =>
  [...u2().querySelectorAll('[data-od-id^="reftree-"] .grow')].map((el) => el.textContent ?? '');
const titles = (): string[] =>
  [...u3().querySelectorAll('.ref-grid .ref-card-btn')].map(
    (el) => el.querySelector('.t')?.textContent ?? '',
  );
async function openCategory(name: string): Promise<void> {
  await press(u2().querySelector(`[data-od-id="reftree-${name}"]`));
  await settle(8);
}

/** Opens a library of the 数据库 module from its U2 row (it opens straight on its content). */
async function openLibrary(key: string): Promise<void> {
  await press(u2().querySelector(`[data-od-id="lib-${key.toLowerCase()}"]`));
  await settle(4);
  await settle(8);
}
const TEN = [
  '动作库',
  '表情库',
  '场景库',
  '镜头库',
  '光影库',
  '服装库',
  '道具库',
  '声音库',
  '俗语库',
  '对话库',
];

describe('资料库 — the delivered package is missing', () => {
  it('downloads the available data package and opens it without restarting', async () => {
    await rig.mount(() => undefined, { reference: 'missing' });
    await press(u3().querySelector('[data-od-id="reference-download"]'));
    await settle(8);
    expect(rig.reference.calls.DOWNLOAD).toHaveBeenCalledWith({});
    expect(u3().querySelector('[data-od-id="reference-bar-status"]')?.textContent).toContain(
      '资料库 v9.0.0',
    );
    expect(u3().querySelector('[data-od-id="reference-download"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="reference-search"]')).not.toBeNull();
  });

  it('shows one compact line (not a second set of libraries) with the way to choose the directory', async () => {
    await rig.mount(() => undefined, { reference: 'missing' });
    const bar = u3().querySelector('[data-od-id="reference-bar"]');
    expect(bar?.textContent).toContain('还没有资料库数据包');
    expect(bar?.textContent).toContain('选择资料库目录');
    // the ten libraries, and nothing else
    expect(cardNames()).toHaveLength(10);
    expect(rowNames()).toHaveLength(10);
    expect(u3().querySelector('[data-od-id="libcard-face"]')).toBeNull();
    // the settings dialog says where it looks
    await press(u3().querySelector('[data-od-id="reference-settings"]'));
    expect(document.querySelector('[data-od-id="reference-status"]')?.textContent).toContain(
      'D:/db/v1.9',
    );
  });

  it('choosing a directory makes the content appear in the same ten libraries (no restart)', async () => {
    await rig.mount(() => undefined, { reference: 'missing' });
    await press(u3().querySelector('[data-od-id="reference-settings"]'));
    await press(document.querySelector('[data-od-id="reference-choose"]'));
    await settle(8);
    expect(rig.reference.calls.CHOOSE_DIRECTORY).toHaveBeenCalledTimes(1);
    await press(byText(document, '.dialog .foot button', '关闭'));
    await settle(4);
    expect(u3().querySelector('[data-od-id="reference-bar-status"]')?.textContent).toContain(
      '资料库 v1.9',
    );
    expect(cardNames()).toEqual(TEN);
    expect(rowNames()).toEqual(TEN);
  });
});

describe('资料库 — home', () => {
  it('has exactly the ten libraries, counted with the package’s entries (人物脸参考 is part of 服装库)', async () => {
    await rig.mount(
      (fake) => {
        fake.seedEntry('COSTUME', '我的风衣', { fields: { promptDescription: '深灰风衣' } });
      },
      { reference: 'ready' },
    );
    expect(cardNames()).toEqual(TEN);
    expect(rowNames()).toEqual(TEN);
    // 服装库: 1 of the user's own + 2 costumes + 3 face references of the package
    const costume = [...u3().querySelectorAll('.dcards > .dcard')].find((el) =>
      el.textContent?.includes('服装库'),
    );
    expect(costume?.textContent).toContain('6 项');
    expect(u3().querySelector('[data-od-id="libcard-face"]')).toBeNull();
    expect(u2().querySelector('[data-od-id="lib-face"]')).toBeNull();
    // no second portal with its own library cards
    expect(u3().querySelectorAll('.ref-card')).toHaveLength(0);
    expect(u3().querySelector('[data-od-id="reference-home"]')).toBeNull();
  });

  it('the status is one line with its settings; 校验数据包 reports the read-only verification', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    expect(u3().querySelector('[data-od-id="reference-bar-status"]')?.textContent).toBe(
      '资料库 v1.9 · 共 5,306 条',
    );
    await press(u3().querySelector('[data-od-id="reference-settings"]'));
    await press(document.querySelector('[data-od-id="reference-verify"]'));
    await settle(6);
    expect(document.querySelector('[data-od-id="reference-verification"]')?.textContent).toBe(
      '校验通过',
    );
  });

  it('checks for a newer library and switches to it from the same button', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await press(u3().querySelector('[data-od-id="reference-settings"]'));
    const update = () => document.querySelector('[data-od-id="reference-update"]');
    expect(update()?.textContent).toContain('检查更新');
    await press(update());
    await settle(6);
    expect(update()?.textContent).toContain('立即更新');
    await press(update());
    await settle(6);
    expect(rig.reference.calls.DOWNLOAD).toHaveBeenCalledWith({ version: '9.0.0' });
    expect(document.querySelector('[data-od-id="reference-update-status"]')?.textContent).toBe(
      '资料库已更新',
    );
  });

  it('cross-library search: 3+ characters through full-text, results open the entry', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await typeInto(u3().querySelector('[data-od-id="reference-search"]'), '纯脸 · 短发');
    await press(u3().querySelector('.ref-search button[type="submit"]'));
    await settle(6);
    expect(rig.reference.calls.SEARCH).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: '纯脸 · 短发' }),
    );
    const results = u3().querySelector('[data-od-id="reference-search-results"]');
    expect(results?.textContent).toContain('共 1 条');
    await press(results?.querySelector('.ref-card-btn') ?? null);
    await settle(6);
    expect(dialog()?.textContent).toContain('纯脸 · 短发');
  });
});

describe('资料库 — inside the libraries: one category tree, one list', () => {
  it('opening 动作库 shows the package’s entries at once (全部), marked 内置, with the categories as one tree', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('action');
    expect(
      [...u3().querySelectorAll('[data-od-id="reference-pills"] .chip')].map(
        (el) => el.textContent,
      ),
    ).toEqual(['全部', '内置资料库', '我的自建']);
    expect(
      u3().querySelector('[data-od-id="reference-pill-all"]')?.getAttribute('aria-selected'),
    ).toBe('true');
    const cards = [...u3().querySelectorAll('.ref-grid .ref-card-btn')];
    expect(cards.map((el) => el.querySelector('.t')?.textContent)).toEqual(['咏春拳', '喝水']);
    expect(cards.every((el) => el.getAttribute('data-source') === 'builtin')).toBe(true);
    expect(cards[0]?.textContent).toContain('内置');
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ library: 'ACTION', source: 'all' }),
    );
    expect(u2().querySelector('[data-od-id="reference-u2-label"]')?.textContent).toBe('分类');
    expect(treeRows()).toEqual(['全部', '中华武术', '日常动作']);
    expect(
      [...u2().querySelectorAll('[data-od-id^="reftree-"] .sub')].map((el) => el.textContent),
    ).toEqual(['2', '1', '1']);
    // the old per-table views are gone
    expect(u2().querySelector('[data-od-id^="refview-row-"]')).toBeNull();
  });

  it('a category opens in place: the list follows, its sub-categories unfold under it, the column never changes', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('action');
    await openCategory('中华武术');
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ library: 'ACTION', category: ['中华武术'] }),
    );
    expect(titles()).toEqual(['咏春拳']);
    // the top level stays, the sub-category is unfolded right under its parent
    expect(treeRows()).toEqual(['全部', '中华武术', '咏春', '日常动作']);
    expect(u2().querySelector('.u2-back')).toBeNull();
    expect(u2().querySelector('[data-od-id="u2-lib-switcher"]')?.textContent).toContain('动作库');
    expect(u3().querySelector('[data-od-id="breadcrumb"]')?.textContent).toContain('中华武术');
    // the quick sub-category row of the page: the category itself and its sub-categories
    const pills = (): string[] =>
      [...u3().querySelectorAll('[data-od-id="reference-subpills"] .chip')].map(
        (el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      );
    expect(pills()).toEqual(['全部 · 中华武术 1', '咏春 1']);
    await press(u3().querySelector('[data-od-id="refpill-咏春"]'));
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: ['中华武术', '咏春'] }),
    );
    // the tree follows the pill; a last-level category shows its siblings in the row
    expect(u2().querySelector('[data-od-id="reftree-咏春"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(pills()).toEqual(['全部 · 中华武术 1', '咏春 1']);
    // another category in the same click: nothing is replaced, nothing to go back from
    await openCategory('日常动作');
    expect(treeRows()).toEqual(['全部', '中华武术', '咏春', '日常动作']);
    expect(titles()).toEqual(['喝水']);
    // the whole library again from the breadcrumb and from 全部
    await press(u2().querySelector('[data-od-id="reftree-all"]'));
    await settle(8);
    expect(titles()).toEqual(['咏春拳', '喝水']);
  });

  it('several parents stay unfolded; a click on the open parent (or its chevron) folds it without changing the list', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    await openCategory('造型库');
    await openCategory('服装');
    expect(treeRows()).toEqual([
      '全部',
      '造型库',
      '纯脸参考',
      '整体造型',
      '服装',
      '中国传统',
      '西方正装礼服',
    ]);
    // the chevron folds 造型库 only (服装 stays the open category)
    await press(u2().querySelector('[data-od-id="reftree-造型库"] .tree-chev'));
    expect(treeRows()).toEqual(['全部', '造型库', '服装', '中国传统', '西方正装礼服']);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: ['服装'] }),
    );
    // a second click on the open category folds it too, and the list stays
    await openCategory('服装');
    expect(treeRows()).toEqual(['全部', '造型库', '服装']);
    expect(titles()).toEqual(['旗袍', '西装']);
  });

  it('cards of entries without a picture are typography cards: no picture box, no placeholder', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('sound');
    expect(titles()).toEqual(['雨声']);
    expect(u3().querySelector('.ref-grid .ref-pic')).toBeNull();
    expect(u3().querySelector('.ref-grid img')).toBeNull();
  });

  it('对话库 opens straight on its entries with the category tree: no project-facts row, no landing card', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('dialogue');
    expect(u2().querySelector('[data-od-id="group-project"]')).toBeNull();
    expect(u2().querySelector('[data-od-id="project-part-label"]')).toBeNull();
    expect(u3().querySelector('.dcard')).toBeNull();
    expect(u3().querySelector('[data-od-id="reference-pills"]')).not.toBeNull();
    expect(u3().textContent).not.toContain('项目事实');
  });

  it('表情库: the units are not in the tree (2D 资料 shows them); 静态表情 / 动态表情 and a peer 作品集 part', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('expression');
    // the 数据库 scope has two sections: FACS 系统, 通用表情分类 (no legacy 表情合集); 作品集 is the other scope
    expect([...u2().querySelectorAll('.u2-label')].map((el) => el.textContent)).toEqual([
      'FACS 系统',
      '通用表情分类',
    ]);
    expect(u2().textContent).not.toContain('合集');
    expect(u2().querySelector('[data-od-id^="expr-collection"]')).toBeNull();
    expect(treeRows()).toEqual(['全部', '动态表情', '静态表情']);
    expect(u2().querySelector('[data-od-id="reftree-all"] .sub')?.textContent).toBe('2');
    expect(u2().querySelector('[data-od-id="facs-2d"] .sub')?.textContent).toBe('1');
    // the tree is still there, and a click on it comes back to the general categories
    await openCategory('静态表情');
    expect(titles()).toEqual(['1 · 中性静息']);
    // 作品集 is a scope of its own: the project's works are its rows (the shared work registry); with none yet, + 新建作品
    await press(u2().querySelector('[data-od-id="u2-scope-works"]'));
    expect(u2().querySelector('[data-od-id="project-part-label"]')?.textContent).toBe('作品集');
    expect(u2().querySelector('[data-od-id="work-new"]')).not.toBeNull();
    expect(u2().querySelector('[data-od-id="reftree-all"]')).toBeNull();
  });

  it('the user’s own entries and the package’s are one list; the pills split it; built-in entries are read-only', async () => {
    let mineId = '';
    await rig.mount(
      (fake) => {
        mineId = fake.seedEntry('COSTUME', '我的风衣', {
          fields: { promptDescription: '深灰风衣' },
        }).id;
      },
      { reference: 'ready' },
    );
    rig.reference.setLocal('COSTUME', [{ id: mineId, name: '我的风衣' }]);
    await openLibrary('costume');
    // 全部: the user's own first, then the package's — nothing hidden behind a second portal
    expect(titles()[0]).toBe('我的风衣');
    expect(titles()).toHaveLength(6);
    expect(u3().querySelector('[data-source="local"]')?.textContent).toContain('我的自建');
    // 内置资料库: the package only
    await press(u3().querySelector('[data-od-id="reference-pill-builtin"]'));
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'builtin' }),
    );
    expect(titles()).toHaveLength(5);
    expect(titles()).not.toContain('我的风衣');
    // 我的自建: the same list and the same tree, only the user's entries
    await press(u3().querySelector('[data-od-id="reference-pill-local"]'));
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'local' }),
    );
    expect(titles()).toEqual(['我的风衣']);
    expect(treeRows()[0]).toBe('全部');
    // back to 全部; a built-in entry opens read-only in its dialog (costume: three labelled pictures), a local one in the entry page
    await press(u3().querySelector('[data-od-id="reference-pill-all"]'));
    await settle(8);
    await press(u3().querySelector('[data-od-id="ref-entry-costumes-1"]'));
    await settle(6);
    expect(
      [...(dialog()?.querySelectorAll('.ref-slot') ?? [])].map((el) =>
        el.getAttribute('data-slot'),
      ),
    ).toEqual(['穿着图', '平面线稿', '平面参考图']);
    expect(dialog()?.querySelectorAll('.ref-slot img')).toHaveLength(3);
    expect(dialog()?.querySelector('.ref-field dd.long')?.textContent).toBe('第一行\n第二行');
    expect(
      dialog()?.querySelector('[data-act="delete"], [data-act="edit"], textarea, input'),
    ).toBeNull();
    await press(byText(dialog() ?? document, 'button', '关闭'));
    await press(u3().querySelector('[data-source="local"]'));
    await settle(8);
    expect(u3().querySelector('[data-od-id="library-entry"]')?.textContent).toContain('我的风衣');
  });

  it('a category with no entries of your own says so in words, not with a blank page', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    await openCategory('服装');
    await press(u3().querySelector('[data-od-id="reference-pill-local"]'));
    await settle(8);
    expect(u3().querySelector('[data-od-id="reference-empty"]')?.textContent).toContain(
      '还没有你自建的条目',
    );
    expect(u3().querySelector('[data-od-id="reference-grid"]')).toBeNull();
  });

  it('the pill and the category belong to the library: another library starts at 全部 again', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('action');
    await openCategory('中华武术');
    await press(u3().querySelector('[data-od-id="reference-pill-local"]'));
    await settle(8);
    await press(u2().querySelector('[data-od-id="u2-lib-switcher"]'));
    await settle(2);
    await press(u2().querySelector('[data-od-id="u2-lib-opt-sound"]'));
    await settle(8);
    expect(
      u3().querySelector('[data-od-id="reference-pill-all"]')?.getAttribute('aria-selected'),
    ).toBe('true');
    expect(treeRows()[0]).toBe('全部');
    expect(titles()).toEqual(['雨声']);
  });

  it('without the package a library is exactly what it was (no pills, its own directory)', async () => {
    await rig.mount(
      (fake) => {
        fake.seedEntry('COSTUME', '我的风衣', { fields: { promptDescription: '深灰风衣' } });
      },
      { reference: 'missing' },
    );
    await openLibrary('costume');
    expect(u3().querySelector('[data-od-id="reference-pills"]')).toBeNull();
    expect(u3().querySelector('.dcards')?.textContent).toContain('我的风衣');
  });

  it('服装库 → 造型库: 人物脸参考 sits inside the costume library as 纯脸参考 / 整体造型 with thumbnails and filters', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    expect(treeRows()).toEqual(['全部', '造型库', '服装']);
    await openCategory('造型库');
    expect(treeRows()).toEqual(['全部', '造型库', '纯脸参考', '整体造型', '服装']);
    expect(u3().querySelector('[data-od-id="breadcrumb"]')?.textContent).toContain('造型库');
    // the pictures: thumbnails (lazy); a missing one leaves no box
    const images = [...u3().querySelectorAll<HTMLImageElement>('.ref-grid img')];
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'hairuibo-reflib://library/images/thumbs/face_refs/f1.webp',
      'hairuibo-reflib://library/images/thumbs/face_refs/s1.webp',
    ]);
    expect(images.every((img) => img.getAttribute('loading') === 'lazy')).toBe(true);
    const cards = [...u3().querySelectorAll('.ref-grid .ref-card-btn')];
    expect(cards).toHaveLength(3);
    expect(cards[2]?.querySelector('img')).toBeNull();
    // no picture: no box at all (no grey placeholder)
    expect(cards[2]?.querySelector('.ref-pic')).toBeNull();
    // the same pills as every other library
    expect(u3().querySelector('[data-od-id="reference-pills"]')).not.toBeNull();
    expect(
      [...u3().querySelectorAll('[data-od-id^="reference-filter-"]')].map((el) =>
        el.getAttribute('aria-label'),
      ),
    ).toEqual(['类别', '发型', '造型风格']);
    await selectOption(u3().querySelector('[data-od-id="reference-filter-section_zh"]'), 'v:造型');
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({
        library: 'COSTUME',
        category: ['造型库'],
        table: 'face_references',
        filters: [{ column: 'section_zh', values: ['造型'] }],
      }),
    );
    expect(titles()).toEqual(['造型 · 长发']);
    await selectOption(u3().querySelector('[data-od-id="reference-filter-section_zh"]'), '');
    await selectOption(u3().querySelector('[data-od-id="reference-filter-style_zh"]'), '__none__');
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ filters: [{ column: 'style_zh', values: [null] }] }),
    );
    // the sub-categories narrow the list
    await press(u3().querySelector('[data-od-id="reference-clear"]'));
    await openCategory('纯脸参考');
    expect(titles()).toEqual(['纯脸 · 短发', '纯脸 · 中长发']);
    expect(u3().querySelector('[data-od-id="breadcrumb"]')?.textContent).toContain('纯脸参考');
  });

  it('opens a face reference in a dialog: the full image, the licence, and the do-not-redistribute notice', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    await openCategory('造型库');
    await press(u3().querySelector('[data-od-id="ref-entry-face_references-1"]'));
    await settle(6);
    const images = [...(dialog()?.querySelectorAll<HTMLImageElement>('.ref-slots img') ?? [])];
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'hairuibo-reflib://library/images/face_refs/f1.png',
    ]);
    const small = dialog()?.querySelector('[data-od-id="reference-provenance"]');
    expect(small?.textContent).toContain('授权：CC0');
    expect(small?.textContent).toContain('出处：站方');
    expect(dialog()?.querySelector('[data-od-id="reference-restricted"]')?.textContent).toContain(
      '不得带出',
    );
    await press(byText(dialog() ?? document, 'button', '关闭'));
    expect(dialog()).toBeNull();
  });

  it('opens a right-side inspector beside the grid: picture column, title and facts, 关闭 in footer; × / Esc close it', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    await openCategory('服装');
    await press(u3().querySelector('[data-od-id="ref-entry-costumes-1"]'));
    await settle(6);
    const inspector = dialog()?.closest('.ref-inspector');
    expect(inspector).not.toBeNull();
    // list remains visible alongside inspector inside split view
    expect(u3().querySelector('[data-od-id="reference-grid"]')).not.toBeNull();
    expect(dialog()?.querySelector('.ref-entry.two')).not.toBeNull();
    expect(dialog()?.querySelector('.ref-entry-media img')).not.toBeNull();
    expect(dialog()?.querySelectorAll('.ref-thumbs [role="tab"]')).toHaveLength(3);
    expect(dialog()?.querySelector('.ref-entry-main .ref-entry-title')?.textContent).toBe('旗袍');
    expect(dialog()?.querySelector('.ref-entry-main .ref-field')).not.toBeNull();
    expect(dialog()?.querySelector('.ref-inspector-foot button:last-child')?.textContent).toBe('关闭');
    expect(dialog()?.querySelector('[data-od-id="dialog-close-x"]')).not.toBeNull();
    // switching the picture in the media column
    await press(dialog()?.querySelectorAll('.ref-thumbs [role="tab"]')[1] ?? null);
    expect(dialog()?.querySelector('.ref-viewer-main figcaption b')?.textContent).toBe('平面线稿');
    await press(dialog()?.querySelector('[data-od-id="dialog-close-x"]') ?? null);
    expect(dialog()).toBeNull();
    // Esc closes the inspector as well
    await press(u3().querySelector('[data-od-id="ref-entry-costumes-1"]'));
    await settle(6);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog()).toBeNull();
  });

  it('supports U2 1-click library switcher, view density toggle, and Ctrl+K global cross-library search', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('shot');
    // U2 1-click library switcher jumps directly without returning to 数据库 home
    await press(u2().querySelector('[data-od-id="u2-lib-switcher"]'));
    await settle(2);
    expect(u2().querySelector('[data-od-id="u2-lib-popover"]')).not.toBeNull();
    await press(u2().querySelector('[data-od-id="u2-lib-opt-costume"]'));
    await settle(8);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('服装库');

    // Toolbar renders non-wrapping main row and card FLIP keys; filter row appears when facets exist
    expect(u3().querySelector('[data-od-id="reference-toolbar"] .ref-toolbar-main')).not.toBeNull();
    expect(u3().querySelector('.ref-card-wrap[data-card-key]')).not.toBeNull();
    // View density toggle switches grid class
    await press(byText(u3(), '[data-od-id="reference-density"] button', '列表'));
    expect(u3().querySelector('[data-od-id="reference-grid"]')?.classList.contains('is-list')).toBe(
      true,
    );

    // Ctrl+K opens global cross-library search modal
    await press(u3().querySelector('[data-od-id="db-global-search-trigger"]'));
    await settle(2);
    const cmdk = document.querySelector('[data-od-id="reference-global-search"]');
    expect(cmdk).not.toBeNull();
    await typeInto(cmdk?.querySelector('input[type="search"]') ?? null, '纯脸');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    await settle(6);
    const hit = cmdk?.querySelector('.ref-cmdk-item');
    expect(hit).not.toBeNull();
    await press(hit ?? null);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await settle(8);
    expect(document.querySelector('[data-od-id="reference-global-search"]')).toBeNull();
    expect(dialog()?.textContent).toContain('纯脸');
  });

  it('a detail dialog without any picture keeps a clean full-width text layout (no empty media column)', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('sound');
    await press(u3().querySelector('[data-od-id="ref-entry-sounds-1"]'));
    await settle(6);
    expect(dialog()?.querySelector('.ref-entry.two')).toBeNull();
    expect(dialog()?.querySelector('.ref-entry-media')).toBeNull();
    expect(dialog()?.querySelector('.ref-entry-title')?.textContent).toBe('雨声');
  });

  it('表情库: the dynamic expressions are a category of the tree; an entry shows its three frames in order', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('expression');
    expect(treeRows()).toEqual(['全部', '动态表情', '静态表情']);
    expect(u3().querySelector('.ref-grid')?.getAttribute('data-library')).toBe('EXPRESSION');
    expect(u3().querySelector('.ref-card-wrap[data-table="expression_dynamics"]')).not.toBeNull();
    await openCategory('动态表情');
    await press(u3().querySelector('[data-od-id="ref-entry-expression_dynamics-1"]'));
    await settle(6);
    const frames = [...(dialog()?.querySelectorAll('.ref-frame') ?? [])];
    expect(frames.map((el) => el.getAttribute('data-stage'))).toEqual(['起始', '转折', '终点']);
    expect(frames.every((el) => el.querySelector('img') !== null)).toBe(true);
  });

  it('光影库: a picture that is only a remote address is no picture box and no link out (never loaded, never a jump); a local one a thumbnail', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('lighting');
    const cards = [...u3().querySelectorAll('.ref-grid .ref-card-btn')];
    expect(cards[0]?.querySelector('a, img, .ref-pic')).toBeNull();
    expect(cards[1]?.querySelector('img')?.getAttribute('src')).toContain('thumbs/styles/s.webp');
  });

  it('声音库: the Freesound page is an external link in the entry', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('sound');
    await press(u3().querySelector('[data-od-id="ref-entry-sounds-1"]'));
    await settle(6);
    const link = dialog()?.querySelector<HTMLAnchorElement>('.ref-field a');
    expect(link?.getAttribute('href')).toBe('https://freesound.org/s/1/');
    expect(link?.getAttribute('target')).toBe('_blank');
  });

  it('a seeded category the package has no rows for yet shows its own empty state, without an error', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('lighting');
    expect(treeRows()).toEqual(['全部', '影视光影风格', '布光方案']);
    await openCategory('布光方案');
    expect(u3().querySelector('[data-od-id="reference-empty"]')?.textContent).toContain(
      '还没有内容',
    );
    expect(u3().querySelector('[role="alert"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="reference-grid"]')).toBeNull();
  });

  it('a keyword narrows the list (sent after a short pause), and 清除筛选 undoes it', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('action');
    await typeInto(u3().querySelector('[data-od-id="reference-query"]'), '咏春');
    await new Promise((resolve) => setTimeout(resolve, 320));
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: '咏春' }),
    );
    expect(u3().querySelectorAll('.ref-grid .ref-card-btn')).toHaveLength(1);
    await press(u3().querySelector('[data-od-id="reference-clear"]'));
    await new Promise((resolve) => setTimeout(resolve, 320));
    await settle(8);
    expect(u3().querySelectorAll('.ref-grid .ref-card-btn')).toHaveLength(2);
  });

  it('structured filters of the package’s own columns (動作库 大类); changing the category starts them over', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('action');
    await selectOption(
      u3().querySelector('[data-od-id="reference-filter-category"]'),
      'v:日常动作',
    );
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({
        table: 'actions',
        filters: [{ column: 'category', values: ['日常动作'] }],
      }),
    );
    expect(u3().querySelectorAll('.ref-grid .ref-card-btn')).toHaveLength(1);
    await openCategory('中华武术');
    expect(
      u3().querySelector<HTMLSelectElement>('[data-od-id="reference-filter-category"]')?.value,
    ).toBe('');
    expect(titles()).toEqual(['咏春拳']);
  });

  it('pages a long list (48 a page): the next page is asked for, the first has no previous', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    const entry = (id: number) => ({
      table: 'face_references' as const,
      id,
      source: 'builtin' as const,
      readOnly: true,
      entryId: null,
      title: `纯脸 · 短发 ${id}`,
      subtitle: null,
      tags: [],
      snippet: null,
      image: null,
    });
    rig.reference.calls.ENTRIES.mockImplementation(async (request: { page?: number }) => {
      const page = request.page ?? 0;
      const first = page * 48;
      return {
        library: 'COSTUME',
        category: [],
        total: 100,
        page,
        pageSize: 48,
        entries: Array.from({ length: Math.min(48, 100 - first) }, (_, index) =>
          entry(first + index + 1),
        ),
      };
    });
    await openLibrary('costume');
    expect(u3().querySelector('[data-od-id="reference-count"]')?.textContent).toContain(
      '共 100 条，第 1 / 3 页',
    );
    expect(u3().querySelectorAll('.ref-grid .ref-card-btn')).toHaveLength(48);
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="reference-prev"]')?.disabled).toBe(
      true,
    );
    await press(u3().querySelector('[data-od-id="reference-next"]'));
    await settle(8);
    expect(rig.reference.calls.ENTRIES).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, pageSize: 48 }),
    );
    await press(u3().querySelector('[data-od-id="reference-next"]'));
    await settle(8);
    expect(u3().querySelectorAll('.ref-grid .ref-card-btn')).toHaveLength(4);
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="reference-next"]')?.disabled).toBe(
      true,
    );
  });

  it('switcher home link returns to the 数据库 home with the same ten', async () => {
    await rig.mount(() => undefined, { reference: 'ready' });
    await openLibrary('costume');
    await openCategory('造型库');
    expect(u3().querySelector('.ref-filters')).not.toBeNull();
    // unified library replaces multi-level .u2-back with switcher popover + home link
    expect(u2().querySelector('.u2-back')).toBeNull();
    await press(u2().querySelector('[data-od-id="u2-lib-switcher"]'));
    await settle(2);
    await press(u2().querySelector('[data-od-id="u2-lib-home"]'));
    await settle(4);
    expect(cardNames()).toEqual(TEN);
  });
});
