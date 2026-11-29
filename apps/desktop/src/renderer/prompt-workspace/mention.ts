/**
 * `@` references in the creative brief. Typing `@` offers what the brief may refer to: the reference
 * images (`@图片N`, by their current order), the project's characters, scenes and locations, and the
 * user's own expressions, action sequences, dialogue cases and idioms. Choosing one also selects it as a
 * fact of the request, so the text and the selection never disagree. Entries of the reference library are
 * referenced through its search (see CreativeBrief / libraryReference). The brief stays plain text.
 */
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';

export interface MentionTarget {
  readonly group:
    | '参考图片'
    | '角色'
    | '场景'
    | '地点'
    | '场景库'
    | '道具'
    | '服装'
    | '表情'
    | '动作'
    | '对话'
    | '俗语';
  readonly label: string;
  /** The text that replaces the typed `@`. */
  readonly text: string;
  readonly apply: (draft: PromptWorkspaceDraft) => PromptWorkspaceDraft;
}

type Option = { readonly id: string; readonly label: string };
type WorkEntryOption = Option & { readonly libraryKey: 'SCENE' | 'PROP' | 'COSTUME' };
interface Sources {
  readonly characters: readonly Option[];
  readonly scenes: readonly Option[];
  readonly locations: readonly Option[];
  readonly workEntries?: readonly WorkEntryOption[];
  readonly expressions?: readonly Option[];
  readonly actionSequences?: readonly Option[];
  readonly dialogueCases?: readonly Option[];
  readonly idioms?: readonly Option[];
}

type IdList = 'expressionIds' | 'actionSequenceIds' | 'dialogueCaseIds' | 'idiomEntryIds';

/** Adds an id to one of the selection's id lists (once). */
function selectId(draft: PromptWorkspaceDraft, list: IdList, id: string): PromptWorkspaceDraft {
  const current = draft.selection[list] ?? [];
  return current.includes(id)
    ? draft
    : { ...draft, selection: { ...draft.selection, [list]: [...current, id] } };
}

/** A reference library entry referenced with `@`: added to the selection's library references (once). */
export function libraryReference(
  draft: PromptWorkspaceDraft,
  ref: { readonly table: string; readonly id: number },
): PromptWorkspaceDraft {
  const current = draft.selection.libraryRefs ?? [];
  return current.some((item) => item.table === ref.table && item.id === ref.id)
    ? draft
    : {
        ...draft,
        selection: {
          ...draft.selection,
          libraryRefs: [...current, { table: ref.table, id: ref.id }],
        },
      };
}

const keep = (draft: PromptWorkspaceDraft): PromptWorkspaceDraft => draft;

/** Everything the brief can refer to right now. */
export function mentionTargets(
  draft: PromptWorkspaceDraft,
  imageCount: number,
  sources: Sources | null,
): readonly MentionTarget[] {
  const targets: MentionTarget[] = [];
  for (let index = 1; index <= imageCount; index += 1) {
    targets.push({ group: '参考图片', label: `图片${index}`, text: `@图片${index}`, apply: keep });
  }
  for (const character of sources?.characters ?? []) {
    targets.push({
      group: '角色',
      label: character.label,
      text: `@${character.label}`,
      apply: (current) =>
        current.selection.characters.some((item) => item.characterId === character.id)
          ? current
          : {
              ...current,
              selection: {
                ...current.selection,
                characters: [...current.selection.characters, { characterId: character.id }],
              },
            },
    });
  }
  for (const scene of sources?.scenes ?? []) {
    targets.push({
      group: '场景',
      label: scene.label,
      text: `@${scene.label}`,
      apply: (current) => ({ ...current, selection: { ...current.selection, sceneId: scene.id } }),
    });
  }
  for (const location of sources?.locations ?? []) {
    targets.push({
      group: '地点',
      label: location.label,
      text: `@${location.label}`,
      apply: (current) => ({
        ...current,
        selection: { ...current.selection, locationId: location.id },
      }),
    });
  }
  const workGroupLabel = (libraryKey: WorkEntryOption['libraryKey']): MentionTarget['group'] => {
    if (libraryKey === 'SCENE') return '场景库';
    if (libraryKey === 'PROP') return '道具';
    return '服装';
  };
  for (const entry of sources?.workEntries ?? []) {
    targets.push({
      group: workGroupLabel(entry.libraryKey),
      label: entry.label,
      text: `@${entry.label}`,
      apply: keep,
    });
  }
  const own: readonly [MentionTarget['group'], readonly Option[] | undefined, IdList][] = [
    ['表情', sources?.expressions, 'expressionIds'],
    ['动作', sources?.actionSequences, 'actionSequenceIds'],
    ['对话', sources?.dialogueCases, 'dialogueCaseIds'],
    ['俗语', sources?.idioms, 'idiomEntryIds'],
  ];
  for (const [group, options, list] of own)
    for (const option of options ?? [])
      targets.push({
        group,
        label: option.label,
        text: `@${option.label}`,
        apply: (current) => selectId(current, list, option.id),
      });
  void draft;
  return targets;
}

/** Ensures later categories (scenes, props, costumes, library items) remain visible even with many characters. */
export function selectBalancedMentionTargets(
  targets: readonly MentionTarget[],
  maxTotal = 36,
  perGroupQuota = 6,
): readonly MentionTarget[] {
  if (targets.length <= maxTotal) return targets;
  const selectedIndices = new Set<number>();
  const groupCounts = new Map<MentionTarget['group'], number>();
  for (let i = 0; i < targets.length && selectedIndices.size < maxTotal; i += 1) {
    const target = targets[i];
    if (!target) continue;
    const count = groupCounts.get(target.group) ?? 0;
    if (count < perGroupQuota) {
      selectedIndices.add(i);
      groupCounts.set(target.group, count + 1);
    }
  }
  for (let i = 0; i < targets.length && selectedIndices.size < maxTotal; i += 1) {
    selectedIndices.add(i);
  }
  return targets.filter((_, index) => selectedIndices.has(index));
}

/** Whether the input event just typed an `@` (not during IME composition) and where. */
export function typedAt(
  data: string | null,
  composing: boolean,
  text: string,
  caret: number,
): number | null {
  if (composing || data !== '@') return null;
  return text[caret - 1] === '@' ? caret - 1 : null;
}

/** Puts the mention text where the `@` was typed, followed by a space; returns the text and the new caret. */
export function insertMention(
  text: string,
  atIndex: number,
  mention: string,
): { readonly text: string; readonly caret: number } {
  const next = `${text.slice(0, atIndex)}${mention} ${text.slice(atIndex + 1)}`;
  return { text: next, caret: atIndex + mention.length + 1 };
}

/** The `@图片N` the final prompt uses and the asset each one is (for the line under the final prompt). */
export function legend(text: string, imageNames: readonly string[]): readonly string[] {
  const seen = new Set<number>();
  for (const match of text.matchAll(/@图片(\d+)/gu)) seen.add(Number(match[1]));
  return [...seen]
    .sort((a, b) => a - b)
    .flatMap((number) => {
      const name = imageNames[number - 1];
      return name === undefined ? [] : [`@图片${number} → ${name}`];
    });
}
