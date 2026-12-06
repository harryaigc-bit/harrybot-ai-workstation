/**
 * World entries of one Work (世界规则 = RULE, 阵营 / 组织 = FACTION). Every write goes through the
 * Writing Desk save indicator; the service answers with the updated entry, which replaces the local
 * copy. Entries written by other sources (draft, imported) are shown as they are.
 */
import { useCallback, useEffect, useMemo } from 'react';
import type { WorldEntryDto } from '@hairuibo/ipc-contracts';
import { useWritingDesk } from '../WritingDeskProvider';
import { useLoaded } from './use-loaded';

export type EditableWorldKind = 'RULE' | 'FACTION' | 'SETTING';

export interface WorldPatch {
  readonly title?: string;
  readonly body?: string | null;
  readonly subtype?: string | null;
  readonly status?: 'DRAFT' | 'CANONICAL';
}

export interface WorldApi {
  readonly entries: readonly WorldEntryDto[];
  readonly settings: readonly WorldEntryDto[];
  readonly rules: readonly WorldEntryDto[];
  readonly factions: readonly WorldEntryDto[];
  readonly loaded: boolean;
  readonly error: string | null;
  readonly create: (
    kind: EditableWorldKind,
    title: string,
    fields?: Omit<WorldPatch, 'title'>,
  ) => Promise<WorldEntryDto>;
  readonly update: (
    entryId: string,
    patch: WorldPatch,
    expectedRevision?: string,
  ) => Promise<WorldEntryDto>;
  readonly remove: (entryId: string) => Promise<void>;
  readonly addMember: (entryId: string, characterId: string) => Promise<WorldEntryDto>;
  readonly removeMember: (linkId: string) => Promise<WorldEntryDto>;
}

export function useWorld(storyId: string): WorldApi {
  const { projectId, trackSave } = useWritingDesk();
  const { data, error, setData, reload } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listWritingWorld({ projectId, storyId });
    return response.records;
  }, `${projectId}:${storyId}`);

  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === projectId &&
          [
            'createWritingWorldEntry',
            'updateWritingWorldEntry',
            'deleteWritingWorldEntry',
            'addWritingWorldLink',
            'removeWritingWorldLink',
            'saveCreativeWork',
            'importGeminiReply',
          ].includes(change.action)
        )
          void reload();
      }),
    [projectId, reload],
  );

  const replace = useCallback(
    (entry: WorldEntryDto): WorldEntryDto => {
      setData((current) =>
        (current ?? []).map((candidate) => (candidate.id === entry.id ? entry : candidate)),
      );
      return entry;
    },
    [setData],
  );

  const create = useCallback(
    async (
      kind: EditableWorldKind,
      title: string,
      fields: Omit<WorldPatch, 'title'> = {},
    ): Promise<WorldEntryDto> => {
      const entry = await trackSave(
        window.hairuiboAPI.createWritingWorldEntry({ projectId, storyId, kind, title, ...fields }),
      );
      setData((current) => [...(current ?? []), entry]);
      return entry;
    },
    [projectId, storyId, trackSave, setData],
  );

  const update = useCallback(
    async (entryId: string, patch: WorldPatch, expectedRevision?: string): Promise<WorldEntryDto> =>
      replace(
        await trackSave(
          window.hairuiboAPI.updateWritingWorldEntry({
            projectId,
            entryId,
            ...patch,
            ...(expectedRevision !== undefined ? { expectedRevision } : {}),
          }),
        ),
      ),
    [projectId, trackSave, replace],
  );

  const remove = useCallback(
    async (entryId: string): Promise<void> => {
      await trackSave(window.hairuiboAPI.deleteWritingWorldEntry({ projectId, entryId }));
      setData((current) => (current ?? []).filter((candidate) => candidate.id !== entryId));
    },
    [projectId, trackSave, setData],
  );

  const addMember = useCallback(
    async (entryId: string, characterId: string): Promise<WorldEntryDto> =>
      replace(
        await trackSave(
          window.hairuiboAPI.addWritingWorldLink({ projectId, entryId, characterId }),
        ),
      ),
    [projectId, trackSave, replace],
  );

  const removeMember = useCallback(
    async (linkId: string): Promise<WorldEntryDto> =>
      replace(await trackSave(window.hairuiboAPI.removeWritingWorldLink({ projectId, linkId }))),
    [projectId, trackSave, replace],
  );

  return useMemo(() => {
    const entries = data ?? [];
    return {
      entries,
      settings: entries.filter((entry) => entry.kind === 'SETTING'),
      rules: entries.filter((entry) => entry.kind === 'RULE'),
      factions: entries.filter((entry) => entry.kind === 'FACTION'),
      loaded: data !== null,
      error,
      create,
      update,
      remove,
      addMember,
      removeMember,
    };
  }, [data, error, create, update, remove, addMember, removeMember]);
}
