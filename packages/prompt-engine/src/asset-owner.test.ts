import { expect, it } from 'vitest';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  DatabaseEntryService,
  ExpressionService,
  ExpressionResolverService,
  ActionService,
  ActionSequenceService,
} from '@hairuibo/database-entry-core';
import { usePromptFactFixture } from './testing/fact-fixture';
import { readPromptFacts, resolvePromptAssets } from './index';

const fixture = usePromptFactFixture();

it('uses actual public Character/Scene/Location/Action/Expression owners and preserves units', async () => {
  const globalDb = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  globalDb.connect();
  try {
    const db = globalDb.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
    ).toEqual([]);
    const entries = new DatabaseEntryService(db);
    const entry = entries.createEntry({
      category: 'EXPRESSION',
      entryType: 'EXPRESSION',
      name: '抿嘴',
    });
    const expression = new ExpressionService(db).create(
      { name: '抿嘴', entryId: entry.id, performanceDescription: '嘴唇轻抿' },
      [{ expressionId: '', auNumber: 'AU24', intensity: 0.3 }],
    );
    const resolver = new ExpressionResolverService(db);
    const action = new ActionService(db).createAction({ name: '收手机', mode: 'SEQUENCE' });
    const sequences = new ActionSequenceService(db);
    const sequence = sequences.createSequence({ actionId: action.id, duration: 2500 });
    const facts = await readPromptFacts(
      fixture.projectId,
      { ...fixture.selection, expressionIds: [expression.id], actionSequenceIds: [sequence.id] },
      {
        ...fixture.readers,
        expression: () => ({ expression, entry, performance: resolver.resolve(expression.id) }),
        action: (id) => sequences.getTimeline(id),
      },
    );
    const selected = [
      {
        owner: 'character',
        id: fixture.character.id,
        type: 'character',
        role: { role: 'subject' },
      },
      { owner: 'scene', id: fixture.scene.id, type: 'scene', role: { role: 'scene-reference' } },
      {
        owner: 'location',
        id: fixture.location.id,
        type: 'scene',
        role: { role: 'environment-reference' },
      },
      { owner: 'action', id: sequence.id, type: 'action', role: { role: 'motion-reference' } },
      {
        owner: 'expression',
        id: expression.id,
        type: 'expression',
        role: { role: 'character-reference' },
      },
    ];
    const bridge = await resolvePromptAssets(facts, selected);
    expect(bridge.assetContext.assets.map((asset) => asset.id)).toEqual(
      selected.map((asset) => asset.id),
    );
    expect(bridge.assetContext.assets[3]?.source?.sourceType).toBe('library');
    expect(bridge.sourceProvenance[3]?.units?.['timeline']).toBe('milliseconds');
    expect(bridge.sourceProvenance[4]?.units?.['auIntensity']).toBe('normalized_0_1');
    expect(bridge.materials).toEqual([]);
    expect(JSON.stringify(bridge)).not.toMatch(/<Subject|ref2va|storagePath/);
  } finally {
    globalDb.disconnect();
  }
});

it('rejects wrong owner type and malformed/mixed credential selections without silent dropping', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const source = {
    owner: 'character',
    id: fixture.character.id,
    type: 'character',
    role: { role: 'subject' },
  };
  for (const selection of [
    null,
    [{ ...source, type: 'video' }],
    [{ ...source, role: { role: 'subject', apiKey: 'must-not-copy' } }],
    [{ ...source, apiKey: 'must-not-copy' }],
    [{ ...source, id: randomUUID() }],
  ]) {
    await expect(resolvePromptAssets(facts, selection)).rejects.toHaveProperty('code');
  }
});
