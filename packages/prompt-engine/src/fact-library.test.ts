import { beforeEach, afterEach, expect, it } from 'vitest';
import { join } from 'node:path';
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
  DialogueCaseService,
} from '@hairuibo/database-entry-core';
import { AssetRepository, AssetVersionRepository, AssetService } from '@hairuibo/asset-core';
import { usePromptFactFixture } from './testing/fact-fixture';
import { readPromptFacts, projectPromptFacts } from './fact-reader';
import type { M08PromptFactReaders } from './fact-contract';

const fixture = usePromptFactFixture();
let global: DatabaseClient;

beforeEach(() => {
  global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  expect(
    new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
});
afterEach(() => global.disconnect());

it('retains real global Action millisecond timing, Expression intensity and Dialogue/Idiom sources', async () => {
  const db = global.getDb();
  const entries = new DatabaseEntryService(db);
  const expressions = new ExpressionService(db);
  const resolver = new ExpressionResolverService(db);
  const entry = entries.createEntry({
    category: 'EXPRESSION',
    entryType: 'EXPRESSION',
    name: '眉头微皱',
  });
  const expression = expressions.create(
    { name: '眉头微皱', entryId: entry.id, performanceDescription: '眉间微皱' },
    [{ expressionId: '', auNumber: 'AU4', intensity: 0.3 }],
  );
  const action = new ActionService(db).createAction({ name: '收手机', mode: 'SEQUENCE' });
  const sequences = new ActionSequenceService(db);
  const sequence = sequences.createSequence({ actionId: action.id, duration: 2500 });
  const dialogueEntry = entries.createEntry({
    category: 'DIALOGUE',
    entryType: 'DIALOGUE',
    name: '等待回答',
  });
  const dialogues = new DialogueCaseService(db);
  const dialogue = dialogues.createDialogueCase({
    entryId: dialogueEntry.id,
    dramaticGoal: '等待',
  });
  dialogues.addParticipantSlot({
    dialogueCaseId: dialogue.id,
    slotId: 'waiter',
    label: '等待者',
    role: 'speaker',
  });
  const turn = dialogues.addTurn({
    dialogueCaseId: dialogue.id,
    index: 0,
    speakerSlotId: 'waiter',
    text: '你到了吗？',
  });
  expect(dialogues.getTimeline(dialogue.id).turns[0]?.id).toBe(turn.id);
  const idiom = entries.createEntry({
    category: 'IDIOM',
    entryType: 'GENERAL',
    name: '欲言又止',
    contentJson: '{"meaning":"犹豫"}',
  });
  const readers: M08PromptFactReaders = {
    ...fixture.readers,
    expression: () => ({ entry, expression, performance: resolver.resolve(expression.id) }),
    action: (id) => sequences.getTimeline(id),
    dialogue: (id) => dialogues.getTimeline(id),
    idiom: (id) => entries.getEntry(id),
  };
  const facts = await readPromptFacts(
    fixture.projectId,
    {
      ...fixture.selection,
      expressionIds: [expression.id],
      actionSequenceIds: [sequence.id],
      dialogueCaseIds: [dialogue.id],
      idiomEntryIds: [idiom.id],
    },
    readers,
  );
  expect(facts.actions[0]?.value.sequence.duration).toBe(2500);
  expect(facts.actions[0]?.source.units?.['timeline']).toBe('milliseconds');
  expect(facts.expressions[0]?.value.performance.auComposition[0]?.intensity).toBe(0.3);
  expect(facts.expressions[0]?.source.projectId).toBeNull();
  expect(facts.dialogues[0]?.value.dialogueCase.dramaticGoal).toBe('等待');
  expect(facts.idioms[0]?.value.name).toBe('欲言又止');
  const projection = projectPromptFacts(facts);
  expect(projection.context.databaseContext.actions[0]).toMatchObject({ selected: true });
  expect(projection.gaps.some((gap) => gap.field === 'expressions.auIntensity')).toBe(true);
  expect(projection.context.databaseContext.expressions[0]).toMatchObject({
    selected: true,
    actionUnits: [{ code: 'AU4' }],
  });
  expect(projection.context.databaseContext.expressions[0]).not.toHaveProperty(
    'actionUnits.0.intensity',
  );
});

it('attributes real media revisions and rejects a borrowed version from another asset', async () => {
  const db = fixture.projectDb;
  const assets = new AssetRepository(db);
  const versions = new AssetVersionRepository(db);
  const asset = assets.create({
    projectId: fixture.projectId,
    type: 'VIDEO',
    name: '动作视频',
    mimeType: 'video/mp4',
    storagePath: 'assets/video.mp4',
    sizeBytes: 12,
    hashSha256: 'source-sha',
    durationMs: 2500,
  });
  const version = versions.create({
    assetId: asset.id,
    versionNumber: 1,
    storagePath: asset.storagePath,
    hashSha256: asset.hashSha256,
    sizeBytes: asset.sizeBytes,
    mimeType: asset.mimeType,
    durationMs: asset.durationMs ?? undefined,
    createdByOperation: 'IMPORT',
  });
  assets.update(asset.id, { currentVersionId: version.id });
  const metadata = new AssetService(db).get(fixture.projectId, asset.id);
  const readers = { ...fixture.readers, asset: () => ({ asset: metadata, version }) };
  const selected = { ...fixture.selection, assets: [asset.id] };
  const facts = await readPromptFacts(fixture.projectId, selected, readers);
  expect(facts.assets[0]?.source.units?.['duration']).toBe('milliseconds');
  expect(projectPromptFacts(facts).context.materials.referenceVideos?.[0]?.materialId).toBe(
    asset.id,
  );
  const borrowed = { ...version, assetId: fixture.character.id };
  await expect(
    readPromptFacts(fixture.projectId, selected, {
      ...readers,
      asset: () => ({ asset: metadata, version: borrowed }),
    }),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0004' });
});
