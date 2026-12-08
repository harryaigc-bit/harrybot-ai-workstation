import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import type { RoleMemory } from './materials';
import type { PromptPlatform } from './prompt-model';
import { PLATFORMS } from './prompt-model';
export interface PlatformSlice {
  readonly input: PromptWorkspaceDraft['input'];
  readonly controls: PromptWorkspaceDraft['controls'];
  readonly selection: PromptWorkspaceDraft['selection'];
  readonly assetSelections: PromptWorkspaceDraft['assetSelections'];
  readonly materialPlacements: PromptWorkspaceDraft['materialPlacements'];
  readonly generationMode: PromptWorkspaceDraft['configuration']['generationMode'];
  readonly outputLanguages?: PromptWorkspaceDraft['configuration']['outputLanguages'];
  readonly roles: RoleMemory;
  readonly tab: 'final' | 'dims' | 'arc';
}
export type PlatformMemory = Partial<Record<PromptPlatform, PlatformSlice>>;
const keyOf = (projectId: string): string => `hairuibo.prompts.platformMemory.${projectId}`;
export function sliceOf(
  draft: PromptWorkspaceDraft,
  roles: RoleMemory,
  tab: PlatformSlice['tab'],
): PlatformSlice {
  return {
    input: draft.input,
    controls: draft.controls,
    selection: draft.selection,
    assetSelections: draft.assetSelections,
    materialPlacements: draft.materialPlacements,
    generationMode: draft.configuration.generationMode,
    ...(draft.configuration.outputLanguages
      ? { outputLanguages: draft.configuration.outputLanguages }
      : {}),
    roles,
    tab,
  };
}
export function emptySlice(mode: PlatformSlice['generationMode'] = 't2v'): PlatformSlice {
  return {
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    assetSelections: [],
    materialPlacements: [],
    generationMode: mode,
    roles: {},
    tab: 'final',
  };
}
export function draftFor(
  draft: PromptWorkspaceDraft,
  platform: PromptPlatform,
  slice: PlatformSlice,
): PromptWorkspaceDraft {
  const configuration = {
    ...draft.configuration,
    creativeProfile: platform,
    generationMode: slice.generationMode,
  };
  delete configuration.outputLanguages;
  if (slice.outputLanguages) configuration.outputLanguages = structuredClone(slice.outputLanguages);
  return {
    ...draft,
    configuration,
    input: slice.input,
    controls: slice.controls,
    selection: slice.selection,
    assetSelections: slice.assetSelections,
    materialPlacements: slice.materialPlacements,
  };
}
export function readMemory(projectId: string): PlatformMemory {
  try {
    const raw = window.localStorage.getItem(keyOf(projectId));
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const record = parsed as Record<string, unknown>;
    const memory: Partial<Record<PromptPlatform, PlatformSlice>> = {};
    for (const platform of Object.keys(PLATFORMS) as PromptPlatform[]) {
      const slice = record[platform];
      if (typeof slice === 'object' && slice !== null && 'input' in slice && 'selection' in slice) {
        memory[platform] = slice as PlatformSlice;
      }
    }
    return memory;
  } catch {
    return {};
  }
}
export function writeMemory(projectId: string, memory: PlatformMemory): void {
  try {
    window.localStorage.setItem(keyOf(projectId), JSON.stringify(memory));
  } catch {
    // Remembering the other platform's work is a convenience; the project draft is saved regardless.
  }
}
