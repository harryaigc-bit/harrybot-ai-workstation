import { describe, expect, it } from 'vitest';
import { creativeReplyPatchesSchema } from '@hairuibo/shared-types';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { validateCreativeBindings } from './creative-candidates';
import { creativeEntityRevisions } from './creative-pack-contract';
import { readExchangeSnapshot } from './export-creative-pack';

describe('candidate bindings before preview', () => {
  const fixture = useWorkspaceFixture();

  it('rejects a scene moved to another act and ambiguous duplicate updates', () => {
    const { db, projectId } = fixture;
    const { storyId } = new WorkLinkService(db).createWithCategory(projectId, '结构夹具', 'MOVIE');
    const stories = new StoryService(db);
    const act = stories.createAct({ projectId, storyId, title: '第一幕' });
    const other = stories.createAct({ projectId, storyId, title: '第二幕' });
    const sequence = stories.createSequence({ projectId, actId: act.id, title: '第一序列' });
    const scene = stories.createScene({ projectId, sequenceId: sequence.id, title: '样本场' });
    const snapshot = readExchangeSnapshot(db, projectId, storyId).snapshot;
    const revisions = creativeEntityRevisions(snapshot);
    const entity = {
      op: 'upsert', sceneId: scene.id, parentContainerRef: act.id, sceneCode: '1', title: '样本场',
      location: '码头', intExt: '外', timeOfDay: '夜', summary: '举灯', purpose: '发现信号', beats: ['举灯'],
    };
    const validate = (scenes: unknown[]) => validateCreativeBindings(snapshot,
      creativeReplyPatchesSchema.parse({ outlinePatch: { scenes } }), revisions, { [scene.id]: revisions[scene.id]! });
    expect(() => validate([{ ...entity, parentContainerRef: other.id }])).toThrow(/断链|所属/u);
    expect(() => validate([entity, entity])).toThrow(/重复/u);
    expect(() => validate([entity])).not.toThrow();
  });
});
