import { describe, expect, it } from 'vitest';
import {
  comboOf,
  comboText,
  createScriptShortcutStore,
  validateShortcut,
} from './script-shortcuts';
import type { ShortcutKeyEvent, StorageLike } from './script-shortcuts';

const key = (code: string, modifiers: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...modifiers,
});

function memoryStorage(initial?: string): StorageLike & { value: string | null } {
  const box = { value: initial ?? null };
  return {
    get value() {
      return box.value;
    },
    getItem: () => box.value,
    setItem: (_key, value) => {
      box.value = value;
    },
  };
}

describe('script shortcuts', () => {
  it('normalises key events and ignores modifier-only and IME presses', () => {
    expect(comboOf(key('Digit1', { altKey: true }))).toBe('Alt+1');
    expect(comboOf(key('KeyD', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+D');
    expect(comboOf(key('ArrowUp', { altKey: true }))).toBe('Alt+ArrowUp');
    expect(comboOf(key('AltLeft', { altKey: true }))).toBeNull();
    expect(comboOf(key('KeyA', { altKey: true, isComposing: true }))).toBeNull();
    expect(comboOf(key('KeyA', { altKey: true, keyCode: 229 }))).toBeNull();
    expect(comboText('Alt+ArrowUp')).toBe('Alt+↑');
  });

  it('starts from Alt+1 … Alt+8 and selects the element a key press names', () => {
    const store = createScriptShortcutStore(memoryStorage());
    expect(store.assignments()['heading']).toBe('Alt+1');
    expect(store.assignments()['note']).toBe('Alt+8');
    expect(store.elementFor(key('Digit5', { altKey: true }))).toBe('dialogue');
    expect(store.elementFor(key('Digit9', { altKey: true }))).toBeNull();
  });

  it('refuses combinations without Ctrl/Alt, duplicates, fixed edit shortcuts and reserved ones', () => {
    const store = createScriptShortcutStore(memoryStorage());
    const assignments = store.assignments();
    expect(validateShortcut('heading', null, assignments)).toMatchObject({ ok: false });
    expect(validateShortcut('heading', 'Shift+1', assignments)).toEqual({
      ok: false,
      message: '快捷键需要包含 Ctrl 或 Alt，避免影响正常输入。',
    });
    expect(validateShortcut('heading', 'Alt+2', assignments)).toEqual({
      ok: false,
      message: '此快捷键已被“动作”使用，请选择其他组合。',
    });
    expect(validateShortcut('heading', 'Ctrl+Z', assignments)).toEqual({
      ok: false,
      message: '此快捷键已被“撤销”使用，请选择其他组合。',
    });
    expect(validateShortcut('heading', 'Ctrl+W', assignments)).toEqual({
      ok: false,
      message: '此快捷键与系统操作冲突，无法使用。',
    });
    expect(validateShortcut('heading', 'Ctrl+3', assignments)).toMatchObject({ ok: false });
    expect(validateShortcut('heading', 'Alt+Q', assignments)).toEqual({ ok: true });
  });

  it('stores only the mapping, marks custom ones, and restores defaults one by one or all', () => {
    const storage = memoryStorage();
    const store = createScriptShortcutStore(storage);
    let notified = 0;
    store.subscribe(() => (notified += 1));
    expect(store.set('heading', 'Alt+Q')).toEqual({ ok: true });
    expect(store.assignments()['heading']).toBe('Alt+Q');
    expect(store.isCustom('heading')).toBe(true);
    expect(store.anyCustom()).toBe(true);
    expect(JSON.parse(storage.value ?? '{}')).toEqual({ heading: 'Alt+Q' });
    expect(store.elementFor(key('KeyQ', { altKey: true }))).toBe('heading');
    store.set('action', 'Alt+W');
    store.reset('heading');
    expect(store.assignments()['heading']).toBe('Alt+1');
    expect(store.isCustom('action')).toBe(true);
    store.resetAll();
    expect(store.anyCustom()).toBe(false);
    expect(JSON.parse(storage.value ?? 'null')).toEqual({});
    expect(notified).toBe(4);
  });

  it('setting an element back to its default combination clears the customisation', () => {
    const store = createScriptShortcutStore(memoryStorage());
    store.set('heading', 'Alt+Q');
    expect(store.set('heading', 'Alt+1')).toEqual({ ok: true });
    expect(store.isCustom('heading')).toBe(false);
  });

  it('keeps a rejected assignment out of the store', () => {
    const store = createScriptShortcutStore(memoryStorage());
    expect(store.set('heading', 'Alt+2')).toMatchObject({ ok: false });
    expect(store.assignments()['heading']).toBe('Alt+1');
    expect(store.set('unknown', 'Alt+Q')).toEqual({ ok: false, message: '未知的剧本元素。' });
  });

  it('reads saved mappings, ignores unknown keys and corrupt data, and works without storage', () => {
    const saved = createScriptShortcutStore(memoryStorage('{"heading":"Alt+Q","bogus":"Alt+Z"}'));
    expect(saved.assignments()['heading']).toBe('Alt+Q');
    expect(Object.keys(saved.assignments())).toHaveLength(8);
    const corrupt = createScriptShortcutStore(memoryStorage('not json'));
    expect(corrupt.assignments()['heading']).toBe('Alt+1');
    const memoryOnly = createScriptShortcutStore(null);
    expect(memoryOnly.set('heading', 'Alt+Q')).toEqual({ ok: true });
    expect(memoryOnly.assignments()['heading']).toBe('Alt+Q');
  });
});
