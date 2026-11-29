import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { PortfolioProductionService } from '@hairuibo/portfolio-production';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { PortfolioMainService } from './portfolio-main-service';
const fixture = useWorkspaceFixture();
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Fixture entity missing.');
  return value;
}
it('Main restores business before separate Workspace/draft, rejects borrowed nested parents and never writes Prompt facts into navigation', async () => {
  const registry = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: join(fixture.root, 'registry'),
  });
  registry.connect();
  try {
    expect(
      new MigrationRunner().run(
        registry.getDb(),
        getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY),
      ).errors,
    ).toEqual([]);
    const production = new PortfolioProductionService(fixture.db);
    let saved = production.createWork(fixture.projectId, 0, 'SHORT_DRAMA', '短剧作品');
    const workId = required(saved.state.works[0]).id;
    saved = production.createDivision(fixture.projectId, saved.revision, workId, '第一集');
    const actOrEpisodeId = required(saved.state.divisions[0]).id;
    saved = production.createSegment(fixture.projectId, saved.revision, actOrEpisodeId, 1200);
    const segmentId = required(saved.state.segments[0]).id;
    const scope = {
      projectId: fixture.projectId,
      sessionId: 'workspace-session',
      revision: 0,
      requestId: randomUUID(),
    };
    const service = new PortfolioMainService({
      db: fixture.db,
      registryDb: registry.getDb(),
      projectRoot: fixture.root,
      current: () => ({ ...scope, readOnly: false }),
      execution: async () => {
        throw new Error('No model selected.');
      },
    });
    const workspace = {
      ...createPortfolioWorkspace(fixture.projectId, workId, actOrEpisodeId),
      platform: 'SHORT_DRAMA' as const,
      route: 'PRODUCTION' as const,
      selectedSegmentId: segmentId,
      managementOpen: true,
      scrollTop: 120,
      timelineScrollLeft: 40,
    };
    const written = await service.run('hairuibo:portfolio:workspace-save', {
      ...scope,
      state: workspace,
    });
    expect(written.revision).toBe(1);
    const restored = await service.run('hairuibo:portfolio:workspace-load', {
      ...scope,
      latest: true,
    });
    expect(restored?.state).toEqual(workspace);
    const draft = {
      schemaVersion: 'hairuibo-portfolio-draft/1' as const,
      projectId: fixture.projectId,
      workId,
      actOrEpisodeId,
      segmentId,
      nodeId: required(saved.state.nodes[0]).id,
      label: '未提交修改',
      durationSeconds: 1400,
    };
    await service.run('hairuibo:portfolio:draft-save', {
      ...scope,
      workId,
      actOrEpisodeId,
      segmentId,
      state: draft,
    });
    expect(
      (
        await service.run('hairuibo:portfolio:draft-load', {
          ...scope,
          workId,
          actOrEpisodeId,
          segmentId,
        })
      )?.state,
    ).toEqual(draft);
    await expect(
      service.run('hairuibo:portfolio:draft-save', {
        ...scope,
        revision: 1,
        workId,
        actOrEpisodeId,
        segmentId,
        state: { ...draft, segmentId: randomUUID() },
      }),
    ).rejects.toBeDefined();
    await expect(
      service.run('hairuibo:portfolio:workspace-save', {
        ...scope,
        revision: 1,
        state: { ...workspace, prompt: 'forbidden replacement facts' },
      }),
    ).rejects.toBeDefined();
    expect(production.repository.load(fixture.projectId)).toEqual(saved);
    expect(saved.state.divisions[0]?.kind).toBe('EPISODE');
    expect(saved.state.segments[0]?.durationSeconds).toBe(1200);
    expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
  } finally {
    registry.disconnect();
  }
});
