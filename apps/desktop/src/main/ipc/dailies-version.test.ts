import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { expect, it, vi } from 'vitest';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { FILM_PRODUCTION_CHANNELS as C } from '@hairuibo/ipc-contracts';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { registerFilmProductionHandlers } from './film-production-handlers';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, shell: {} }));
vi.mock('../agent/runtime', () => ({ getActiveVoiceEngineCredentials: vi.fn() }));
const handlers = vi.hoisted(() => new Map<string, (arg: unknown) => { take: { assetVersionId: string } }>());
vi.mock('./project-scoped-ipc', () => ({
  defaultProjectScopedDeps: () => ({}),
  createProjectScopedRegistrar: () => ({
    handle: (key: string, _schema: unknown, _opts: unknown, fn: (arg: unknown) => { take: { assetVersionId: string } }) => handlers.set(key, fn),
  }),
}));
const fixture = useWorkspaceFixture();

it('report-35: a take accepts only a version belonging to its active project asset', () => {
  const { db, projectId } = fixture;
  registerFilmProductionHandlers();
  const create = handlers.get(C.DAILIES_CREATE)!;
  const makeAsset = (name: string) => {
    const attr = { mimeType: 'video/mp4', storagePath: name, sizeBytes: 1, hashSha256: 'a'.repeat(64) };
    const asset = new AssetRepository(db).create({ projectId, type: 'VIDEO', name, ...attr });
    const version = new AssetVersionRepository(db).create({ assetId: asset.id, versionNumber: 1, createdByOperation: 'IMPORT', ...attr });
    return { asset, version };
  };
  const a = makeAsset('a.mp4');
  const b = makeAsset('b.mp4');
  const work = new WorkLinkService(db).createWithCategory(projectId, '样片', 'MOVIE');
  const stories = new StoryService(db);
  const act = stories.createAct({ projectId, storyId: work.storyId, title: '第一幕' });
  const sequence = stories.createSequence({ projectId, actId: act.id, title: '段落' });
  const scene = stories.createScene({ projectId, sequenceId: sequence.id, title: '第一场' });
  const request = { projectId, workId: work.storyId, divisionId: scene.id, scope: 'SCENE', assetId: a.asset.id,
    label: 'take', sourceKind: 'IMPORTED' };
  expect(() => create({ db, request: { ...request, assetVersionId: b.version.id } })).toThrow(/版本/u);
  expect(create({ db, request: { ...request, assetVersionId: a.version.id } }).take.assetVersionId).toBe(a.version.id);
});
