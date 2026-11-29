/** Active script scenes of the current work, in script order (shared by the look cards and the script look track). */
import { useEffect, useState } from 'react';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import type { CharacterLookScene } from '@hairuibo/shared-types';
import { describeIpcError } from '../shell/ipc-error';
import { useCharacters } from './CharactersProvider';

export type ScriptScene = CharacterLookScene & {
  title: string;
  /** Story scene node the heading belongs to (the 作品集 scene division id when linked). */
  sceneId: string | null;
  text: string;
};

export function useScriptScenes(
  enabled = true,
): { scenes: ScriptScene[]; loaded: boolean; error: string } {
  const c = useCharacters();
  const work = c.collection ? c.workOf(c.collection.id) : null;
  const [scenes, setScenes] = useState<ScriptScene[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setScenes([]);
    setLoaded(false);
    setError('');
    if (!enabled || !work) {
      setLoaded(true);
      return;
    }
    void window.hairuiboAPI
      .listScriptDocuments({ projectId: c.projectId, storyId: work.storyId })
      .then(async (result) => {
        const docs = await Promise.all(
          result.records
            .filter((item) => item.status === 'ACTIVE')
            .map((item) =>
              window.hairuiboAPI.getScriptDocument({ projectId: c.projectId, documentId: item.id }),
            ),
        );
        if (!live) return;
        setScenes(
          docs.flatMap((doc) =>
            promptScriptScenes(doc.blocks).map((scene) => ({
              scriptId: doc.document.id,
              headingBlockId: scene.headingBlockId,
              title: scene.title,
              sceneId: scene.sceneId,
              text: scene.text,
            })),
          ),
        );
        setLoaded(true);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(describeIpcError(e));
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [enabled, c.projectId, work?.storyId]);
  return { scenes, loaded, error };
}
