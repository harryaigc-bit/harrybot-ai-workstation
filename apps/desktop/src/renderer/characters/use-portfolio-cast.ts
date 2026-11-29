/**
 * Read-only view of the 作品集 production for one character: per scene division, the ordered segments and
 * the look (stateId) the character's binding uses in each segment. Nothing is written here.
 */
import { useEffect, useState } from 'react';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';

export interface CastSegment {
  segmentId: string;
  order: number;
  seconds: number;
  /** The character is bound to this segment. */
  bound: boolean;
  /** stateId chosen on the segment binding itself (a segment-level look), if any. */
  stateId: string | null;
}
export interface CastDivision {
  id: string;
  title: string;
  segments: CastSegment[];
}

export function usePortfolioCast(
  projectId: string,
  workId: string | null,
  characterId: string | null,
): { divisions: CastDivision[]; loaded: boolean } {
  const [divisions, setDivisions] = useState<CastDivision[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    setDivisions([]);
    setLoaded(false);
    if (!workId || !characterId) {
      setLoaded(true);
      return;
    }
    void (async () => {
      try {
        const project = await window.hairuiboAPI.getCurrentProjectContext();
        if (!project || project.projectId !== projectId) return;
        const view = await window.hairuiboAPI.portfolio.LOAD({
          projectId,
          sessionId: project.sessionId,
          revision: 0,
          requestId: crypto.randomUUID(),
        });
        const state: PortfolioProductionState | undefined = view.production?.state;
        if (!live || !state) return;
        const titles = new Map(view.sources.divisions.map((item) => [item.id, item.title]));
        setDivisions(
          state.divisions
            .filter((unit) => unit.workId === workId && unit.kind === 'SCENE' && !unit.detachedAt)
            .map((unit) => ({
              id: unit.id,
              title: titles.get(unit.id) ?? '',
              segments: state.segments
                .filter((part) => part.actOrEpisodeId === unit.id && part.state === 'ACTIVE')
                .sort((a, b) => a.order - b.order)
                .map((part) => {
                  const binding = state.characterBindings.find(
                    (item) =>
                      item.segmentId === part.id &&
                      item.characterId === characterId &&
                      item.state !== 'ARCHIVED',
                  );
                  return {
                    segmentId: part.id,
                    order: part.order,
                    seconds: part.durationSeconds,
                    bound: Boolean(binding),
                    stateId: binding?.stateId ?? null,
                  };
                }),
            })),
        );
      } catch {
        // The production overlay is optional: the script track still shows the scene looks.
      } finally {
        if (live) setLoaded(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [projectId, workId, characterId]);
  return { divisions, loaded };
}
