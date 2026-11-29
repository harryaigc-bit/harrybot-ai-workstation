/**
 * 创作需求: the one required input of a generation. Plain text; typing `@` offers the reference
 * images, characters, scenes and locations it may refer to, the user's own library items, and a search of
 * the reference library (see mention.ts). The brief is saved with the workspace a moment after the author
 * stops typing.
 *
 * The panel holds nothing but the brief: the 数据库命中 of the brief are shown next to 调用日志 (see
 * BriefLibraryHits.tsx).
 */
import { useRef, useState } from 'react';
import { materialsOf } from './materials';
import { insertMention, libraryReference, mentionTargets, typedAt } from './mention';
import { MentionPicker } from './MentionPicker';
import { usePrompt } from './PromptProvider';
import { LibraryReferenceDialog } from './LibraryReferenceDialog';

export function CreativeBrief({
  inComposer = false,
}: { readonly inComposer?: boolean } = {}): React.ReactElement | null {
  const { state, change } = usePrompt();
  const area = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const [mentionMenu, setMentionMenu] = useState<{
    atIndex: number;
    value: string;
    left: number;
    top: number;
    bottom: number;
  } | null>(null);
  const [referencing, setReferencing] = useState<{ atIndex: number; value: string } | null>(null);
  const draft = state.draft;
  const briefText =
    draft === null
      ? ''
      : draft.input.kind === 'SCRIPT'
        ? (draft.input.direction ?? '')
        : draft.input.text;

  if (draft === null) return null;
  const readOnly = state.project?.readOnly === true;

  const withText = (next: string): typeof draft => ({
    ...draft,
    input:
      draft.input.kind === 'SCRIPT'
        ? { ...draft.input, direction: next }
        : { kind: 'NATURAL_LANGUAGE', text: next },
  });
  const setText = (next: string): void => {
    change(withText(next));
  };
  const placeCaret = (caret: number): void => {
    window.requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(caret, caret);
    });
  };

  const openMentions = (atIndex: number, value: string): void => {
    const element = area.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    setMentionMenu({
      atIndex,
      value,
      left: Math.round(rect.left + 12),
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
    });
  };
  const allMentionTargets = mentionMenu
    ? mentionTargets(draft, materialsOf(draft, 'image').length, state.sources)
    : [];

  return (
    <section
      className={inComposer ? 'grok-brief-area' : 'panel'}
      data-od-id="creative-brief"
      aria-label="创作需求"
    >
      {inComposer ? (
        draft.input.kind === 'SCRIPT' && (
          <div className="grok-brief-meta">
            <button
              type="button"
              className="btn btn-secondary sm brief-source-switch"
              disabled={state.busy || readOnly}
              onClick={() => {
                const selection = { ...draft.selection };
                delete selection.scriptId;
                delete selection.sceneId;
                change({ ...draft, selection, input: { kind: 'NATURAL_LANGUAGE', text: briefText } });
              }}
            >
              切回文字创作
            </button>
          </div>
        )
      ) : (
        <div className="panel-h">
          <h2>创作需求</h2>
          {draft.input.kind === 'SCRIPT' ? (
            <button
              type="button"
              className="btn btn-secondary brief-source-switch"
              disabled={state.busy || readOnly}
              onClick={() => {
                const selection = { ...draft.selection };
                delete selection.scriptId;
                delete selection.sceneId;
                change({ ...draft, selection, input: { kind: 'NATURAL_LANGUAGE', text: briefText } });
              }}
            >
              切回文字创作
            </button>
          ) : (
            <span className="muted" style={{ fontSize: 12.5 }}>
              支持口语描述，数据库命中会自动引用
            </span>
          )}
        </div>
      )}
      <div
        className="mwrap"
        style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}
      >
        <textarea
          ref={area}
          className="textarea"
          id="brief"
          placeholder={
            draft.input.kind === 'SCRIPT'
              ? '补充本场的创作要求（可选）'
              : '请输入创作需求，可使用 @ 引用角色、场景、道具、服装、参考图片或资料库条目'
          }
          aria-label="创作需求"
          spellCheck={false}
          readOnly={readOnly}
          title={readOnly ? '当前项目以只读方式打开，不能修改。' : undefined}
          value={briefText}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onChange={(event) => {
            const value = event.target.value;
            const native = event.nativeEvent as InputEvent;
            const at = typedAt(
              native.data,
              composing.current || native.isComposing,
              value,
              event.target.selectionStart,
            );
            setText(value);
            if (at !== null) openMentions(at, value);
          }}
        />
      </div>
      {mentionMenu && (
        <MentionPicker
          key={mentionMenu.atIndex}
          anchor={{ left: mentionMenu.left, top: mentionMenu.top, bottom: mentionMenu.bottom }}
          targets={allMentionTargets}
          onSelect={(target) => {
            const inserted = insertMention(mentionMenu.value, mentionMenu.atIndex, target.text);
            change(target.apply(withText(inserted.text)));
            setMentionMenu(null);
            placeCaret(inserted.caret);
          }}
          onOpenLibrary={() => {
            setReferencing({ atIndex: mentionMenu.atIndex, value: mentionMenu.value });
            setMentionMenu(null);
          }}
          onClose={() => {
            const caret = mentionMenu.atIndex + 1;
            setMentionMenu(null);
            placeCaret(caret);
          }}
        />
      )}
      {referencing && (
        <LibraryReferenceDialog
          onClose={() => setReferencing(null)}
          onPick={(hit) => {
            const inserted = insertMention(referencing.value, referencing.atIndex, `@${hit.title}`);
            change(libraryReference(withText(inserted.text), { table: hit.table, id: hit.id }));
            setReferencing(null);
            placeCaret(inserted.caret);
          }}
        />
      )}
    </section>
  );
}
