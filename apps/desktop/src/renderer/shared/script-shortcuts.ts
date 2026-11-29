/**
 * Script-editor shortcuts: the single definition shared by 总设置 → 快捷键 and the Writing Desk editor.
 * Ported from the frozen design (`OdKeys`). Only the eight element-switch shortcuts can be changed;
 * the edit actions are fixed. The mapping is a workstation (device) preference, not project data, and
 * only the mapping is stored — never script content.
 */

export interface ScriptElementShortcut {
  readonly id: string;
  readonly name: string;
  readonly defaultCombo: string;
}

export interface ScriptEditShortcut {
  readonly id: string;
  readonly name: string;
  readonly combo: string;
}

export const SCRIPT_ELEMENT_SHORTCUTS: readonly ScriptElementShortcut[] = [
  { id: 'heading', name: '场景标题', defaultCombo: 'Alt+1' },
  { id: 'action', name: '动作', defaultCombo: 'Alt+2' },
  { id: 'char', name: '角色', defaultCombo: 'Alt+3' },
  { id: 'paren', name: '括号', defaultCombo: 'Alt+4' },
  { id: 'dialogue', name: '对白', defaultCombo: 'Alt+5' },
  { id: 'transition', name: '转场', defaultCombo: 'Alt+6' },
  { id: 'shot', name: '镜头', defaultCombo: 'Alt+7' },
  { id: 'note', name: '备注', defaultCombo: 'Alt+8' },
];

/** Fixed editing behaviour; mirrors the editor's real key handling and is not editable. */
export const SCRIPT_EDIT_SHORTCUTS: readonly ScriptEditShortcut[] = [
  { id: 'new', name: '新建元素', combo: 'Enter' },
  { id: 'next', name: '下一种元素类型', combo: 'Tab' },
  { id: 'prev', name: '上一种元素类型', combo: 'Shift+Tab' },
  { id: 'undo', name: '撤销', combo: 'Ctrl+Z' },
  { id: 'redo', name: '重做', combo: 'Ctrl+Y' },
  { id: 'find', name: '搜索 / 替换', combo: 'Ctrl+F' },
  { id: 'up', name: '当前元素上移', combo: 'Alt+ArrowUp' },
  { id: 'down', name: '当前元素下移', combo: 'Alt+ArrowDown' },
  { id: 'dup', name: '复制当前元素', combo: 'Ctrl+Shift+D' },
  { id: 'del', name: '删除当前元素', combo: 'Ctrl+Shift+Backspace' },
];

/** Browser, system and IME combinations that can never be assigned. */
const RESERVED_COMBOS: ReadonlySet<string> = new Set([
  ...[
    'Ctrl+W',
    'Ctrl+T',
    'Ctrl+N',
    'Ctrl+R',
    'Ctrl+P',
    'Ctrl+Q',
    'Ctrl+S',
    'Ctrl+O',
    'Ctrl+L',
    'Ctrl+K',
    'Ctrl+E',
    'Ctrl+U',
    'Ctrl+J',
    'Ctrl+G',
    'Ctrl+D',
    'Ctrl+A',
    'Ctrl+C',
    'Ctrl+X',
    'Ctrl+V',
    'Ctrl+B',
    'Ctrl+I',
    'Ctrl+H',
    'Ctrl+Shift+Z',
    'Ctrl+Tab',
    'Ctrl+Shift+Tab',
    'Ctrl+Space',
    'Alt+Space',
    'Alt+Tab',
    'Alt+F4',
    'Alt+ArrowLeft',
    'Alt+ArrowRight',
    'Alt+Home',
    'Alt+D',
    'Alt+E',
    'Alt+F',
    'Ctrl+Shift+N',
    'Ctrl+Shift+T',
    'Ctrl+Shift+W',
    'Ctrl+Shift+I',
    'Ctrl+Shift+J',
    'Ctrl+Shift+C',
    'Ctrl+Shift+Delete',
    'Ctrl+Shift+Space',
    'Ctrl+Alt+Delete',
    'F1',
    'F3',
    'F5',
    'F6',
    'F7',
    'F10',
    'F11',
    'F12',
    'Ctrl+F4',
    'Ctrl+PageUp',
    'Ctrl+PageDown',
    'Ctrl+Home',
    'Ctrl+End',
    'Ctrl+0',
  ],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `Ctrl+${digit}`),
]);

const NAMED_KEYS: ReadonlySet<string> = new Set([
  'Backspace',
  'Delete',
  'Enter',
  'Tab',
  'Space',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
]);

const ARROW_LABELS: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

export interface ShortcutKeyEvent {
  readonly code: string;
  readonly keyCode?: number;
  readonly isComposing?: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

export type ShortcutValidation =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * Normalised combination of a key event (`Ctrl+Alt+Shift+Key`), or null for modifier-only presses,
 * IME composition (so Windows Chinese input is never intercepted) and unsupported keys.
 */
export function comboOf(event: ShortcutKeyEvent, isMac = false): string | null {
  if (event.isComposing === true || event.keyCode === 229) return null;
  const code = event.code;
  let key: string | null = null;
  const digit = /^Digit(\d)$/.exec(code);
  const letter = /^Key([A-Z])$/.exec(code);
  if (digit?.[1]) key = digit[1];
  else if (letter?.[1]) key = letter[1];
  else if (
    /^F([1-9]|1[0-2])$/.test(code) ||
    /^Arrow(Up|Down|Left|Right)$/.test(code) ||
    NAMED_KEYS.has(code)
  ) {
    key = code;
  }
  if (!key) return null;
  const ctrl = event.ctrlKey || (isMac && event.metaKey);
  return `${ctrl ? 'Ctrl+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${key}`;
}

/** Display parts of a combination, with arrow keys shown as arrows. */
export function comboLabels(combo: string): readonly string[] {
  return combo.split('+').map((part) => ARROW_LABELS[part] ?? part);
}

export function comboText(combo: string): string {
  return comboLabels(combo).join('+');
}

export type ShortcutAssignments = Readonly<Record<string, string>>;

export function validateShortcut(
  id: string,
  combo: string | null,
  assignments: ShortcutAssignments,
): ShortcutValidation {
  if (!combo)
    return { ok: false, message: '无法识别这个按键，请按下一个包含 Ctrl 或 Alt 的组合。' };
  const parts = combo.split('+');
  if (!parts.includes('Ctrl') && !parts.includes('Alt')) {
    return { ok: false, message: '快捷键需要包含 Ctrl 或 Alt，避免影响正常输入。' };
  }
  const other = SCRIPT_ELEMENT_SHORTCUTS.find(
    (item) => item.id !== id && assignments[item.id] === combo,
  );
  if (other) return { ok: false, message: `此快捷键已被“${other.name}”使用，请选择其他组合。` };
  const edit = SCRIPT_EDIT_SHORTCUTS.find((item) => item.combo === combo);
  if (edit) return { ok: false, message: `此快捷键已被“${edit.name}”使用，请选择其他组合。` };
  if (RESERVED_COMBOS.has(combo))
    return { ok: false, message: '此快捷键与系统操作冲突，无法使用。' };
  return { ok: true };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'hairuibo.shortcuts.script';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCustom(
  storage: StorageLike | null,
  fallback: Record<string, string>,
): Record<string, string> {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const custom: Record<string, string> = {};
    for (const item of SCRIPT_ELEMENT_SHORTCUTS) {
      const value = parsed[item.id];
      if (typeof value === 'string' && value) custom[item.id] = value;
    }
    return custom;
  } catch {
    return fallback;
  }
}

export interface ScriptShortcutStore {
  /** Effective combination per element id (custom when set, otherwise the default). */
  readonly assignments: () => ShortcutAssignments;
  readonly isCustom: (id: string) => boolean;
  readonly anyCustom: () => boolean;
  readonly set: (id: string, combo: string | null) => ShortcutValidation;
  readonly reset: (id: string) => void;
  readonly resetAll: () => void;
  /** The element id a key event selects, or null. */
  readonly elementFor: (event: ShortcutKeyEvent) => string | null;
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * Store over a storage object. When storage is unavailable the mapping lives in memory only, so the
 * editor and 总设置 still agree with each other for the session.
 */
export function createScriptShortcutStore(
  storage: StorageLike | null,
  isMac = false,
): ScriptShortcutStore {
  let memory: Record<string, string> = readCustom(storage, {});
  let snapshot: ShortcutAssignments = build(memory);
  const listeners = new Set<() => void>();

  function build(custom: Record<string, string>): ShortcutAssignments {
    return Object.fromEntries(
      SCRIPT_ELEMENT_SHORTCUTS.map((item) => [item.id, custom[item.id] ?? item.defaultCombo]),
    );
  }
  function commit(custom: Record<string, string>): void {
    memory = custom;
    snapshot = build(custom);
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(custom));
    } catch {
      // The in-memory mapping stays authoritative for this session.
    }
    listeners.forEach((listener) => listener());
  }

  return {
    assignments: () => snapshot,
    isCustom: (id) => id in memory,
    anyCustom: () => Object.keys(memory).length > 0,
    set(id, combo) {
      const item = SCRIPT_ELEMENT_SHORTCUTS.find((candidate) => candidate.id === id);
      if (!item) return { ok: false, message: '未知的剧本元素。' };
      const verdict = validateShortcut(id, combo, snapshot);
      if (!verdict.ok || combo === null) return verdict;
      const next = { ...memory };
      if (combo === item.defaultCombo) delete next[id];
      else next[id] = combo;
      commit(next);
      return { ok: true };
    },
    reset(id) {
      const next = { ...memory };
      delete next[id];
      commit(next);
    },
    resetAll: () => commit({}),
    elementFor(event) {
      const combo = comboOf(event, isMac);
      if (!combo) return null;
      return SCRIPT_ELEMENT_SHORTCUTS.find((item) => snapshot[item.id] === combo)?.id ?? null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function deviceStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The workstation-wide store used by 总设置 and the Writing Desk editor. */
export const scriptShortcuts: ScriptShortcutStore = createScriptShortcutStore(
  deviceStorage(),
  /Mac|iPhone|iPad/.test(typeof navigator === 'undefined' ? '' : navigator.platform),
);
