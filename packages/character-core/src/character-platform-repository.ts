/**
 * Character Platform Repository (M14 C-2)
 *
 * Which platform (电影台 / 短剧台) a collection belongs to:
 *   1. the category of the 作品 the collection is bound to (`t_work_link`), else
 *   2. the platform it was created under (`t_char_collection_scope`), else
 *   3. the platform of the project's type (computed, never written).
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { CharacterPlatform } from '@hairuibo/shared-types';

export class CharacterPlatformRepository {
  private readonly tables = new Map<string, boolean>();

  constructor(private readonly db: Database.Database) {}

  private hasTable(name: string): boolean {
    let known = this.tables.get(name);
    if (known === undefined) {
      known =
        this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(name) !==
        undefined;
      this.tables.set(name, known);
    }
    return known;
  }

  platformOf(collectionId: string, projectId: string): CharacterPlatform {
    if (this.hasTable('t_work_link')) {
      const linked = this.db
        .prepare('SELECT category FROM t_work_link WHERE collection_id = ?')
        .get(collectionId) as { category: CharacterPlatform } | undefined;
      if (linked) return linked.category;
    }
    if (this.hasTable('t_char_collection_scope')) {
      const scoped = this.db
        .prepare('SELECT platform FROM t_char_collection_scope WHERE collection_id = ?')
        .get(collectionId) as { platform: CharacterPlatform } | undefined;
      if (scoped) return scoped.platform;
    }
    const project = this.hasTable('t_project')
      ? (this.db.prepare('SELECT type FROM t_project WHERE id = ?').get(projectId) as
          { type: string } | undefined)
      : undefined;
    return project?.type === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  }

  assign(projectId: string, collectionId: string, platform: CharacterPlatform): void {
    if (!this.hasTable('t_char_collection_scope')) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO t_char_collection_scope (id, project_id, collection_id, platform, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(generateUuid(), projectId, collectionId, platform, nowIso());
  }
}
