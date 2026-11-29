import { expect, it, afterEach } from 'vitest';
import { join } from 'node:path';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  DatabaseEntryService,
  ActionService,
  ActionSequenceService,
  DialogueCaseService,
  DatabaseBindingService,
  ExpressionService,
  ExpressionResolverService,
} from '@hairuibo/database-entry-core';
import { readPromptFacts } from '@hairuibo/prompt-engine';
import { createPromptFactReaders } from './prompt-fact-readers';

const fixture = useWorkspaceFixture();
const clients: DatabaseClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});
it('reads the bound Project action snapshot after Global removal and preserves original milliseconds/provenance', async () => {
  const global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  clients.push(global);
  expect(
    new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
  const entries = new DatabaseEntryService(global.getDb());
  const entry = entries.createEntry({
    entryType: 'ACTION',
    name: '等待后起身',
    category: 'ACTION',
    contentJson: '{}',
  });
  const actions = new ActionService(global.getDb());
  const action = actions.createAction({ name: '等待后起身', entryId: entry.id, mode: 'SEQUENCE' });
  const sequences = new ActionSequenceService(global.getDb());
  const sequence = sequences.createSequence({ actionId: action.id, duration: 4300 });
  const binding = new DatabaseBindingService(
    global.getDb(),
    fixture.db,
    undefined,
    sequences,
    new DialogueCaseService(global.getDb()),
  );
  binding.copyGlobalEntryToProject(entry.id, fixture.projectId);
  const original = sequences.getTimeline(sequence.id);
  actions.deleteAction(action.id);
  entries.hardDeleteEntry(entry.id);
  const readers = createPromptFactReaders(fixture.db, global.getDb());
  const facts = await readPromptFacts(
    fixture.projectId,
    { characters: [], assets: [], actionSequenceIds: [sequence.id] },
    readers,
  );
  expect(facts.actions[0]?.value).toEqual(original);
  expect(facts.actions[0]?.source.projectId).toBe(fixture.projectId);
  expect(facts.actions[0]?.source.scope).toBe('PROJECT');
  expect(facts.actions[0]?.source.units?.['timeline']).toBe('milliseconds');
  expect(facts.actions[0]?.source.snapshotId).toBeTruthy();
  expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
});

it('preserves bound Expression/FACS facts after Global deletion and explicit project fork naming', async () => {
  const global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  clients.push(global);
  expect(
    new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
  const entries = new DatabaseEntryService(global.getDb());
  const entry = entries.createEntry({
    entryType: 'EXPRESSION',
    name: '克制的反应',
    category: 'EXPRESSION',
    contentJson: '{}',
  });
  const expressions = new ExpressionService(global.getDb());
  const expression = expressions.create({
    name: '克制的反应',
    entryId: entry.id,
    mode: 'STATIC',
    performanceDescription: '眉头轻皱后抿住嘴唇',
  });
  expressions.addAU({ expressionId: expression.id, auNumber: 'AU4', intensity: 0.4 });
  const original = new ExpressionResolverService(global.getDb()).resolve(expression.id);
  const binding = new DatabaseBindingService(global.getDb(), fixture.db);
  binding.copyGlobalEntryToProject(entry.id, fixture.projectId);
  binding.forkProjectBinding(entry.id, fixture.projectId, '项目明确修改的名称');
  expressions.delete(expression.id);
  entries.hardDeleteEntry(entry.id);
  const readers = createPromptFactReaders(fixture.db, global.getDb());
  const facts = await readPromptFacts(
    fixture.projectId,
    { characters: [], assets: [], expressionIds: [expression.id] },
    readers,
  );
  expect(facts.expressions[0]?.value.performance).toEqual(original);
  expect(facts.expressions[0]?.value.entry?.name).toBe('项目明确修改的名称');
  expect(facts.expressions[0]?.source.scope).toBe('PROJECT');
  expect(facts.expressions[0]?.source.projectId).toBe(fixture.projectId);
  expect(facts.expressions[0]?.source.units?.['auIntensity']).toBe('normalized_0_1');
  expect(facts.expressions[0]?.source.snapshotId).toBeTruthy();
  await expect(
    readPromptFacts(
      fixture.otherId,
      { characters: [], assets: [], expressionIds: [expression.id] },
      readers,
    ),
  ).rejects.toThrow();
  expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
});

it('uses the Project dialogue snapshot when the Global source changes or is removed', async () => {
  const global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  clients.push(global);
  expect(
    new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
  const entries = new DatabaseEntryService(global.getDb());
  const entry = entries.createEntry({
    entryType: 'DIALOGUE',
    name: '等待答复',
    category: 'DIALOGUE',
    contentJson: '{}',
  });
  const dialogue = new DialogueCaseService(global.getDb());
  const example = dialogue.createDialogueCase({
    entryId: entry.id,
    sceneContext: '雨棚下等待消息',
  });
  const binding = new DatabaseBindingService(
    global.getDb(),
    fixture.db,
    undefined,
    new ActionSequenceService(global.getDb()),
    dialogue,
  );
  binding.copyGlobalEntryToProject(entry.id, fixture.projectId);
  const original = dialogue.getTimeline(example.id);
  const readers = createPromptFactReaders(fixture.db, global.getDb());
  dialogue.updateDialogueCase(example.id, { sceneContext: 'Global 后来的改动' });
  const selection = { characters: [], assets: [], dialogueCaseIds: [example.id] };
  expect(
    (await readPromptFacts(fixture.projectId, selection, readers)).dialogues[0]?.value,
  ).toEqual(original);
  dialogue.deleteDialogueCase(example.id);
  entries.hardDeleteEntry(entry.id);
  const restored = await readPromptFacts(fixture.projectId, selection, readers);
  expect(restored.dialogues[0]?.value).toEqual(original);
  expect(restored.dialogues[0]?.source.scope).toBe('PROJECT');
  expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
});
