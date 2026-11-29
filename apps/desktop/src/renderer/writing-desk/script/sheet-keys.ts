/**
 * Which key presses the script editor handles itself. The eight element shortcuts come from the
 * shared (customisable) store; the edit actions below are fixed and mirror 总设置 → 快捷键.
 */
import { SCRIPT_EDIT_SHORTCUTS, comboOf } from '../../shared/script-shortcuts';
import type { ShortcutKeyEvent } from '../../shared/script-shortcuts';

export type EditOp =
  'new' | 'next' | 'prev' | 'undo' | 'redo' | 'find' | 'up' | 'down' | 'dup' | 'del';

const OPS: readonly EditOp[] = [
  'new',
  'next',
  'prev',
  'undo',
  'redo',
  'find',
  'up',
  'down',
  'dup',
  'del',
];

const EDIT_OPS = new Map<string, EditOp>([['Ctrl+Shift+Z', 'redo']]);
for (const item of SCRIPT_EDIT_SHORTCUTS) {
  const op = OPS.find((candidate) => candidate === item.id);
  if (op) EDIT_OPS.set(item.combo, op);
}

export function editOpFor(event: ShortcutKeyEvent): EditOp | null {
  const combo = comboOf(event);
  return combo ? (EDIT_OPS.get(combo) ?? null) : null;
}

/** True for a key press that types text (so a selection spanning blocks must be replaced first). */
export function isTyping(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false;
  return event.key.length === 1 || event.keyCode === 229;
}
