import type { PortfolioLoadView } from '@hairuibo/ipc-contracts';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import { parseSceneOrdinal, type PromptScriptScene } from '@hairuibo/prompt-domain';

export type PortfolioDivisionUnit = PortfolioProductionState['divisions'][number];

/** Maps one script scene to its corresponding active scene/episode unit in Portfolio. */
export function matchScriptSceneToPortfolioUnit(
  scene: PromptScriptScene | undefined,
  storyId: string,
  portfolio: PortfolioLoadView | null,
): PortfolioDivisionUnit | undefined {
  const units =
    portfolio?.production?.state.divisions.filter(
      (unit) =>
        unit.workId === storyId &&
        !unit.detachedAt &&
        (unit.kind === 'SCENE' || unit.kind === 'EPISODE'),
    ) ?? [];
  if (!scene || units.length === 0) return undefined;
  if (scene.sceneId) {
    const direct = units.find((unit) => unit.id === scene.sceneId);
    if (direct) return direct;
  }
  const divTitles = new Map(
    (portfolio?.sources.divisions ?? []).map((div) => [div.id, div.title]),
  );
  if (scene.sceneNumber !== null) {
    const byOrdinal = units.find(
      (unit) => parseSceneOrdinal(divTitles.get(unit.id) ?? '') === scene.sceneNumber,
    );
    if (byOrdinal) return byOrdinal;
  }
  const baseTitle = scene.title.split(/[（(]/)[0]?.trim() ?? '';
  if (baseTitle) {
    return units.find((unit) => {
      const candidate = divTitles.get(unit.id) ?? '';
      return candidate !== '' && (baseTitle.includes(candidate) || candidate.includes(baseTitle));
    });
  }
  return undefined;
}
