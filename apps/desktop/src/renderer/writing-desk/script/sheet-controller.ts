/**
 * The screenplay editor: one editable sheet of blocks. The block list (`SheetBlock[]`) is the model;
 * this controller keeps the DOM and the model in step, turns key presses into the pure operations of
 * `sheet-ops`, records undo steps, and tells the owner when the blocks changed. It never talks to the
 * engine (see `sheet-sync`) and never lets the browser restructure the sheet on its own: Enter,
 * merges, paste, cut and deleting across blocks are all done on the model and the sheet is redrawn.
 *
 * Input methods: nothing is restructured or written while a composition is running (Windows IME), and
 * the Enter that confirms a candidate is never taken for a new line.
 */
import {
  drawAux,
  drawSheet,
  findBlockElement,
  placeCaret,
  readSelection,
  readSheet,
} from './sheet-dom';
import { SheetHistory } from './sheet-history';
import type { Snapshot } from './sheet-history';
import { editOpFor, isTyping } from './sheet-keys';
import type { EditOp } from './sheet-keys';
import type { AuxItem } from './sheet-layout';
import { groupHasBody, sceneAt } from './sheet-model';
import type { SheetBlock } from './sheet-model';
import * as ops from './sheet-ops';
import type { EditResult, Position, Selection } from './sheet-ops';
import { cycleKind, isBlockKind } from './script-kinds';
import type { BlockKind } from './script-kinds';

export interface ConfirmSpec {
  readonly title: string;
  readonly body: string;
  readonly ok: string;
}

export interface SheetCallbacks {
  /** View-only navigation for imported/generated headings; never written to the model. */
  readonly navigationScene?: (uid: string) => string | null;
  readonly onChange: (blocks: SheetBlock[], change: 'text' | 'structure') => void;
  readonly onCurrentKind: (kind: BlockKind | null) => void;
  readonly onActiveScene: (sceneId: string | null) => void;
  readonly onHistory: (canUndo: boolean, canRedo: boolean) => void;
  readonly onAuxAction: (action: string, value: string) => void;
  readonly onFind: () => void;
  readonly confirm: (spec: ConfirmSpec) => Promise<boolean>;
  readonly toast: (message: string) => void;
  /** The element shortcut (kind id) a key press selects, from the customisable store. */
  readonly elementFor: (event: KeyboardEvent) => string | null;
  /** The view-only helpers to draw for the current blocks. */
  readonly layout: (blocks: readonly SheetBlock[]) => readonly AuxItem[];
}

const READ_ONLY_MESSAGE = '只读项目不能执行此操作。';

export class SheetController {
  private blocks: SheetBlock[] = [];
  private readOnly = false;
  private composing = false;
  private compositionEndedAt = 0;
  private revision = 0;
  private history = new SheetHistory({ blocks: [], caret: null });
  private lastKind: BlockKind | null = null;
  private lastScene: string | null | undefined;
  private lastCaretUid: string | null = null;
  private quietUntil = 0;
  private frame = 0;
  private auxSignature = '';
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly sheet: HTMLElement,
    private readonly doc: HTMLElement,
    private readonly callbacks: SheetCallbacks,
  ) {
    const listen = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ): void => {
      target.addEventListener(type, handler, options);
      this.cleanups.push(() => target.removeEventListener(type, handler, options));
    };
    listen(sheet, 'keydown', (event) => this.onKeyDown(event));
    listen(sheet, 'input', () => this.onInput());
    listen(sheet, 'compositionstart', () => {
      this.composing = true;
    });
    listen(sheet, 'compositionend', () => {
      this.composing = false;
      this.compositionEndedAt = performance.now();
      this.onInput();
    });
    listen(sheet, 'paste', (event) => this.onPaste(event));
    listen(sheet, 'cut', (event) => this.onCut(event));
    listen(sheet, 'beforeinput', (event) => this.onBeforeInput(event));
    listen(sheet, 'dragstart', (event) => event.preventDefault());
    listen(sheet, 'drop', (event) => event.preventDefault());
    listen(sheet, 'click', (event) => this.onClick(event));
    listen(doc, 'scroll', () => this.onScroll(), { passive: true });
    const ownerDocument = sheet.ownerDocument;
    const onSelection = (): void => this.onSelectionChange();
    ownerDocument.addEventListener('selectionchange', onSelection);
    this.cleanups.push(() => ownerDocument.removeEventListener('selectionchange', onSelection));
  }

  destroy(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    if (this.frame) window.cancelAnimationFrame(this.frame);
  }

  // ---- state ----------------------------------------------------------------------------

  getBlocks(): SheetBlock[] {
    return this.blocks;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.sheet.setAttribute('contenteditable', readOnly ? 'false' : 'plaintext-only');
  }

  /** Replaces the whole script (first load, restored version); undo history starts again. */
  load(blocks: SheetBlock[]): void {
    this.blocks = blocks;
    this.revision += 1;
    this.draw();
    this.history.reset({ blocks, caret: null });
    this.emitHistory();
  }

  canUndo = (): boolean => this.history.canUndo();
  canRedo = (): boolean => this.history.canRedo();

  /** The uid of the block the caret is in (the toolbar's element selector acts on it). */
  currentUid(): string | null {
    return this.currentSelection()?.focus.uid ?? this.lastCaretUid;
  }

  /**
   * Replaces every occurrence of `query` in the script text (the whole script is one undo step).
   * Returns how many were replaced.
   */
  replaceText(query: string, replacement: string): number {
    if (query === '' || this.readOnlyGuard()) return 0;
    let count = 0;
    const next = this.blocks.map((block) => {
      const parts = block.text.split(query);
      count += parts.length - 1;
      return parts.length > 1 ? { ...block, text: parts.join(replacement) } : { ...block };
    });
    if (count === 0) return 0;
    const caret = this.currentSelection()?.focus;
    this.apply({ blocks: next, caret: caret ?? { uid: next[0]?.uid ?? '', offset: 0 } });
    return count;
  }

  focus(): void {
    this.sheet.focus({ preventScroll: true });
  }

  /** Redraws the view-only helpers (after the outline changed). */
  refreshAux(force = false): void {
    if (this.composing) return;
    const items = this.callbacks.layout(this.blocks);
    const signature = JSON.stringify([items, this.blocks.length]);
    if (!force && signature === this.auxSignature && this.sheet.querySelector('.od-aux')) return;
    this.auxSignature = signature;
    drawAux(this.sheet, items);
  }

  // ---- applying results -----------------------------------------------------------------

  private draw(caret?: Position): void {
    drawSheet(this.sheet, this.blocks);
    this.auxSignature = '';
    this.refreshAux(true);
    if (caret) placeCaret(this.sheet, caret);
  }

  private snapshot(caret: Position | null): Snapshot {
    return { blocks: this.blocks, caret };
  }

  private emitHistory(): void {
    this.callbacks.onHistory(this.history.canUndo(), this.history.canRedo());
  }

  /** Makes `result` the script: redraw, put the caret, record an undo step, tell the owner. */
  private apply(result: EditResult): void {
    this.blocks = result.blocks;
    this.revision += 1;
    this.draw(result.caret);
    this.history.seal();
    this.history.record(this.snapshot(result.caret), null);
    this.emitHistory();
    this.callbacks.onChange(this.blocks, 'structure');
    this.reportSelection();
  }

  private applyBlocks(blocks: SheetBlock[], caret: Position | null): void {
    this.apply({ blocks, caret: caret ?? { uid: blocks[0]?.uid ?? '', offset: 0 } });
  }

  private readOnlyGuard(event?: Event): boolean {
    if (!this.readOnly) return false;
    event?.preventDefault();
    this.callbacks.toast(READ_ONLY_MESSAGE);
    return true;
  }

  // ---- reading the DOM back --------------------------------------------------------------

  private onInput(): void {
    if (this.composing) return;
    const selection = readSelection(this.sheet);
    const before = this.blocks;
    const now = readSheet(this.sheet, before);
    // A block the browser cloned or created has a new identity: redraw so the sheet matches the model.
    const elements = Array.from(this.sheet.children).filter((child) =>
      child.classList.contains('blk'),
    );
    const drifted = elements.some(
      (child, position) => child.getAttribute('data-uid') !== now[position]?.uid,
    );
    this.blocks = now;
    this.revision += 1;
    if (drifted || now.length !== before.length) {
      this.draw(selection?.focus);
      this.history.seal();
      this.history.record(this.snapshot(selection?.focus ?? null), null);
      this.callbacks.onChange(now, 'structure');
    } else {
      for (const child of Array.from(this.sheet.children)) {
        const uid = child.getAttribute('data-uid');
        if (uid && child instanceof HTMLElement && child.textContent === '' && !child.firstChild) {
          child.appendChild(document.createElement('br'));
        }
      }
      this.history.record(this.snapshot(selection?.focus ?? null), selection?.focus.uid ?? null);
      this.callbacks.onChange(now, 'text');
    }
    this.emitHistory();
    this.reportSelection();
  }

  private currentSelection(): Selection | null {
    return readSelection(this.sheet);
  }

  private reportSelection(): void {
    const selection = this.currentSelection();
    const block = selection
      ? this.blocks.find((item) => item.uid === selection.focus.uid)
      : undefined;
    if (block) this.lastCaretUid = block.uid;
    const kind = block?.kind ?? null;
    if (kind !== this.lastKind) {
      this.lastKind = kind;
      this.callbacks.onCurrentKind(kind);
    }
    if (block) {
      const index = this.blocks.indexOf(block);
      let scene = sceneAt(this.blocks, index);
      for (let at = index; at >= 0; at--) {
        const heading = this.blocks[at];
        if (heading?.kind === 'heading') {
          scene = this.callbacks.navigationScene?.(heading.uid) ?? scene;
          break;
        }
      }
      if (scene !== this.lastScene) {
        this.lastScene = scene;
        this.callbacks.onActiveScene(scene);
      }
    }
  }

  private onSelectionChange(): void {
    if (this.sheet.isConnected) this.reportSelection();
  }

  // ---- keyboard --------------------------------------------------------------------------

  private onKeyDown(event: KeyboardEvent): void {
    if (this.composing || event.isComposing || event.keyCode === 229) {
      // A key press that starts a composition over a selection spanning blocks replaces it first.
      if (!this.composing && event.keyCode === 229) this.replaceRangeBeforeTyping();
      return;
    }
    if (event.key === 'Enter' && performance.now() - this.compositionEndedAt < 50) return;
    const elementId = this.callbacks.elementFor(event);
    const op: EditOp | null = elementId ? null : editOpFor(event);
    if (op === 'find') {
      event.preventDefault();
      this.callbacks.onFind();
      return;
    }
    const selection = this.currentSelection();
    if (!elementId && !op) {
      this.onPlainKey(event, selection);
      return;
    }
    if (op === 'undo' || op === 'redo') {
      event.preventDefault();
      if (op === 'undo') this.undo();
      else this.redo();
      return;
    }
    if (this.readOnlyGuard(event) || !selection) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    if (elementId && isBlockKind(elementId)) {
      void this.changeKind(selection.focus.uid, elementId);
      return;
    }
    if (op) void this.runOp(op, selection);
  }

  private replaceRangeBeforeTyping(): void {
    const selection = this.currentSelection();
    if (this.readOnly || !selection || selection.anchor.uid === selection.focus.uid) return;
    const result = ops.deleteSelection(this.blocks, selection);
    if (result) this.apply(result);
  }

  private onPlainKey(event: KeyboardEvent, selection: Selection | null): void {
    if (this.readOnly || !selection) return;
    const range = ops.hasRange(selection);
    const crossBlock = selection.anchor.uid !== selection.focus.uid;
    if (isTyping(event) && crossBlock) {
      this.replaceRangeBeforeTyping();
      return;
    }
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (range) {
      event.preventDefault();
      void this.deleteSelected(selection);
      return;
    }
    const index = this.blocks.findIndex((block) => block.uid === selection.focus.uid);
    const block = this.blocks[index];
    if (!block) return;
    if (event.key === 'Backspace' && selection.focus.offset === 0 && index > 0) {
      event.preventDefault();
      void this.mergeAt(block, index, 'previous');
    } else if (
      event.key === 'Delete' &&
      selection.focus.offset === block.text.length &&
      index < this.blocks.length - 1
    ) {
      event.preventDefault();
      void this.mergeAt(block, index, 'next');
    }
  }

  private async confirmed(spec: ConfirmSpec, revision: number): Promise<boolean> {
    if (!(await this.callbacks.confirm(spec))) return false;
    // Something else changed the script while the question was open: do not apply a stale result.
    return revision === this.revision;
  }

  private async deleteSelected(selection: Selection): Promise<void> {
    const result = ops.deleteSelection(this.blocks, selection);
    if (!result) return;
    const gone = ops.removedSceneHeadings(this.blocks, selection);
    const heavy = gone.some((index) => groupHasBody(this.blocks, index));
    if (
      heavy &&
      !(await this.confirmed(
        {
          title: '删除选中的内容？',
          body: '选中的内容里有关联着大纲场景的标题。删除后会解除这些标题的场景关联，其下的正文会并入上一场。',
          ok: '删除',
        },
        this.revision,
      ))
    ) {
      return;
    }
    this.apply(result);
  }

  private async mergeAt(
    block: SheetBlock,
    index: number,
    side: 'previous' | 'next',
  ): Promise<void> {
    const target = side === 'previous' ? block : this.blocks[index + 1];
    if (!target) return;
    const result =
      side === 'previous'
        ? ops.mergeIntoPrevious(this.blocks, block.uid)
        : ops.mergeNextInto(this.blocks, block.uid);
    if (!result) return;
    const removedIndex = side === 'previous' ? index : index + 1;
    if (
      target.kind === 'heading' &&
      target.sceneId &&
      groupHasBody(this.blocks, removedIndex) &&
      !(await this.confirmed(
        {
          title: '删除这个场景标题？',
          body: '该场景下已有正文。删除标题后会解除标题的场景关联，这些正文会并入上一场。',
          ok: '删除标题',
        },
        this.revision,
      ))
    ) {
      return;
    }
    this.apply(result);
  }

  /** Changes the kind of a block; a scene heading that stops being one asks first when it has text. */
  async changeKind(uid: string, kind: BlockKind): Promise<void> {
    const index = this.blocks.findIndex((block) => block.uid === uid);
    const block = this.blocks[index];
    if (!block || block.kind === kind || this.readOnlyGuard()) return;
    if (
      block.kind === 'heading' &&
      block.sceneId &&
      kind !== 'heading' &&
      groupHasBody(this.blocks, index) &&
      !(await this.confirmed(
        {
          title: '改变这个场景标题的类型？',
          body: '此标题关联着大纲中的一个场景。改成其他类型后会解除标题的场景关联，其下的正文不会被删除，但会并入上一场。',
          ok: '继续改变',
        },
        this.revision,
      ))
    ) {
      this.callbacks.onCurrentKind(block.kind);
      return;
    }
    const caret = this.currentSelection()?.focus ?? { uid, offset: block.text.length };
    this.applyBlocks(ops.retype(this.blocks, uid, kind), caret);
    this.focus();
    if (kind === 'heading') {
      const el = findBlockElement(this.sheet, uid);
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }
  }

  private async runOp(op: EditOp, selection: Selection): Promise<void> {
    const uid = selection.focus.uid;
    const index = this.blocks.findIndex((block) => block.uid === uid);
    const block = this.blocks[index];
    if (!block) return;
    switch (op) {
      case 'new': {
        const result = ops.replaceSelection(this.blocks, selection, '\n');
        if (result) this.apply(result);
        break;
      }
      case 'next':
      case 'prev':
        await this.changeKind(uid, cycleKind(block.kind, op === 'next' ? 1 : -1));
        break;
      case 'up':
      case 'down': {
        const moved = ops.move(this.blocks, uid, op === 'up' ? -1 : 1);
        if (moved) this.applyBlocks(moved, selection.focus);
        break;
      }
      case 'dup': {
        const result = ops.duplicate(this.blocks, uid);
        if (result) this.apply(result);
        break;
      }
      case 'del':
        await this.deleteBlock(block, index);
        break;
      case 'undo':
        this.undo();
        break;
      case 'redo':
        this.redo();
        break;
      case 'find':
        break;
    }
  }

  private async deleteBlock(block: SheetBlock, index: number): Promise<void> {
    const result = ops.removeBlock(this.blocks, block.uid);
    if (!result) return;
    if (
      block.kind === 'heading' &&
      block.sceneId &&
      groupHasBody(this.blocks, index) &&
      !(await this.confirmed(
        {
          title: '删除这个场景标题？',
          body: '该场景下已有正文。删除标题后会解除标题的场景关联，这些正文会并入上一场。',
          ok: '删除标题',
        },
        this.revision,
      ))
    ) {
      return;
    }
    this.apply(result);
  }

  // ---- history ---------------------------------------------------------------------------

  undo(): void {
    if (this.readOnlyGuard()) return;
    this.restore(this.history.undo());
  }

  redo(): void {
    if (this.readOnlyGuard()) return;
    this.restore(this.history.redo());
  }

  private restore(snapshot: Snapshot | null): void {
    if (!snapshot) return;
    this.blocks = [...snapshot.blocks];
    this.revision += 1;
    this.draw(snapshot.caret ?? undefined);
    this.emitHistory();
    this.callbacks.onChange(this.blocks, 'structure');
    this.reportSelection();
  }

  // ---- clipboard and other input ---------------------------------------------------------

  private onPaste(event: ClipboardEvent): void {
    event.preventDefault();
    if (this.readOnlyGuard()) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const selection = this.currentSelection();
    if (!selection || text === '') return;
    const result = ops.replaceSelection(this.blocks, selection, text);
    if (result) this.apply(result);
  }

  private onCut(event: ClipboardEvent): void {
    const selection = this.currentSelection();
    if (!selection || !ops.hasRange(selection)) return;
    event.preventDefault();
    if (this.readOnlyGuard()) return;
    event.clipboardData?.setData(
      'text/plain',
      this.sheet.ownerDocument.getSelection()?.toString() ?? '',
    );
    void this.deleteSelected(selection);
  }

  private onBeforeInput(event: InputEvent): void {
    // The browser's own undo / redo would act on a history that does not know the model.
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      if (event.inputType === 'historyUndo') this.undo();
      else this.redo();
      return;
    }
  }

  // ---- view-only helpers, scenes ---------------------------------------------------------

  private onClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest('.od-aux button[data-action]');
    if (!(button instanceof HTMLElement)) return;
    event.preventDefault();
    this.callbacks.onAuxAction(button.dataset['action'] ?? '', button.dataset['value'] ?? '');
  }

  /** Writes a heading for the scene at its placeholder (or reuses an empty script's heading). */
  startScene(sceneId: string, headingText: string, order: readonly string[] = []): boolean {
    if (this.readOnlyGuard()) return false;
    const found = this.blocks.some(
      (block) => block.kind === 'heading' && block.sceneId === sceneId,
    );
    if (found) {
      this.scrollToScene(sceneId);
      return true;
    }
    const items = this.callbacks.layout(this.blocks);
    const placeholder = items.find((item) => item.kind === 'ph' && item.sceneId === sceneId);
    const continuation = items.find((item) => item.kind === 'cont' && item.sceneId === sceneId);
    const after = order.slice(order.indexOf(sceneId) + 1);
    const nextHeading = this.blocks.findIndex(
      (block) =>
        block.kind === 'heading' &&
        after.includes(block.sceneId ?? this.callbacks.navigationScene?.(block.uid) ?? ''),
    );
    const before =
      placeholder?.kind === 'ph'
        ? placeholder.before
        : continuation?.kind === 'cont'
          ? continuation.before
          : nextHeading >= 0
            ? nextHeading
            : null;
    const result = ops.startScene(this.blocks, sceneId, headingText, before);
    this.focus();
    this.apply(result);
    const heading = this.blocks.find((block) => block.sceneId === sceneId);
    if (heading) this.scrollToBlock(heading.uid);
    this.callbacks.toast('已创建本场标题，可以直接开始写动作');
    return true;
  }

  /** Links a heading that has no scene to an outline scene. */
  bindHeading(uid: string, sceneId: string | null): void {
    if (this.readOnlyGuard()) return;
    this.applyBlocks(
      ops.bindHeading(this.blocks, uid, sceneId),
      this.currentSelection()?.focus ?? null,
    );
  }

  scrollToBlock(uid: string): void {
    const element = findBlockElement(this.sheet, uid);
    if (element) this.scrollTo(element);
  }

  scrollToScene(sceneId: string): void {
    const target = Array.from(this.sheet.children).find(
      (child) =>
        child.getAttribute('data-scene-id') === sceneId ||
        child.getAttribute('data-ph') === sceneId,
    );
    if (target instanceof HTMLElement) this.scrollTo(target);
    else this.callbacks.toast('这个场景已不在大纲中，或还没有对应位置');
  }

  private scrollTo(element: HTMLElement): void {
    this.quietUntil = Date.now() + 1100;
    const top =
      element.getBoundingClientRect().top -
      this.doc.getBoundingClientRect().top +
      this.doc.scrollTop -
      32;
    if (typeof this.doc.scrollTo === 'function') this.doc.scrollTo({ top, behavior: 'smooth' });
    element.classList.remove('od-flash');
    void element.offsetWidth;
    element.classList.add('od-flash');
    window.setTimeout(() => element.classList.remove('od-flash'), 1500);
    const id = this.navigationScene(element);
    this.lastScene = id;
    this.callbacks.onActiveScene(id);
  }

  private navigationScene(element: Element): string | null {
    return (
      this.callbacks.navigationScene?.(element.getAttribute('data-uid') ?? '') ??
      element.getAttribute('data-scene-id') ??
      element.getAttribute('data-ph')
    );
  }

  /** The scene being read: the last heading / placeholder above the reference line (the last visible one at the bottom). */
  private onScroll(): void {
    if (Date.now() < this.quietUntil) {
      this.quietUntil = Date.now() + 180;
      return;
    }
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      const items = Array.from(
        this.sheet.querySelectorAll('.blk[data-t="heading"], .od-ph[data-ph]'),
      );
      if (items.length === 0) return;
      const docRect = this.doc.getBoundingClientRect();
      const reference = docRect.top + 48;
      let pick = items[0];
      for (const item of items) {
        if (item.getBoundingClientRect().top <= reference) pick = item;
        else break;
      }
      const atBottom =
        this.doc.scrollTop > 0 &&
        this.doc.scrollTop + this.doc.clientHeight >= this.doc.scrollHeight - 2;
      if (atBottom) {
        const visible = items.filter((item) => {
          const rect = item.getBoundingClientRect();
          return rect.top < docRect.bottom - 24 && rect.bottom > docRect.top;
        });
        pick = visible.at(-1) ?? pick;
      }
      const id = pick ? this.navigationScene(pick) : null;
      if (id !== this.lastScene) {
        this.lastScene = id;
        this.callbacks.onActiveScene(id);
      }
    });
  }
}
