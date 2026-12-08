import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { StoryCastService, StoryService } from '@hairuibo/story-engine';
import { CharacterService } from '@hairuibo/character-core';
import { PortfolioProductionService } from './production-service';
export const WORK_CATEGORIES = ['MOVIE', 'SHORT_DRAMA'] as const;
export type WorkCategory = (typeof WORK_CATEGORIES)[number];
export const WORK_TITLE_MAX = 200;
export interface WorkView {
  readonly storyId: string;
  readonly projectId: string;
  readonly title: string;
  readonly category: WorkCategory | null;
  readonly locked: boolean;
  readonly collectionId: string | null;
  readonly inPortfolio: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}
interface WorkRow {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  link_category: WorkCategory | null;
  collection_id: string | null;
}
const SELECT = `
  SELECT s.id, s.project_id, s.title, s.created_at, s.updated_at,
         l.category AS link_category, l.collection_id AS collection_id
  FROM t_story s
  LEFT JOIN t_work_link l ON l.story_id = s.id`;
function titleError(): HairuiboError {
  return new HairuiboError(
    STORY_ERROR_CODES.WORK_TITLE_INVALID,
    '作品名称不能为空，且不超过 200 个字',
  );
}
function cleanTitle(value: unknown): string {
  if (typeof value !== 'string') throw titleError();
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > WORK_TITLE_MAX) throw titleError();
  return trimmed;
}
export interface OrphanWork {
  readonly storyId: string;
  readonly title: string;
  readonly category: WorkCategory;
}
export type OrphanRepairResult = OrphanWork &
  (
    | { readonly status: 'BOUND'; readonly collectionId: string | null }
    | { readonly status: 'SKIPPED'; readonly code: string; readonly message: string }
  );
export interface WorkDeleteAssessment {
  readonly storyId: string;
  readonly title: string;
  readonly inPortfolio: boolean;
  readonly collectionId: string | null;
  readonly acts: number;
  readonly scenes: number;
  readonly characters: number;
  readonly libraryEntries: number;
  readonly content: Readonly<Record<string, number>>;
}
export class WorkLinkService {
  private readonly stories: StoryService;
  private readonly production: PortfolioProductionService;
  constructor(private readonly db: Database.Database) {
    this.stories = new StoryService(db);
    this.production = new PortfolioProductionService(db);
  }
  list(projectId: string): WorkView[] {
    const rows = this.db
      .prepare(
        `${SELECT} WHERE s.project_id = ? AND s.deleted_at IS NULL ORDER BY s.sort_order ASC, s.rowid ASC`,
      )
      .all(projectId) as WorkRow[];
    const kinds = this.portfolioKinds(projectId);
    return rows.map((row) => this.toView(row, kinds));
  }
  get(projectId: string, storyId: string): WorkView {
    const row = this.db
      .prepare(`${SELECT} WHERE s.id = ? AND s.project_id = ? AND s.deleted_at IS NULL`)
      .get(storyId, projectId) as WorkRow | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '作品不存在', { storyId });
    }
    return this.toView(row, this.portfolioKinds(projectId));
  }
  create(projectId: string, title: string): WorkView {
    const clean = cleanTitle(title);
    const story = this.stories.createStory({ projectId, title: clean });
    const view = this.get(projectId, story.id);
    if (view.title !== clean)
      throw new HairuiboError(
        STORY_ERROR_CODES.WORK_BINDING_MISMATCH,
        'The created work does not carry the requested title.',
        { storyId: story.id },
      );
    return view;
  }
  createWithCategory(projectId: string, title: string, category: string): WorkView {
    return this.db.transaction(() => {
      const created = this.create(projectId, title);
      return this.setCategory(projectId, created.storyId, category);
    })();
  }
  setCategory(projectId: string, storyId: string, category: string): WorkView {
    if (!(WORK_CATEGORIES as readonly string[]).includes(category)) {
      throw new HairuiboError(
        STORY_ERROR_CODES.WORK_CATEGORY_INVALID,
        '作品类别只能选择电影或短剧',
        {
          category: String(category).slice(0, 40),
        },
      );
    }
    const work = this.get(projectId, storyId);
    const link = this.db
      .prepare('SELECT id, collection_id FROM t_work_link WHERE story_id = ?')
      .get(storyId) as { id: string; collection_id: string | null } | undefined;
    const locked = (): HairuiboError =>
      new HairuiboError(STORY_ERROR_CODES.WORK_CATEGORY_LOCKED, '作品类别已锁定，不能再修改', {
        storyId,
      });
    if (link !== undefined && link.collection_id !== null) throw locked();
    if (work.category !== null && work.category !== category) throw locked();
    this.requireCollectionNameFree(projectId, work.title, null);
    const now = nowIso();
    this.db.transaction(() => {
      const collectionId = generateUuid();
      const nextOrder = this.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM t_character_collection WHERE project_id = ?',
        )
        .get(projectId) as { next: number };
      this.db
        .prepare(
          `INSERT INTO t_character_collection (id, project_id, name, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(collectionId, projectId, work.title, nextOrder.next, now, now);
      if (!work.inPortfolio)
        this.production.adoptStoryAsWork(projectId, storyId, category as WorkCategory);
      if (link) {
        this.db
          .prepare('UPDATE t_work_link SET collection_id = ?, updated_at = ? WHERE id = ?')
          .run(collectionId, now, link.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO t_work_link (id, project_id, story_id, category, collection_id, locked_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(generateUuid(), projectId, storyId, category, collectionId, now, now, now);
      }
      this.verifyBound(projectId, storyId, category);
      new StoryCastService(this.db).syncBoundCollection(projectId, storyId);
    })();
    return this.get(projectId, storyId);
  }
  private verifyBound(projectId: string, storyId: string, category: string): void {
    const view = this.get(projectId, storyId);
    const collection =
      view.collectionId === null
        ? undefined
        : (this.db
            .prepare('SELECT name FROM t_character_collection WHERE id = ? AND project_id = ?')
            .get(view.collectionId, projectId) as { name: string } | undefined);
    if (
      view.collectionId === null ||
      collection === undefined ||
      collection.name !== view.title ||
      !view.inPortfolio ||
      view.category !== category
    )
      throw new HairuiboError(
        STORY_ERROR_CODES.WORK_BINDING_MISMATCH,
        'The work, its collection and its portfolio entry do not agree.',
        { storyId },
      );
  }
  listOrphans(projectId: string): OrphanWork[] {
    return this.list(projectId)
      .filter((work) => work.inPortfolio && !this.hasLink(work.storyId))
      .map((work) => ({
        storyId: work.storyId,
        title: work.title,
        category: work.category as WorkCategory,
      }));
  }
  listUnlocked(projectId: string): { storyId: string; title: string }[] {
    return this.list(projectId)
      .filter((work) => !work.inPortfolio && !this.hasLink(work.storyId))
      .map((work) => ({ storyId: work.storyId, title: work.title }));
  }
  repairOrphans(projectId: string): OrphanRepairResult[] {
    return this.listOrphans(projectId).map((orphan): OrphanRepairResult => {
      try {
        const bound = this.setCategory(projectId, orphan.storyId, orphan.category);
        return { ...orphan, status: 'BOUND', collectionId: bound.collectionId };
      } catch (error) {
        if (error instanceof HairuiboError)
          return { ...orphan, status: 'SKIPPED', code: error.code, message: error.message };
        throw error;
      }
    });
  }
  private hasLink(storyId: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM t_work_link WHERE story_id = ?').get(storyId) !== undefined
    );
  }
  private count(sql: string, ...params: unknown[]): number {
    return (this.db.prepare(sql).get(...params) as { n: number }).n;
  }
  assessDelete(projectId: string, storyId: string): WorkDeleteAssessment {
    const work = this.get(projectId, storyId);
    const content = work.inPortfolio ? this.production.workContent(projectId, storyId) : {};
    const characters =
      work.collectionId === null
        ? 0
        : this.count(
            'SELECT COUNT(*) AS n FROM t_character WHERE collection_id = ?',
            work.collectionId,
          );
    return {
      storyId,
      title: work.title,
      inPortfolio: work.inPortfolio,
      collectionId: work.collectionId,
      acts: this.count(
        'SELECT COUNT(*) AS n FROM t_story_act WHERE story_id = ? AND deleted_at IS NULL',
        storyId,
      ),
      scenes: this.count(
        `SELECT COUNT(*) AS n FROM t_story_scene sc
           JOIN t_story_sequence sq ON sq.id = sc.sequence_id AND sq.deleted_at IS NULL
           JOIN t_story_act a ON a.id = sq.act_id AND a.deleted_at IS NULL
          WHERE a.story_id = ? AND sc.deleted_at IS NULL`,
        storyId,
      ),
      characters,
      libraryEntries: this.count(
        'SELECT COUNT(*) AS n FROM t_work_entry WHERE work_id = ?',
        storyId,
      ),
      content,
    };
  }
  deleteWork(projectId: string, storyId: string): WorkDeleteAssessment {
    const assessed = this.assessDelete(projectId, storyId);
    this.db.transaction(() => {
      if (assessed.inPortfolio) this.production.purgeWork(projectId, storyId);
      this.db.prepare('DELETE FROM t_work_link WHERE story_id = ?').run(storyId);
      if (assessed.collectionId !== null)
        new CharacterService(this.db).deleteCollection(projectId, assessed.collectionId, true);
      this.db.prepare('DELETE FROM t_work_entry WHERE work_id = ?').run(storyId);
      this.stories.deleteStory(storyId, projectId);
      const gone =
        this.count(
          'SELECT COUNT(*) AS n FROM t_story WHERE id = ? AND deleted_at IS NULL',
          storyId,
        ) === 0 &&
        (assessed.collectionId === null ||
          this.count(
            'SELECT COUNT(*) AS n FROM t_character_collection WHERE id = ?',
            assessed.collectionId,
          ) === 0) &&
        this.count('SELECT COUNT(*) AS n FROM t_work_entry WHERE work_id = ?', storyId) === 0 &&
        !this.production.state(projectId).works.some((work) => work.id === storyId);
      if (!gone)
        throw new HairuiboError(
          STORY_ERROR_CODES.WORK_BINDING_MISMATCH,
          'The work was not removed everywhere.',
          { storyId },
        );
    })();
    return assessed;
  }
  rename(projectId: string, storyId: string, title: string): WorkView {
    const clean = cleanTitle(title);
    const work = this.get(projectId, storyId);
    if (work.collectionId !== null) {
      this.requireCollectionNameFree(projectId, clean, work.collectionId);
    }
    this.stories.updateStory(storyId, projectId, { title: clean });
    return this.get(projectId, storyId);
  }
  private requireCollectionNameFree(
    projectId: string,
    name: string,
    ownCollectionId: string | null,
  ): void {
    const taken = this.db
      .prepare('SELECT id FROM t_character_collection WHERE project_id = ? AND name = ?')
      .get(projectId, name) as { id: string } | undefined;
    if (taken !== undefined && taken.id !== ownCollectionId) {
      throw new HairuiboError(
        STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN,
        '角色库中已有同名合集，请先修改作品名称',
        { name: name.slice(0, 60) },
      );
    }
  }
  private portfolioKinds(projectId: string): Map<string, WorkCategory> {
    return new Map(
      this.production.state(projectId).works.map((work) => [work.id, work.kind] as const),
    );
  }
  private toView(row: WorkRow, kinds: ReadonlyMap<string, WorkCategory>): WorkView {
    const portfolioKind = kinds.get(row.id) ?? null;
    const category = row.link_category ?? portfolioKind;
    return {
      storyId: row.id,
      projectId: row.project_id,
      title: row.title,
      category,
      locked: category !== null,
      collectionId: row.collection_id,
      inPortfolio: portfolioKind !== null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
