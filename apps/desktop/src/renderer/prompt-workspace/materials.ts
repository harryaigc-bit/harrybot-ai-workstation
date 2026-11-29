/**
 * Reference materials of the 提示词 page as operations on the workspace draft. A material is a project
 * Asset the author picked; its membership and order live in `selection.assets` / `assetSelections`,
 * what it does in the current generation mode in `materialPlacements`. The role an author gave a
 * material in each mode is remembered beside the draft (`RoleMemory`, by asset id, never by display
 * number), so switching modes does not lose it and switching back restores it.
 */
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import type { PromptAssetSelection, PromptMaterialPlacement } from '@hairuibo/prompt-domain';
import { capOf, defaultSlot, MAX_MATERIALS, reasonOf, rolesOf } from './prompt-model';
import type { GenerationMode, MaterialKind } from './prompt-model';

export type RoleMemory = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface SourceAsset {
  readonly id: string;
  readonly label: string;
  readonly mimeType: string;
}

export interface Material {
  readonly id: string;
  readonly kind: MaterialKind;
}

export function kindOfMime(mimeType: string): MaterialKind | null {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  return null;
}

/** The materials of one kind in the author's order. */
export function materialsOf(draft: PromptWorkspaceDraft, kind: MaterialKind): readonly Material[] {
  return draft.assetSelections
    .filter((item) => item.owner === 'asset' && item.type === kind)
    .map((item) => ({ id: item.id, kind }));
}

export function roleKeyOf(
  memory: RoleMemory,
  id: string,
  kind: MaterialKind,
  mode: GenerationMode,
): string | null {
  const key = memory[id]?.[mode];
  return key !== undefined && rolesOf(kind, mode).some((item) => item.key === key) ? key : null;
}

/** Roles the material holds in modes other than the current one (shown as "当前模式不使用"). */
export function otherRoles(
  memory: RoleMemory,
  id: string,
  kind: MaterialKind,
  mode: GenerationMode,
): readonly { readonly mode: GenerationMode; readonly label: string }[] {
  return (Object.keys(memory[id] ?? {}) as GenerationMode[])
    .filter((other) => other !== mode)
    .flatMap((other) => {
      const key = memory[id]?.[other];
      const found = rolesOf(kind, other).find((item) => item.key === key);
      return found ? [{ mode: other, label: found.label }] : [];
    });
}

/** Rebuilds the placements of every material for a mode (an asset of a kind the mode does not take is not placed). */
export function placementsFor(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  mode: GenerationMode,
): PromptMaterialPlacement[] {
  const placements: PromptMaterialPlacement[] = [];
  for (const kind of ['image', 'video'] as const) {
    const cap = capOf(kind, mode);
    materialsOf(draft, kind)
      .slice(0, cap)
      .forEach((material) => {
        const roleKey = roleKeyOf(memory, material.id, kind, mode);
        const role = roleKey ? rolesOf(kind, mode).find((item) => item.key === roleKey) : undefined;
        const slot = role?.slot ?? defaultSlot(kind, mode);
        if (slot === null) return;
        placements.push({
          materialId: material.id,
          slot,
          ...(role?.referencePurpose ? { referencePurpose: role.referencePurpose } : {}),
          ...(role?.sourceVideoUsage ? { sourceVideoUsage: role.sourceVideoUsage } : {}),
        });
      });
  }
  return placements;
}

function withAssetList(
  draft: PromptWorkspaceDraft,
  assetSelections: PromptAssetSelection[],
  memory: RoleMemory,
  mode: GenerationMode,
): PromptWorkspaceDraft {
  const next: PromptWorkspaceDraft = {
    ...draft,
    assetSelections,
    selection: { ...draft.selection, assets: assetSelections.map((item) => item.id) },
    materialPlacements: [],
  };
  return { ...next, materialPlacements: placementsFor(next, memory, mode) };
}

export interface MaterialChange {
  readonly draft: PromptWorkspaceDraft;
  readonly memory: RoleMemory;
}

/** Adds a project asset as a reference material; `error` says why it cannot be added. */
export function addMaterial(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  mode: GenerationMode,
  asset: SourceAsset,
): MaterialChange | { readonly error: string } {
  const kind = kindOfMime(asset.mimeType);
  if (kind === null) return { error: '参考素材只支持图片和视频。' };
  const cap = capOf(kind, mode);
  if (cap === 0) return { error: reasonOf(mode, kind) };
  if (draft.assetSelections.some((item) => item.id === asset.id)) {
    return { error: '这个素材已经在参考素材里。' };
  }
  if (materialsOf(draft, kind).length >= cap) {
    return {
      error:
        cap < MAX_MATERIALS[kind]
          ? reasonOf(mode, kind)
          : kind === 'image'
            ? `参考图片最多${MAX_MATERIALS.image}张`
            : `参考视频最多${MAX_MATERIALS.video}个`,
    };
  }
  const selection: PromptAssetSelection = {
    owner: 'asset',
    id: asset.id,
    type: kind,
    role: { role: 'style-reference' },
    subjectBindings: draft.selection.characters.map((item) => item.characterId),
  };
  return {
    draft: withAssetList(draft, [...draft.assetSelections, selection], memory, mode),
    memory,
  };
}

export function removeMaterial(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  mode: GenerationMode,
  id: string,
): MaterialChange {
  const { [id]: _removed, ...rest } = memory;
  void _removed;
  return {
    draft: withAssetList(
      draft,
      draft.assetSelections.filter((item) => item.id !== id),
      rest,
      mode,
    ),
    memory: rest,
  };
}

/** Gives a material a role in the current mode; a unique role moves from the material that held it. */
export function setRole(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  mode: GenerationMode,
  id: string,
  roleKey: string | null,
): MaterialChange {
  const material = draft.assetSelections.find((item) => item.id === id);
  if (!material || (material.type !== 'image' && material.type !== 'video'))
    return { draft, memory };
  const kind: MaterialKind = material.type;
  const definition = roleKey ? rolesOf(kind, mode).find((item) => item.key === roleKey) : undefined;
  const next: Record<string, Record<string, string>> = {};
  for (const [assetId, modes] of Object.entries(memory)) next[assetId] = { ...modes };
  if (roleKey === null || definition === undefined) {
    delete next[id]?.[mode];
  } else {
    next[id] = { ...next[id], [mode]: roleKey };
    if (definition.unique) {
      for (const other of materialsOf(draft, kind)) {
        if (other.id !== id && next[other.id]?.[mode] === roleKey) delete next[other.id]?.[mode];
      }
    }
  }
  const memoryNext: RoleMemory = next;
  return {
    draft: withAssetList(draft, draft.assetSelections, memoryNext, mode),
    memory: memoryNext,
  };
}

/** Moves a material to another position among the materials of its kind (the roles stay with the asset). */
export function moveMaterial(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  mode: GenerationMode,
  id: string,
  toIndex: number,
): MaterialChange {
  const moving = draft.assetSelections.find((item) => item.id === id);
  if (!moving) return { draft, memory };
  const sameKind = draft.assetSelections.filter((item) => item.type === moving.type);
  const from = sameKind.findIndex((item) => item.id === id);
  const target = Math.max(0, Math.min(sameKind.length - 1, toIndex));
  if (from === target) return { draft, memory };
  const reordered = [...sameKind];
  reordered.splice(from, 1);
  reordered.splice(target, 0, moving);
  let cursor = 0;
  const merged = draft.assetSelections.map((item) =>
    item.type === moving.type ? (reordered[cursor++] ?? item) : item,
  );
  return { draft: withAssetList(draft, merged, memory, mode), memory };
}

// ---- Switching the generation mode -------------------------------------------------------------

export interface Incompatibility {
  readonly kind: MaterialKind;
  readonly cap: number;
  readonly count: number;
  /** Zero-based positions that would be dropped (the ones past the cap). */
  readonly drop: readonly number[];
}

/** What would not fit after switching to `to` (the first `cap` materials of a kind are kept). */
export function incompatibilities(
  draft: PromptWorkspaceDraft,
  to: GenerationMode,
): readonly Incompatibility[] {
  return (['image', 'video'] as const).flatMap((kind): Incompatibility[] => {
    const cap = capOf(kind, to);
    const count = materialsOf(draft, kind).length;
    if (count <= cap) return [];
    return [
      { kind, cap, count, drop: Array.from({ length: count - cap }, (_, index) => cap + index) },
    ];
  });
}

export function modeSwitchText(
  names: Readonly<Record<GenerationMode, string>>,
  to: GenerationMode,
  bad: readonly Incompatibility[],
): string {
  const noun = (item: Incompatibility): string => (item.kind === 'image' ? '参考图片' : '参考视频');
  const unit = (item: Incompatibility): string => (item.kind === 'image' ? '张' : '个');
  const parts = bad.map((item) =>
    item.cap > 0
      ? `超出的${item.count - item.cap}${unit(item)}${noun(item)}（仅保留前 ${item.cap} ${unit(item)}）`
      : noun(item),
  );
  return `切换到${names[to]}后，当前${parts.join('和')}将不再适用，将被清空${
    to === 'v2v' ? '，仅保留源视频输入' : ''
  }。是否清空并切换？`;
}

/** Removes the incompatible materials; `@图片N` references to them are dropped and the rest renumbered. */
export function dropIncompatible(
  draft: PromptWorkspaceDraft,
  memory: RoleMemory,
  to: GenerationMode,
  bad: readonly Incompatibility[],
): MaterialChange {
  let current = draft;
  let memoryNext = memory;
  for (const item of bad) {
    const ids = materialsOf(current, item.kind)
      .filter((_, index) => item.drop.includes(index))
      .map((material) => material.id);
    if (item.kind === 'image') {
      current = { ...current, input: rewriteInput(current.input, item.drop) };
    }
    for (const id of ids) {
      const removed = removeMaterial(current, memoryNext, to, id);
      current = removed.draft;
      memoryNext = removed.memory;
    }
  }
  return {
    draft: { ...current, materialPlacements: placementsFor(current, memoryNext, to) },
    memory: memoryNext,
  };
}

/** Applies `rewriteMentions` to the text of the brief, whichever kind of input it is. */
export function rewriteInput(
  input: PromptWorkspaceDraft['input'],
  dropped: readonly number[],
): PromptWorkspaceDraft['input'] {
  if (input.kind === 'SCRIPT') {
    return input.direction === undefined
      ? input
      : { ...input, direction: rewriteMentions(input.direction, dropped) };
  }
  return { ...input, text: rewriteMentions(input.text, dropped) };
}

/** `@图片N` after some images were removed: references to removed ones vanish, later ones move up. */
export function rewriteMentions(text: string, dropped: readonly number[]): string {
  return text
    .replace(/@图片(\d+)/gu, (_match, digits: string) => {
      const index = Number(digits) - 1;
      if (dropped.includes(index)) return '';
      return `@图片${index - dropped.filter((position) => position < index).length + 1}`;
    })
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/ +([，。,.；;！？!?、])/gu, '$1')
    .replace(/(^|\n)[ \t]+/gu, '$1')
    .replace(/[ \t]+(\n|$)/gu, '$1');
}
