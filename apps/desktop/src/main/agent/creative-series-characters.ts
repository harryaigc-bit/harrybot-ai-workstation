import type Database from 'better-sqlite3';
import { z } from 'zod';
import { normalizeWorkName, type WorkView } from '@hairuibo/portfolio-production';
import { CAST_TEXT_MAX, StoryCastService } from '@hairuibo/story-engine';
import { readWorkPackPart } from '../../shared/work-pack';
import { AgentError, identifier } from './contracts';

export const seriesCharacterLinks = z.array(z.object({
  sourceStoryId: identifier,
  characterId: identifier,
  positioning: z.string().trim().max(CAST_TEXT_MAX).nullable().optional(),
  goal: z.string().trim().max(CAST_TEXT_MAX).nullable().optional(),
}).strict()).min(1).max(20);

export function earlierSeriesWorks(works: readonly WorkView[], target: WorkView) {
  const part = readWorkPackPart(target.title);
  if (!part || !target.category) return [];
  return works.flatMap((work) => {
    const source = readWorkPackPart(work.title);
    return source && source.name === part.name && source.ordinal < part.ordinal &&
      work.category === target.category && work.collectionId
      ? [{ storyId: work.storyId, title: work.title, ordinal: source.ordinal, collectionId: work.collectionId }]
      : [];
  }).sort((a, b) => a.ordinal - b.ordinal);
}

export function linkSeriesCharacters(
  db: Database.Database, projectId: string, target: WorkView, works: readonly WorkView[],
  links: z.infer<typeof seriesCharacterLinks>,
): string[] {
  const sourceWorks = new Map(earlierSeriesWorks(works, target).map((work) => [work.storyId, work]));
  const cast = new StoryCastService(db);
  const members = new Map(cast.list(projectId, target.storyId).map((member) => [member.characterId, member]));
  const targetNames = new Map(Array.from(members.values(), ({ name, characterId }) => [normalizeWorkName(name), characterId]));
  const ownCharacters = db.prepare(`SELECT name, id FROM t_character
    WHERE project_id = ? AND collection_id = ? AND archive_status = 'ACTIVE' AND archived_at IS NULL`)
    .all(projectId, target.collectionId) as { name: string; id: string }[];
  for (const { name, id } of ownCharacters) targetNames.set(normalizeWorkName(name), id);
  const activeFromSource = db.prepare(`
    SELECT c.name FROM t_character c
    WHERE c.project_id = ? AND c.id = ? AND c.archive_status = 'ACTIVE' AND c.archived_at IS NULL
      AND (c.collection_id = ? OR EXISTS (
        SELECT 1 FROM t_cast_member m WHERE m.story_id = ? AND m.project_id = c.project_id AND m.character_id = c.id
      ))`);
  const seen = new Set<string>();
  const changed: string[] = [];
  for (const [index, link] of links.entries()) {
    const field = `characterLinks[${index}]`;
    const invalid = (part: string, reason: string): never => {
      throw new AgentError('CREATIVE_BINDING_INVALID', field + '.' + part + '：' + reason);
    };
    const source = sourceWorks.get(link.sourceStoryId) ??
      invalid('sourceStoryId', '来源必须是当前项目、同系列且同赛道的前作。');
    const actor = (activeFromSource.get(projectId, link.characterId, source.collectionId, source.storyId) as
      { name: string } | undefined) ?? invalid('characterId', '所选前作没有这个可用角色，请读取来源作品的人物名单。');
    if (seen.has(link.characterId)) invalid('characterId', '同一个角色在本批被重复关联。');
    seen.add(link.characterId);
    const normalizedName = normalizeWorkName(actor.name);
    const existing = members.get(link.characterId);
    const sameName = targetNames.get(normalizedName);
    if (!existing && sameName && sameName !== link.characterId)
      invalid('characterId', '本部已有同名独立角色「' + actor.name + '」，请先确认要保留哪份档案。');
    const fields = {
      ...(link.positioning === undefined ? {} : { positioning: link.positioning || null }),
      ...(link.goal === undefined ? {} : { goal: link.goal || null }),
    };
    if (!existing) {
      cast.add(projectId, target.storyId, link.characterId, fields);
      targetNames.set(normalizedName, link.characterId);
    } else if (Object.entries(fields).some(([name, value]) => existing[name as 'positioning' | 'goal'] !== value)) {
      cast.update(projectId, existing.id, fields);
    } else {
      continue;
    }
    changed.push(link.characterId);
  }
  return changed;
}
