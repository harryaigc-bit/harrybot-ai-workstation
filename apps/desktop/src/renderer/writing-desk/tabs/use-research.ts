/**
 * 资料: research notes of one Work. A file is an Asset of the project (imported through the main
 * process' own file dialog; the Renderer never sees a path) attached to a RESEARCH note; the
 * Asset itself is never changed or deleted from here.
 */
import { useCallback, useMemo } from 'react';
import type { WritingNoteDto } from '@hairuibo/ipc-contracts';
import { useWritingDesk } from '../WritingDeskProvider';
import { cardsOf } from './assets-model';
import type { AssetCard } from './assets-model';
import { useLoaded } from './use-loaded';

export type DuplicateChoice = 'SKIP' | 'KEEP_BOTH';

export interface DuplicateQuestion {
  readonly originalName: string;
  readonly existingAssetName: string;
}

export interface ResearchApi {
  readonly cards: readonly AssetCard[];
  readonly loaded: boolean;
  readonly error: string | null;
  /**
   * Opens the file dialog, imports the file and attaches it to a new research note.
   * `decide` answers the duplicate question (null = stop); resolves false when nothing was added.
   */
  readonly addFile: (
    decide: (question: DuplicateQuestion) => Promise<DuplicateChoice | null>,
  ) => Promise<boolean>;
  readonly remove: (card: AssetCard) => Promise<void>;
}

export function useResearch(storyId: string): ResearchApi {
  const { projectId, trackSave } = useWritingDesk();
  const { data, error, setData } = useLoaded(async () => {
    const response = await window.hairuiboAPI.listWritingNotes({
      projectId,
      storyId,
      kind: 'RESEARCH',
    });
    return response.records;
  }, `${projectId}:${storyId}`);

  const addFile = useCallback<ResearchApi['addFile']>(
    async (decide) => {
      const api = window.hairuiboAPI;
      let result = await api.importAsset({ projectId });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const choice = await decide({
          originalName: result.originalName,
          existingAssetName: result.duplicateInfo.existingAssetName,
        });
        if (choice === null) return false;
        result = await api.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: choice,
        });
      }
      if (result.status === 'CANCELLED' || result.status === 'DUPLICATE_DECISION_REQUIRED') {
        return false;
      }
      const assetId = result.assetId;
      const note = await trackSave(
        api.createWritingNote({ projectId, storyId, kind: 'RESEARCH', title: result.name }),
      );
      try {
        const attached: WritingNoteDto = await trackSave(
          api.attachWritingNoteAsset({ projectId, noteId: note.id, assetId, role: 'REFERENCE' }),
        );
        setData((current) => [...(current ?? []), attached]);
      } catch (failure) {
        // Do not leave an empty research note behind; the imported file stays in the project's assets.
        await api.deleteWritingNote({ projectId, noteId: note.id }).catch(() => undefined);
        throw failure;
      }
      return true;
    },
    [projectId, storyId, trackSave, setData],
  );

  const remove = useCallback(
    async (card: AssetCard): Promise<void> => {
      const api = window.hairuiboAPI;
      if (card.referenceId !== null && card.siblings > 1) {
        const updated = await trackSave(
          api.detachWritingNoteAsset({ projectId, referenceId: card.referenceId }),
        );
        setData((current) =>
          (current ?? []).map((note) => (note.id === updated.id ? updated : note)),
        );
        return;
      }
      await trackSave(api.deleteWritingNote({ projectId, noteId: card.noteId }));
      setData((current) => (current ?? []).filter((note) => note.id !== card.noteId));
    },
    [projectId, trackSave, setData],
  );

  const cards = useMemo(() => cardsOf(data ?? []), [data]);
  return useMemo(
    () => ({ cards, loaded: data !== null, error, addFile, remove }),
    [cards, data, error, addFile, remove],
  );
}
