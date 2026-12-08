import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ScriptBlock, CreateScriptBlockInput, UpdateScriptBlockInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export class ScriptBlockRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_script_block';
  constructor(db: Database.Database) {
    this.db = db;
  }
  private mapRow(row: Record<string, unknown>): ScriptBlock {
    return {
      id: row['id'] as string,
      documentId: row['document_id'] as string,
      sceneId: row['scene_id'] as string | null,
      index: row['index'] as number,
      type: row['type'] as ScriptBlock['type'],
      text: row['text'] as string,
      attrsJson: row['attrs_json'] as string | null,
      marksJson: row['marks_json'] as string | null,
      metadataJson: row['metadata_json'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
  listByDocument(documentId: string): ScriptBlock[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE document_id = ? ORDER BY \`index\` ASC`)
      .all(documentId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  listForDocumentProject(documentId: string): ScriptBlock[] {
    const rows = this.db.prepare(
      'SELECT b.* FROM t_script_block b JOIN t_script_document d ON d.id = b.document_id ' +
      "WHERE d.status = 'ACTIVE' AND d.project_id = (SELECT project_id FROM t_script_document WHERE id = ?) " +
      'ORDER BY d.created_at, d.id, b.[index]'
    ).all(documentId) as Record<string, unknown>[];
    return rows.map(row => this.mapRow(row));
  }
  findByScene(projectId: string, sceneId: string): ScriptBlock[] {
    const rows = this.db
      .prepare(
        `SELECT b.* FROM ${this.tableName} b
         INNER JOIN t_script_document d ON b.document_id = d.id
         WHERE d.project_id = ? AND b.scene_id = ?
         ORDER BY b.document_id, b.\`index\` ASC`,
      )
      .all(projectId, sceneId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  insert(input: CreateScriptBlockInput): ScriptBlock {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, document_id, scene_id, \`index\`, type, text, attrs_json, marks_json, metadata_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.documentId,
        input.sceneId ?? null,
        input.index,
        input.type,
        input.text ?? '',
        input.attrsJson ?? null,
        input.marksJson ?? null,
        input.metadataJson ?? null,
        now,
        now,
      );
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return this.mapRow(
      assertDefined(row, 'Expected defined value (row) in script-block-repository.ts'),
    );
  }
  update(id: string, input: UpdateScriptBlockInput): ScriptBlock {
    const existing = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `ScriptBlock not found: ${id}`, {
        id,
      });
    }
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.sceneId !== undefined) {
      sets.push('scene_id = ?');
      params.push(input.sceneId);
    }
    if (input.index !== undefined) {
      sets.push('`index` = ?');
      params.push(input.index);
    }
    if (input.type !== undefined) {
      sets.push('type = ?');
      params.push(input.type);
    }
    if (input.text !== undefined) {
      sets.push('text = ?');
      params.push(input.text);
    }
    if (input.attrsJson !== undefined) {
      sets.push('attrs_json = ?');
      params.push(input.attrsJson);
    }
    if (input.marksJson !== undefined) {
      sets.push('marks_json = ?');
      params.push(input.marksJson);
    }
    if (input.metadataJson !== undefined) {
      sets.push('metadata_json = ?');
      params.push(input.metadataJson);
    }
    if (sets.length === 0) {
      return this.mapRow(existing);
    }
    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return this.mapRow(
      assertDefined(row, 'Expected defined value (row) in script-block-repository.ts'),
    );
  }
  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }
  replaceDocumentBlocks(
    documentId: string,
    blocks: readonly CreateScriptBlockInput[],
    transaction?: Database.Database,
  ): void {
    const db = transaction ?? this.db;
    const doReplace = (dbInner: Database.Database): void => {
      dbInner.prepare(`DELETE FROM ${this.tableName} WHERE document_id = ?`).run(documentId);
      const insertStmt = dbInner.prepare(
        `INSERT INTO ${this.tableName} (id, document_id, scene_id, \`index\`, type, text, attrs_json, marks_json, metadata_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const now = nowIso();
      for (let i = 0; i < blocks.length; i++) {
        const block = assertDefined(
          blocks[i],
          'Expected defined value (blocks[i]) in script-block-repository.ts',
        );
        const id = generateUuid();
        insertStmt.run(
          id,
          documentId,
          block.sceneId ?? null,
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
          block.index ?? i,
          block.type,
          block.text ?? '',
          block.attrsJson ?? null,
          block.marksJson ?? null,
          block.metadataJson ?? null,
          now,
          now,
        );
      }
    };
    if (transaction) {
      doReplace(db);
    } else {
      const runInTransaction = this.db.transaction(() => {
        doReplace(this.db);
      });
      runInTransaction();
    }
  }
  restoreDocumentBlocks<T>(
    documentId: string,
    blocks: readonly (CreateScriptBlockInput & { id?: string })[],
    publish: () => T,
    beforeApply?: () => void,
  ): T {
    return this.db.transaction(() => {
      beforeApply?.();
      const ids = new Set(blocks.flatMap(({ id }) => id ? [id] : []));
      const remove = this.db.prepare('DELETE FROM t_script_block WHERE document_id = ? AND id = ?');
      for (const block of this.listByDocument(documentId)) {
        if (!ids.has(block.id)) remove.run(documentId, block.id);
      }
      const write = this.db.prepare(
        'INSERT INTO t_script_block (id, document_id, scene_id, `index`, type, text, attrs_json, marks_json, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(id) DO UPDATE SET scene_id=excluded.scene_id, `index`=excluded.`index`, type=excluded.type, text=excluded.text, attrs_json=excluded.attrs_json, marks_json=excluded.marks_json, metadata_json=excluded.metadata_json, updated_at=excluded.updated_at WHERE t_script_block.document_id=excluded.document_id',
      );
      const now = nowIso();
      if (ids.size !== blocks.filter(({ id }) => id).length) throw new Error('Duplicate block in version snapshot.');
      for (const [index, block] of blocks.entries()) {
        const result = write.run(block.id ?? generateUuid(), documentId, block.sceneId ?? null,
          index, block.type, block.text ?? '', block.attrsJson ?? null, block.marksJson ?? null,
          block.metadataJson ?? null, now, now);
        if (!result.changes) throw new Error('Snapshot block belongs to another document.');
      }
      this.db
        .prepare(
          'DELETE FROM t_script_reference WHERE document_id = ? AND block_id IS NOT NULL AND block_id NOT IN (SELECT id FROM t_script_block WHERE document_id = ?)',
        )
        .run(documentId, documentId);
      return publish();
    })();
  }
  getNextIndex(documentId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(\`index\`), -1) + 1 as next_index FROM ${this.tableName} WHERE document_id = ?`,
      )
      .get(documentId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['next_index'] as number) ?? 0;
  }
}
