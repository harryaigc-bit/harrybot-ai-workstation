import type Database from 'better-sqlite3';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type { StoryActImpact } from '@hairuibo/ipc-contracts';
import {
  PortfolioProductionRepository,
  PortfolioStructureSync,
  divisionContent,
} from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
type Db = Database.Database;
function count(db: Db, sql: string, ...params: unknown[]): number {
  try {
    const row = db.prepare(sql).get(...params) as { n: number } | undefined;
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}
const sceneIdsOfAct = `SELECT s.id FROM t_story_scene s
  JOIN t_story_sequence q ON q.id = s.sequence_id
  WHERE q.act_id = ? AND s.deleted_at IS NULL AND q.deleted_at IS NULL`;
export function readActImpact(db: Db, projectId: string, actId: string): StoryActImpact {
  const act = new StoryService(db).getAct(actId, projectId);
  const scenes = count(db, `SELECT COUNT(*) AS n FROM (${sceneIdsOfAct})`, actId);
  const beats = count(
    db,
    `SELECT COUNT(*) AS n FROM t_story_beat WHERE deleted_at IS NULL AND scene_id IN (${sceneIdsOfAct})`,
    actId,
  );
  const cast = count(
    db,
    `SELECT COUNT(*) AS n FROM t_scene_character_reference WHERE deleted_at IS NULL AND scene_id IN (${sceneIdsOfAct})`,
    actId,
  );
  const scriptScenes = count(
    db,
    `SELECT COUNT(DISTINCT scene_id) AS n FROM t_script_block WHERE scene_id IN (${sceneIdsOfAct})`,
    actId,
  );
  const scriptBlocks = count(
    db,
    `SELECT COUNT(*) AS n FROM t_script_block WHERE scene_id IN (${sceneIdsOfAct})`,
    actId,
  );
  const writingLinks =
    count(
      db,
      `SELECT COUNT(*) AS n FROM t_wd_event_link WHERE scene_id IN (${sceneIdsOfAct})`,
      actId,
    ) +
    count(db, `SELECT COUNT(*) AS n FROM t_wd_note WHERE scene_id IN (${sceneIdsOfAct})`, actId) +
    count(
      db,
      `SELECT COUNT(*) AS n FROM t_wd_arc_point WHERE scene_id IN (${sceneIdsOfAct})`,
      actId,
    );
  let inPortfolio = false;
  let content: Readonly<Record<string, number>> = {};
  try {
    const production = new PortfolioProductionRepository(db).load(projectId);
    const state = production?.state;
    if (state?.divisions.some((division) => division.id === actId)) {
      inPortfolio = true;
      const counts = { ...divisionContent(state, actId) };
      for (const scene of state.divisions.filter(
        (item) => item.parentActId === actId && !item.detachedAt,
      )) {
        for (const [key, value] of Object.entries(divisionContent(state, scene.id)))
          counts[key] = (counts[key] ?? 0) + value;
      }
      content = counts;
    }
  } catch {
    // unreadable production state: nothing is claimed about it
  }
  const portfolio = {
    inPortfolio,
    timelineCount: content['timelines'] ?? 0,
    segmentCount: content['segments'] ?? 0,
    bindingCount:
      (content['promptBindings'] ?? 0) +
      (content['characterBindings'] ?? 0) +
      (content['packageBindings'] ?? 0) +
      (content['shotPromptBindings'] ?? 0),
    shotCount: (content['shots'] ?? 0) + (content['generationSegments'] ?? 0),
    resultCount: content['results'] ?? 0,
  };
  const portfolioContent = Object.keys(content).length > 0;
  return {
    actId,
    title: act.title ?? '',
    sceneCount: scenes,
    beatCount: beats,
    castReferenceCount: cast,
    scriptSceneCount: scriptScenes,
    scriptBlockCount: scriptBlocks,
    writingLinkCount: writingLinks,
    portfolio,
    needsConfirmation: portfolioContent || cast > 0 || scriptBlocks > 0 || writingLinks > 0,
  };
}
export function assertActImpactConfirmed(
  db: Db,
  projectId: string,
  actId: string,
  acknowledged: boolean | undefined,
): void {
  const impact = readActImpact(db, projectId, actId);
  if (impact.needsConfirmation && acknowledged !== true)
    throw new HairuiboError(
      STORY_ERROR_CODES.ACT_IMPACT_UNCONFIRMED,
      'The act has dependent content in other libraries; the impact must be confirmed first.',
      { actId },
    );
}
export function assertWorkNotInPortfolio(db: Db, projectId: string, storyId: string): void {
  const held = ((): boolean => {
    try {
      return (
        new PortfolioProductionRepository(db)
          .load(projectId)
          ?.state.works.some((work) => work.id === storyId) === true
      );
    } catch {
      return false;
    }
  })();
  if (held)
    throw new HairuiboError(
      STORY_ERROR_CODES.WORK_IN_PORTFOLIO,
      'The work is held by the portfolio and cannot be deleted directly.',
      { storyId },
    );
}
export function deleteActKeepingHistory(
  db: Db,
  projectId: string,
  actId: string,
  acknowledged: boolean | undefined,
): void {
  assertActImpactConfirmed(db, projectId, actId, acknowledged);
  const stories = new StoryService(db);
  const title = stories.getAct(actId, projectId).title ?? '';
  db.transaction(() => {
    new PortfolioStructureSync(db).detach(projectId, actId, title);
    stories.deleteAct(actId, projectId);
  })();
  syncPortfolioStructure(db, projectId);
}
export function syncPortfolioStructure(db: Db, projectId: string): void {
  try {
    new PortfolioStructureSync(db).reconcile(projectId);
  } catch (error) {
    console.error(
      '[story] portfolio structure sync deferred:',
      error instanceof Error ? error.message : error,
    );
  }
}
