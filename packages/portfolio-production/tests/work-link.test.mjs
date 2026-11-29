import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { CharacterService } from '@hairuibo/character-core';
import { PortfolioProductionService, WorkLinkService } from '@hairuibo/portfolio-production';

// Production migrations, real services: the 作品 lock is one transaction and never repeats.
const fixture = useWorkspaceFixture();

const counts = (db, projectId) => ({
  collections: db
    .prepare('SELECT COUNT(*) AS n FROM t_character_collection WHERE project_id = ?')
    .get(projectId).n,
  links: db.prepare('SELECT COUNT(*) AS n FROM t_work_link WHERE project_id = ?').get(projectId).n,
  works: new PortfolioProductionService(db).state(projectId).works.length,
});

test('a failure inside the lock rolls everything back; the retry then succeeds exactly once', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '雾港纪事');
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 0 });

  // the last step of the transaction fails (collection and 作品集 work were already written)
  fixture.db.exec(
    "CREATE TRIGGER t_inject_failure BEFORE INSERT ON t_work_link BEGIN SELECT RAISE(ABORT, 'injected'); END;",
  );
  assert.throws(() => service.setCategory(fixture.projectId, work.storyId, 'MOVIE'), /injected/);
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 0 });
  const after = service.get(fixture.projectId, work.storyId);
  assert.equal(after.category, null);
  assert.equal(after.locked, false);
  assert.equal(after.collectionId, null);
  assert.equal(after.inPortfolio, false);

  fixture.db.exec('DROP TRIGGER t_inject_failure');
  const locked = service.setCategory(fixture.projectId, work.storyId, 'MOVIE');
  assert.equal(locked.category, 'MOVIE');
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 1, links: 1, works: 1 });
});

test('repeating the lock (double click, other category) creates nothing and changes nothing', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '重复锁定');
  const first = service.setCategory(fixture.projectId, work.storyId, 'SHORT_DRAMA');
  const state = JSON.stringify(
    new PortfolioProductionService(fixture.db).state(fixture.projectId).works,
  );
  for (const category of ['SHORT_DRAMA', 'MOVIE']) {
    assert.throws(
      () => service.setCategory(fixture.projectId, work.storyId, category),
      (error) => error.code === 'HAIRUIBO_STORY_E_0904',
    );
  }
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 1, links: 1, works: 1 });
  assert.equal(
    JSON.stringify(new PortfolioProductionService(fixture.db).state(fixture.projectId).works),
    state,
  );
  assert.deepEqual(service.get(fixture.projectId, work.storyId), first);
});

test('the adoption is refused for an unknown story or a work that already exists, leaving the state untouched', () => {
  const production = new PortfolioProductionService(fixture.db);
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '采用');
  assert.throws(() => production.adoptStoryAsWork(fixture.projectId, 'missing', 'MOVIE'));
  assert.equal(production.state(fixture.projectId).works.length, 0);
  production.adoptStoryAsWork(fixture.projectId, work.storyId, 'MOVIE');
  const revision = production.repository.load(fixture.projectId).revision;
  assert.throws(() => production.adoptStoryAsWork(fixture.projectId, work.storyId, 'SHORT_DRAMA'));
  assert.equal(production.repository.load(fixture.projectId).revision, revision);
  assert.equal(production.state(fixture.projectId).works.length, 1);
  // already in the 作品集 as a MOVIE → a different category is refused and creates no collection
  assert.throws(
    () => service.setCategory(fixture.projectId, work.storyId, 'SHORT_DRAMA'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0904',
  );
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 1 });
  assert.equal(production.repository.load(fixture.projectId).revision, revision);
});

test('another project cannot lock, rename or list this project’s 作品, and its collections stay untouched', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '甲项目作品');
  assert.throws(
    () => service.setCategory(fixture.otherId, work.storyId, 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0001',
  );
  assert.throws(
    () => service.rename(fixture.otherId, work.storyId, '被改名'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0001',
  );
  assert.deepEqual(service.list(fixture.otherId), []);
  assert.deepEqual(counts(fixture.db, fixture.otherId), { collections: 0, links: 0, works: 0 });
  assert.equal(service.get(fixture.projectId, work.storyId).title, '甲项目作品');
  // the same name may be a collection of the other project without blocking this project
  const other = service.create(fixture.otherId, '甲项目作品');
  service.setCategory(fixture.otherId, other.storyId, 'MOVIE');
  const mine = service.setCategory(fixture.projectId, work.storyId, 'SHORT_DRAMA');
  assert.equal(mine.category, 'SHORT_DRAMA');
  assert.notEqual(mine.collectionId, service.get(fixture.otherId, other.storyId).collectionId);
});

// ---- one creation entry, orphan adoption, read-back, repair ----------------------------------------

const storyCount = (db, projectId) =>
  db.prepare('SELECT COUNT(*) AS n FROM t_story WHERE project_id = ?').get(projectId).n;
const collectionNames = (db, projectId) =>
  db
    .prepare('SELECT name FROM t_character_collection WHERE project_id = ? ORDER BY sort_order')
    .all(projectId)
    .map((row) => row.name);
const addCollection = (db, projectId, name) =>
  db
    .prepare(
      `INSERT INTO t_character_collection (id, project_id, name, sort_order, created_at, updated_at)
       VALUES (lower(hex(randomblob(16))), ?, ?, 99, datetime('now'), datetime('now'))`,
    )
    .run(projectId, name);
const INJECT_RENAME = `CREATE TRIGGER t_inject_rename AFTER INSERT ON t_character_collection
  BEGIN UPDATE t_character_collection SET name = NEW.name || 'x' WHERE id = NEW.id; END;`;
/** What the 作品集 used to create on its own: a Story + a 作品集 work, no collection, no link row. */
const makeOrphan = (title, category = 'MOVIE') => {
  const story = new WorkLinkService(fixture.db).create(fixture.projectId, title);
  new PortfolioProductionService(fixture.db).adoptStoryAsWork(
    fixture.projectId,
    story.storyId,
    category,
  );
  return story.storyId;
};

test('writing-desk creation: unlocked until the category is chosen, then Story, collection and 作品集 agree', () => {
  const service = new WorkLinkService(fixture.db);
  const production = new PortfolioProductionService(fixture.db);
  const work = service.create(fixture.projectId, '  先写后选  ');
  // before the lock: a Story only — not a named entry of the 角色库 or the 作品集
  assert.equal(work.title, '先写后选');
  assert.equal(work.inPortfolio, false);
  assert.equal(work.collectionId, null);
  assert.deepEqual(collectionNames(fixture.db, fixture.projectId), []);
  assert.equal(production.state(fixture.projectId).works.length, 0);
  assert.deepEqual(service.listUnlocked(fixture.projectId), [
    { storyId: work.storyId, title: '先写后选' },
  ]);
  assert.deepEqual(service.listOrphans(fixture.projectId), []);

  const locked = service.setCategory(fixture.projectId, work.storyId, 'SHORT_DRAMA');
  assert.equal(locked.inPortfolio, true);
  assert.equal(locked.category, 'SHORT_DRAMA');
  assert.deepEqual(collectionNames(fixture.db, fixture.projectId), ['先写后选']);
  assert.equal(production.state(fixture.projectId).works[0].id, work.storyId);
  assert.equal(production.state(fixture.projectId).works[0].kind, 'SHORT_DRAMA');
  assert.deepEqual(service.listUnlocked(fixture.projectId), []);
  assert.deepEqual(service.listOrphans(fixture.projectId), []);
});

test('createWithCategory makes all three at once; a taken collection name writes nothing, not even the Story', () => {
  const service = new WorkLinkService(fixture.db);
  const made = service.createWithCategory(fixture.projectId, '一步到位', 'MOVIE');
  assert.equal(made.locked, true);
  assert.equal(made.inPortfolio, true);
  assert.equal(
    fixture.db
      .prepare('SELECT name FROM t_character_collection WHERE id = ?')
      .get(made.collectionId).name,
    made.title,
  );
  addCollection(fixture.db, fixture.projectId, '重名作品');
  const stories = storyCount(fixture.db, fixture.projectId);
  const before = counts(fixture.db, fixture.projectId);
  assert.throws(
    () => service.createWithCategory(fixture.projectId, '重名作品', 'SHORT_DRAMA'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0906',
  );
  assert.equal(storyCount(fixture.db, fixture.projectId), stories);
  assert.deepEqual(counts(fixture.db, fixture.projectId), before);
});

test('an orphan (Story + 作品集 work, no link) is bound by the adoption branch: collection and link are added, the 作品集 work is kept', () => {
  const service = new WorkLinkService(fixture.db);
  const production = new PortfolioProductionService(fixture.db);
  const storyId = makeOrphan('孤立作品');
  const worksBefore = JSON.stringify(production.state(fixture.projectId).works);
  const revision = production.repository.load(fixture.projectId).revision;
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 1 });
  assert.deepEqual(service.listOrphans(fixture.projectId), [
    { storyId, title: '孤立作品', category: 'MOVIE' },
  ]);

  const bound = service.setCategory(fixture.projectId, storyId, 'MOVIE');
  assert.equal(bound.inPortfolio, true);
  assert.equal(bound.category, 'MOVIE');
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 1, links: 1, works: 1 });
  assert.deepEqual(collectionNames(fixture.db, fixture.projectId), ['孤立作品']);
  // the existing 作品集 work (and its production history) was not touched or re-adopted
  assert.equal(JSON.stringify(production.state(fixture.projectId).works), worksBefore);
  assert.equal(production.repository.load(fixture.projectId).revision, revision);
  assert.deepEqual(service.listOrphans(fixture.projectId), []);
  // repeating it is the normal lock-once refusal
  assert.throws(
    () => service.setCategory(fixture.projectId, storyId, 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0904',
  );
});

test('an orphan whose name is taken is refused with the name error and nothing is written or renamed', () => {
  const service = new WorkLinkService(fixture.db);
  const production = new PortfolioProductionService(fixture.db);
  const storyId = makeOrphan('撞名作品');
  addCollection(fixture.db, fixture.projectId, '撞名作品');
  const before = counts(fixture.db, fixture.projectId);
  const revision = production.repository.load(fixture.projectId).revision;
  assert.throws(
    () => service.setCategory(fixture.projectId, storyId, 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0906',
  );
  assert.deepEqual(counts(fixture.db, fixture.projectId), before);
  assert.equal(production.repository.load(fixture.projectId).revision, revision);
  assert.equal(service.get(fixture.projectId, storyId).title, '撞名作品');
  assert.deepEqual(collectionNames(fixture.db, fixture.projectId), ['撞名作品']);
});

test('an orphan can only be locked with the category its 作品集 work already has', () => {
  const service = new WorkLinkService(fixture.db);
  const storyId = makeOrphan('类别固定', 'SHORT_DRAMA');
  assert.throws(
    () => service.setCategory(fixture.projectId, storyId, 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0904',
  );
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 1 });
});

test('read-back: a binding that does not agree with its Story is rolled back and reported', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '读回校验');
  // something rewrites the new collection's name inside the transaction
  fixture.db.exec(INJECT_RENAME);
  assert.throws(
    () => service.setCategory(fixture.projectId, work.storyId, 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0924',
  );
  assert.deepEqual(counts(fixture.db, fixture.projectId), { collections: 0, links: 0, works: 0 });
  // createWithCategory leaves no Story behind either
  const stories = storyCount(fixture.db, fixture.projectId);
  assert.throws(
    () => service.createWithCategory(fixture.projectId, '读回二', 'MOVIE'),
    (error) => error.code === 'HAIRUIBO_STORY_E_0924',
  );
  assert.equal(storyCount(fixture.db, fixture.projectId), stories);
  fixture.db.exec('DROP TRIGGER t_inject_rename');
  assert.equal(service.setCategory(fixture.projectId, work.storyId, 'MOVIE').locked, true);
});

test('repairOrphans binds every orphan it can, reports the ones it cannot, never renames and leaves unlocked works alone', () => {
  const service = new WorkLinkService(fixture.db);
  const a = makeOrphan('孤作品甲', 'MOVIE');
  const b = makeOrphan('孤作品乙', 'SHORT_DRAMA');
  const c = makeOrphan('撞名孤作品', 'MOVIE');
  addCollection(fixture.db, fixture.projectId, '撞名孤作品');
  const unlocked = service.create(fixture.projectId, '尚未选择类别');

  const report = service.repairOrphans(fixture.projectId);
  const byTitle = Object.fromEntries(report.map((row) => [row.title, row]));
  assert.equal(report.length, 3);
  assert.deepEqual(
    [byTitle['孤作品甲'].storyId, byTitle['孤作品甲'].category, byTitle['孤作品甲'].status],
    [a, 'MOVIE', 'BOUND'],
  );
  assert.deepEqual(
    [byTitle['孤作品乙'].storyId, byTitle['孤作品乙'].category, byTitle['孤作品乙'].status],
    [b, 'SHORT_DRAMA', 'BOUND'],
  );
  assert.equal(byTitle['撞名孤作品'].status, 'SKIPPED');
  assert.equal(byTitle['撞名孤作品'].code, 'HAIRUIBO_STORY_E_0906');
  // titles are exactly what they were; the skipped orphan is still an orphan
  assert.equal(service.get(fixture.projectId, c).title, '撞名孤作品');
  assert.deepEqual(
    service.listOrphans(fixture.projectId).map((row) => row.storyId),
    [c],
  );
  // an unlocked work is neither an orphan nor repaired; it goes through the normal lock
  assert.deepEqual(service.listUnlocked(fixture.projectId), [
    { storyId: unlocked.storyId, title: '尚未选择类别' },
  ]);
  assert.equal(service.get(fixture.projectId, unlocked.storyId).collectionId, null);
  // a second run only reports what is still stuck
  assert.deepEqual(
    service.repairOrphans(fixture.projectId).map((row) => [row.title, row.status]),
    [['撞名孤作品', 'SKIPPED']],
  );
});

test('rename propagates both ways: Story → collection and collection → Story', () => {
  const service = new WorkLinkService(fixture.db);
  const made = service.createWithCategory(fixture.projectId, '双向同步', 'MOVIE');
  service.rename(fixture.projectId, made.storyId, '双向同步·甲');
  assert.deepEqual(collectionNames(fixture.db, fixture.projectId), ['双向同步·甲']);
  fixture.db
    .prepare('UPDATE t_character_collection SET name = ? WHERE id = ?')
    .run('双向同步·乙', made.collectionId);
  assert.equal(service.get(fixture.projectId, made.storyId).title, '双向同步·乙');
  // an orphan that was just bound follows the same two triggers
  const storyId = makeOrphan('补绑后同步', 'SHORT_DRAMA');
  const bound = service.setCategory(fixture.projectId, storyId, 'SHORT_DRAMA');
  service.rename(fixture.projectId, storyId, '补绑后同步·改');
  assert.ok(collectionNames(fixture.db, fixture.projectId).includes('补绑后同步·改'));
  fixture.db
    .prepare('UPDATE t_character_collection SET name = ? WHERE id = ?')
    .run('补绑后同步·再改', bound.collectionId);
  assert.equal(service.get(fixture.projectId, storyId).title, '补绑后同步·再改');
});

// ---- bound deletion -----------------------------------------------------------------------------------------

const present = (db, projectId, storyId) => ({
  story: db
    .prepare('SELECT COUNT(*) AS n FROM t_story WHERE id = ? AND deleted_at IS NULL')
    .get(storyId).n,
  link: db.prepare('SELECT COUNT(*) AS n FROM t_work_link WHERE story_id = ?').get(storyId).n,
  collections: db
    .prepare('SELECT COUNT(*) AS n FROM t_character_collection WHERE project_id = ?')
    .get(projectId).n,
  portfolio: new PortfolioProductionService(db)
    .state(projectId)
    .works.filter((w) => w.id === storyId).length,
});

test('deleting a bound work removes the Story, its 作品集 entry, its link and its collection together, and frees the name', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.createWithCategory(fixture.projectId, '待删作品', 'MOVIE');
  const production = new PortfolioProductionService(fixture.db);
  production.createDivision(
    fixture.projectId,
    production.repository.load(fixture.projectId).revision,
    work.storyId,
    '第一幕',
  );
  const check = service.assessDelete(fixture.projectId, work.storyId);
  assert.equal(check.title, '待删作品');
  assert.equal(check.acts, 1);
  assert.equal(check.characters, 0);
  assert.deepEqual(present(fixture.db, fixture.projectId, work.storyId), {
    story: 1,
    link: 1,
    collections: 1,
    portfolio: 1,
  });

  service.deleteWork(fixture.projectId, work.storyId);
  assert.deepEqual(present(fixture.db, fixture.projectId, work.storyId), {
    story: 0,
    link: 0,
    collections: 0,
    portfolio: 0,
  });
  assert.equal(
    production.state(fixture.projectId).divisions.length,
    0,
    'its divisions left with it',
  );
  assert.deepEqual(service.list(fixture.projectId), []);
  // the name is free again, in all three places
  const again = service.createWithCategory(fixture.projectId, '待删作品', 'MOVIE');
  assert.notEqual(again.storyId, work.storyId);
});

test('a work with characters and production content is deleted anyway: everything it owns goes, nothing else', () => {
  const service = new WorkLinkService(fixture.db);
  const production = new PortfolioProductionService(fixture.db);
  const characters = new CharacterService(fixture.db);
  const doomed = service.createWithCategory(fixture.projectId, '有内容作品', 'MOVIE');
  const kept = service.createWithCategory(fixture.projectId, '留下的作品', 'MOVIE');
  for (const work of [doomed, kept]) {
    characters.createCharacter({
      projectId: fixture.projectId,
      collectionId: work.collectionId,
      name: `${work.title}的角色`,
    });
    let saved = production.createDivision(
      fixture.projectId,
      production.repository.load(fixture.projectId).revision,
      work.storyId,
      '第一幕',
    );
    const division = saved.state.divisions.find((item) => item.workId === work.storyId);
    saved = production.createSegment(fixture.projectId, saved.revision, division.id, 6);
    saved = production.createSegment(fixture.projectId, saved.revision, division.id, 5);
    // an archived segment is production history too
    const segment = saved.state.segments.find((item) => item.workId === work.storyId);
    production.deleteSegment(fixture.projectId, saved.revision, segment.id, true);
    fixture.db
      .prepare(
        'INSERT INTO t_work_entry (id, project_id, work_id, library_key, name, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
      )
      .run(
        `entry-${work.storyId}`,
        fixture.projectId,
        work.storyId,
        'EXPRESSION',
        '克制的笑',
        'now',
        'now',
      );
  }
  // side-table rows the work owns (director revision, drafts, a generation plan)
  const owned = production
    .state(fixture.projectId)
    .segments.find((s) => s.workId === doomed.storyId);
  fixture.db
    .prepare(
      'INSERT INTO t_portfolio_draft (id, project_id, segment_id, revision, draft_json, updated_at) VALUES (?,?,?,1,?,?)',
    )
    .run('draft-1', fixture.projectId, owned.id, '{}', 'now');
  fixture.db
    .prepare(
      'INSERT INTO t_execution_task (id, project_id, status, generation_segment_id, workflow_package_id, created_at, updated_at, revision, task_json) VALUES (?,?,?,?,?,?,?,1,?)',
    )
    .run('task-1', fixture.projectId, 'COMPLETED', 'gen-of-doomed', 'pkg', 'now', 'now', '{}');

  const check = service.assessDelete(fixture.projectId, doomed.storyId);
  assert.equal(check.characters, 1);
  assert.ok(
    check.content.timelines >= 1 && check.content.nodes >= 3 && check.content.segments >= 3,
  );
  assert.equal(check.libraryEntries, 1);
  assert.equal('blockers' in check, false, 'nothing blocks a delete any more');

  service.deleteWork(fixture.projectId, doomed.storyId);

  const state = production.state(fixture.projectId);
  const left = (rows) => rows.filter((row) => row.workId === doomed.storyId).length;
  assert.deepEqual(
    [
      state.works.filter((w) => w.id === doomed.storyId).length,
      left(state.divisions),
      left(state.timelines),
      left(state.nodes),
      left(state.segments),
    ],
    [0, 0, 0, 0, 0],
    'the production of the work is gone, archived history included',
  );
  const count = (sql, ...args) => fixture.db.prepare(sql).get(...args).n;
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_story WHERE id = ? AND deleted_at IS NULL', doomed.storyId),
    0,
  );
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_work_link WHERE story_id = ?', doomed.storyId),
    0,
  );
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_character_collection WHERE id = ?', doomed.collectionId),
    0,
  );
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_character WHERE collection_id = ?', doomed.collectionId),
    0,
  );
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_work_entry WHERE work_id = ?', doomed.storyId),
    0,
  );
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_portfolio_draft WHERE segment_id = ?', owned.id),
    0,
  );
  // …and the other work is exactly as it was
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_character WHERE collection_id = ?', kept.collectionId),
    1,
  );
  assert.equal(count('SELECT COUNT(*) AS n FROM t_work_entry WHERE work_id = ?', kept.storyId), 1);
  assert.ok(state.segments.filter((s) => s.workId === kept.storyId).length >= 3);
  assert.equal(service.get(fixture.projectId, kept.storyId).title, '留下的作品');
});

test('a failure in the last step rolls everything back (no half-deleted work)', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.createWithCategory(fixture.projectId, '回滚作品', 'SHORT_DRAMA');
  const before = present(fixture.db, fixture.projectId, work.storyId);
  fixture.db.exec(
    "CREATE TRIGGER t_inject_story_failure BEFORE DELETE ON t_story BEGIN SELECT RAISE(ABORT, 'injected'); END;",
  );
  assert.throws(() => service.deleteWork(fixture.projectId, work.storyId), /injected/);
  fixture.db.exec('DROP TRIGGER t_inject_story_failure');
  assert.deepEqual(present(fixture.db, fixture.projectId, work.storyId), before);
  service.deleteWork(fixture.projectId, work.storyId);
  assert.deepEqual(present(fixture.db, fixture.projectId, work.storyId), {
    story: 0,
    link: 0,
    collections: 0,
    portfolio: 0,
  });
});

test('a work that was never locked (a Story only) is deleted too, and another project cannot delete it', () => {
  const service = new WorkLinkService(fixture.db);
  const work = service.create(fixture.projectId, '未选类别作品');
  assert.throws(
    () => service.deleteWork(fixture.otherId, work.storyId),
    (error) => error.code === 'HAIRUIBO_STORY_E_0001',
  );
  assert.equal(present(fixture.db, fixture.projectId, work.storyId).story, 1);
  service.deleteWork(fixture.projectId, work.storyId);
  assert.equal(present(fixture.db, fixture.projectId, work.storyId).story, 0);
});
