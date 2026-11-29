/**
 * The editable sheet of the 剧本 tab. Owns the DOM node and the `SheetController`; everything else
 * (toolbar, navigator, saving) talks to it through the handle. The sheet is rendered once: React
 * never re-renders its children, the controller draws them.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { scriptShortcuts } from '../../shared/script-shortcuts';
import { SheetController } from './sheet-controller';
import type { ConfirmSpec } from './sheet-controller';
import type { SheetBlock } from './sheet-model';
import type { BlockKind } from './script-kinds';

export interface ScriptEditorHandle {
  readonly load: (blocks: SheetBlock[]) => void;
  readonly getBlocks: () => SheetBlock[];
  readonly changeKind: (kind: BlockKind) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly startScene: (sceneId: string, headingText: string) => boolean;
  readonly bindHeading: (uid: string, sceneId: string | null) => void;
  readonly scrollToScene: (sceneId: string) => void;
  readonly scrollToBlock: (uid: string) => void;
  readonly refreshAux: () => void;
  readonly replaceText: (query: string, replacement: string) => number;
  readonly focus: () => void;
}

export interface ScriptEditorProps {
  readonly navigationScene?: (uid: string) => string | null;
  readonly sceneOrder?: readonly string[];
  readonly readOnly: boolean;
  readonly onChange: (blocks: SheetBlock[], change: 'text' | 'structure') => void;
  readonly onCurrentKind: (kind: BlockKind | null) => void;
  readonly onActiveScene: (sceneId: string | null) => void;
  readonly onHistory: (canUndo: boolean, canRedo: boolean) => void;
  readonly onFind: () => void;
  readonly onBlur: () => void;
  readonly confirm: (spec: ConfirmSpec) => Promise<boolean>;
  readonly toast: (message: string) => void;
}

export const ScriptEditor = forwardRef<ScriptEditorHandle, ScriptEditorProps>(
  function ScriptEditor(props, ref) {
    const sheetRef = useRef<HTMLDivElement>(null);
    const docRef = useRef<HTMLDivElement>(null);
    const controllerRef = useRef<SheetController | null>(null);
    const latest = useRef(props);
    latest.current = props;

    useEffect(() => {
      const sheet = sheetRef.current;
      const doc = docRef.current;
      if (!sheet || !doc) return undefined;
      const controller = new SheetController(sheet, doc, {
        onChange: (blocks, change) => latest.current.onChange(blocks, change),
        onCurrentKind: (kind) => latest.current.onCurrentKind(kind),
        onActiveScene: (id) => latest.current.onActiveScene(id),
        navigationScene: (uid) => latest.current.navigationScene?.(uid) ?? null,
        onHistory: (canUndo, canRedo) => latest.current.onHistory(canUndo, canRedo),
        onAuxAction: () => undefined,
        onFind: () => latest.current.onFind(),
        confirm: (spec) => latest.current.confirm(spec),
        toast: (message) => latest.current.toast(message),
        elementFor: (event) => scriptShortcuts.elementFor(event),
        layout: () => [],
      });
      controller.setReadOnly(latest.current.readOnly);
      controllerRef.current = controller;
      const onBlur = (): void => latest.current.onBlur();
      sheet.addEventListener('focusout', onBlur);
      return () => {
        sheet.removeEventListener('focusout', onBlur);
        controller.destroy();
        controllerRef.current = null;
      };
    }, []);

    useEffect(() => {
      controllerRef.current?.setReadOnly(props.readOnly);
    }, [props.readOnly]);

    useImperativeHandle(
      ref,
      () => ({
        load: (blocks) => controllerRef.current?.load(blocks),
        getBlocks: () => controllerRef.current?.getBlocks() ?? [],
        changeKind: (kind) => {
          const controller = controllerRef.current;
          const uid = controller?.currentUid();
          if (controller && uid) void controller.changeKind(uid, kind);
        },
        undo: () => controllerRef.current?.undo(),
        redo: () => controllerRef.current?.redo(),
        startScene: (sceneId, text) =>
          controllerRef.current?.startScene(sceneId, text, latest.current.sceneOrder) ?? false,
        bindHeading: (uid, sceneId) => controllerRef.current?.bindHeading(uid, sceneId),
        scrollToScene: (sceneId) => controllerRef.current?.scrollToScene(sceneId),
        scrollToBlock: (uid) => controllerRef.current?.scrollToBlock(uid),
        refreshAux: () => controllerRef.current?.refreshAux(true),
        replaceText: (query, replacement) =>
          controllerRef.current?.replaceText(query, replacement) ?? 0,
        focus: () => controllerRef.current?.focus(),
      }),
      [],
    );

    return (
      <div className="doc" id="doc" ref={docRef}>
        <div
          className="sheet"
          id="sheet"
          ref={sheetRef}
          spellCheck={false}
          data-od-id="script-editor"
          role="textbox"
          aria-multiline="true"
          aria-label="剧本"
        />
      </div>
    );
  },
);
