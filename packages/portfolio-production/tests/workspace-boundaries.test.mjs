import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPortfolioWorkspace, assertPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { PortfolioWorkspaceRepository } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
const fixture = useWorkspaceFixture();
test('workspace enums reject coercible JSON arrays instead of accepting non-string UI state', () => {
  const state = createPortfolioWorkspace(fixture.projectId);
  for (const patch of [
    { platform: ['MOVIE'] },
    { route: ['WORK_LIST'] },
    { expandedPanels: [['PROMPT']] },
  ])
    assert.throws(() => assertPortfolioWorkspace({ ...state, ...patch }, fixture.projectId), {
      code: 'HAIRUIBO_PTF_E_0001',
    });
});
test('last visited context restores the latest successful save even after wall-clock rollback', () => {
  const repo = new PortfolioWorkspaceRepository(fixture.db);
  const state = createPortfolioWorkspace(fixture.projectId);
  repo.save(fixture.projectId, state, 0);
  fixture.db
    .prepare("UPDATE t_portfolio_workspace SET updated_at='2030-01-01T00:00:00.000Z'")
    .run();
  const saved = repo.save(fixture.projectId, { ...state, route: 'WORK_LIST' }, 1);
  assert.ok(saved.updatedAt > '2030-01-01T00:00:00.000Z');
  assert.equal(repo.loadLatest(fixture.projectId).state.route, 'WORK_LIST');
});
