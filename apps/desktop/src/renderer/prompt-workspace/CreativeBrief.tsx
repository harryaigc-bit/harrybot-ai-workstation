import { useEffect, useRef, useState } from 'react';
import { materialsOf } from './materials';
import { insertMention, libraryReference, mentionTargets, typedAt } from './mention';
import { MentionPicker } from './MentionPicker';
import { usePrompt } from './PromptProvider';
import { LibraryReferenceDialog } from './LibraryReferenceDialog';

const BRIEF_DEBOUNCE_MS = 120;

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

  const [localText, setLocalText] = useState(briefText);
  const syncedTextRef = useRef(briefText);
  const localTextRef = useRef(localText);
  const debounceTimerRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const changeRef = useRef(change);
  draftRef.current = draft;
  changeRef.current = change;

  if (briefText !== syncedTextRef.current) {
    syncedTextRef.current = briefText;
    localTextRef.current = briefText;
    if (localText !== briefText) setLocalText(briefText);
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }

  const withDraftText = (targetDraft: NonNullable<typeof draft>, next: string): NonNullable<typeof draft> => ({
    ...targetDraft,
    input:
      targetDraft.input.kind === 'SCRIPT'
        ? { ...targetDraft.input, direction: next }
        : { kind: 'NATURAL_LANGUAGE', text: next },
  });

  const cancelDebounce = (): void => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const flushLocal = (explicitText?: string): void => {
    cancelDebounce();
    const targetDraft = draftRef.current;
    const next = explicitText ?? localTextRef.current;
    if (!targetDraft || next === syncedTextRef.current) return;
    syncedTextRef.current = next;
    changeRef.current(withDraftText(targetDraft, next));
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        const targetDraft = draftRef.current;
        const next = localTextRef.current;
        if (targetDraft && next !== syncedTextRef.current) {
          syncedTextRef.current = next;
          changeRef.current(withDraftText(targetDraft, next));
        }
      }
    };
  }, []);

  if (draft === null) return null;
  const readOnly = state.project?.readOnly === true;
  const withText = (next: string): typeof draft => withDraftText(draft, next);
  const scheduleText = (next: string): void => {
    localTextRef.current = next;
    setLocalText(next);
    cancelDebounce();
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      flushLocal(localTextRef.current);
    }, BRIEF_DEBOUNCE_MS);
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
  const switchToNaturalLanguage = (): void => {
    cancelDebounce();
    const currentText = localTextRef.current;
    syncedTextRef.current = currentText;
    const selection = { ...draft.selection };
    delete selection.scriptId;
    delete selection.sceneId;
    change({ ...draft, selection, input: { kind: 'NATURAL_LANGUAGE', text: currentText } });
  };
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
              onClick={switchToNaturalLanguage}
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
              onClick={switchToNaturalLanguage}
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
          value={localText}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onBlur={() => flushLocal()}
          onChange={(event) => {
            const value = event.target.value;
            const native = event.nativeEvent as InputEvent;
            const at = typedAt(
              native.data,
              composing.current || native.isComposing,
              value,
              event.target.selectionStart,
            );
            scheduleText(value);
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
            cancelDebounce();
            const inserted = insertMention(mentionMenu.value, mentionMenu.atIndex, target.text);
            syncedTextRef.current = inserted.text;
            localTextRef.current = inserted.text;
            setLocalText(inserted.text);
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
            cancelDebounce();
            const inserted = insertMention(referencing.value, referencing.atIndex, `@${hit.title}`);
            syncedTextRef.current = inserted.text;
            localTextRef.current = inserted.text;
            setLocalText(inserted.text);
            change(libraryReference(withText(inserted.text), { table: hit.table, id: hit.id }));
            setReferencing(null);
            placeCaret(inserted.caret);
          }}
        />
      )}
    </section>
  );
}
