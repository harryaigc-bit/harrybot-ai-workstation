import { expect, it } from 'vitest';
import {
  PortfolioProductionService,
  PortfolioDraftRepository,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { runPortfolioCommand } from './portfolio-commands';
import { validatePortfolioRequest } from './portfolio-request-guard';
const fixture = useWorkspaceFixture();
it('successful typed node edit consumes its exact draft atomically; newer drafts roll back the business edit', async () => {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '作品');
  const workId = saved.state.works[0]!.id;
  saved = production.createDivision(fixture.projectId, saved.revision, workId, '幕');
  const actOrEpisodeId = saved.state.divisions[0]!.id;
  saved = production.createSegment(fixture.projectId, saved.revision, actOrEpisodeId, 20);
  const segmentId = saved.state.segments[0]!.id,
    nodeId = saved.state.nodes[1]!.id;
  const drafts = new PortfolioDraftRepository(fixture.db);
  const draft = {
    schemaVersion: 'hairuibo-portfolio-draft/1' as const,
    projectId: fixture.projectId,
    workId,
    actOrEpisodeId,
    segmentId,
    nodeId,
    label: '已编辑',
    timeSeconds: 5,
  };
  const first = drafts.save(fixture.projectId, draft, 0);
  const env = {
    db: fixture.db,
    registryDb: fixture.db,
    projectRoot: fixture.root,
    guard: () => {},
    execution: async () => {
      throw new Error('unused');
    },
  };
  const scope = {
    projectId: fixture.projectId,
    revision: saved.revision,
    sessionId: 'test',
    requestId: crypto.randomUUID(),
  };
  const command = {
    action: 'edit-node' as const,
    workId,
    actOrEpisodeId,
    nodeId,
    patch: { label: draft.label, timeSeconds: 5 },
    consumeDraft: { segmentId, revision: first.revision },
  };
  validatePortfolioRequest('hairuibo:portfolio:mutate', { ...scope, command });
  saved = await runPortfolioCommand(env, scope, command);
  expect(drafts.load(fixture.projectId, segmentId)).toBeNull();
  const second = drafts.save(fixture.projectId, { ...draft, timeSeconds: 8 }, 0);
  drafts.save(fixture.projectId, { ...draft, timeSeconds: 9 }, second.revision);
  await expect(
    runPortfolioCommand(
      env,
      { ...scope, revision: saved.revision },
      {
        ...command,
        patch: { timeSeconds: 8 },
        consumeDraft: { segmentId, revision: second.revision },
      },
    ),
  ).rejects.toBeDefined();
  expect(production.repository.load(fixture.projectId)).toEqual(saved);
  expect(drafts.load(fixture.projectId, segmentId)?.state.timeSeconds).toBe(9);
});
