import { expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { readReferencedPromptVersionIds } from './prompt-referenced-versions';

function databaseWith(productionJson: string | null): Database.Database {
  const db = new Database(':memory:');
  db.exec(
    'CREATE TABLE t_portfolio_production (project_id TEXT PRIMARY KEY, production_json TEXT)',
  );
  if (productionJson !== null)
    db.prepare('INSERT INTO t_portfolio_production VALUES (?, ?)').run('p1', productionJson);
  return db;
}

it('lists the prompt versions the Portfolio refers to', () => {
  const db = databaseWith(
    JSON.stringify({
      promptBindings: [
        { id: 'b1', promptVersionId: 'pver_a' },
        { id: 'b2', promptVersionId: 'pver_b' },
        { id: 'b3', promptVersionId: 'pver_a' },
        null,
        { id: 'b4' },
      ],
    }),
  );
  expect([...readReferencedPromptVersionIds(db, 'p1')].sort()).toEqual(['pver_a', 'pver_b']);
});

it('is empty without a Portfolio production, without bindings, and for another Project', () => {
  expect(readReferencedPromptVersionIds(databaseWith(null), 'p1').size).toBe(0);
  expect(readReferencedPromptVersionIds(databaseWith('{}'), 'p1').size).toBe(0);
  expect(
    readReferencedPromptVersionIds(
      databaseWith(JSON.stringify({ promptBindings: [{ promptVersionId: 'pver_a' }] })),
      'p2',
    ).size,
  ).toBe(0);
});
