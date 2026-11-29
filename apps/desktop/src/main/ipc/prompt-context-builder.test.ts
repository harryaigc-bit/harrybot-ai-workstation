import { describe, expect, it } from 'vitest';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import type { PromptFactSelection } from '@hairuibo/prompt-domain';
import {
  scopeSelectionToPortfolioSegment,
  scopeSelectionToPortfolioSegments,
} from './prompt-context-builder';

function makeProduction(
  segmentOverrides: Partial<PortfolioProductionState['segments'][number]>,
  characterBindings: PortfolioProductionState['characterBindings'] = [],
): PortfolioProductionState {
  return {
    schemaVersion: 'hairuibo-portfolio-production/1',
    projectId: 'proj-1',
    works: [{ id: 'work-1', projectId: 'proj-1', kind: 'MOVIE' }],
    divisions: [{ id: 'scene-1', projectId: 'proj-1', workId: 'work-1', kind: 'SCENE' }],
    timelines: [],
    nodes: [],
    segments: [
      {
        id: 'seg-1',
        projectId: 'proj-1',
        workId: 'work-1',
        actOrEpisodeId: 'scene-1',
        timelineId: 'tl-1',
        startNodeId: 'n-0',
        endNodeId: 'n-1',
        order: 0,
        durationSeconds: 13,
        sourceRevision: 1,
        state: 'ACTIVE',
        ...segmentOverrides,
      },
    ],
    promptBindings: [],
    characterBindings,
    shots: [],
    shotPromptBindings: [],
    generationSegments: [],
    packageBindings: [],
    results: [],
  };
}

const resolvedSceneSelection: PromptFactSelection = {
  storyId: 'work-1',
  scriptId: 'script-1',
  sceneId: 'scene-1',
  characters: [
    { characterId: 'char-zhou', stateId: 'state-zhou-scene1' },
    { characterId: 'char-chen', stateId: 'state-chen-scene1' },
    { characterId: 'char-su', stateId: 'state-su-default' },
  ],
  assets: [],
};

const readers = {
  character: (_projectId: string, characterId: string) =>
    ({ state: { id: `default-${characterId}` } }) as never,
  characterCandidates: () => [
    { id: 'char-zhou', name: '周建国', aliases: '老周' },
    { id: 'char-chen', name: '陈默', aliases: null },
    { id: 'char-su', name: '苏婉青', aliases: null },
  ],
};

describe('scopeSelectionToPortfolioSegment', () => {
  it('returns empty characters when plannedCharacters is empty and there are no explicit bindings', () => {
    const production = makeProduction({ plannedCharacters: [] });
    const scoped = scopeSelectionToPortfolioSegment(
      'proj-1',
      'seg-1',
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(scoped.characters).toEqual([]);
  });

  it('scopes to only matched plannedCharacters while preserving scene-pinned stateId', () => {
    const production = makeProduction({ plannedCharacters: ['周建国'] });
    const scoped = scopeSelectionToPortfolioSegment(
      'proj-1',
      'seg-1',
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(scoped.characters).toEqual([
      { characterId: 'char-zhou', stateId: 'state-zhou-scene1' },
    ]);
  });

  it('honors explicit non-scene-cast characterBindings and bound stateId even if plannedCharacters is empty', () => {
    const production = makeProduction(
      { plannedCharacters: [] },
      [
        {
          id: 'cb-1',
          projectId: 'proj-1',
          workId: 'work-1',
          actOrEpisodeId: 'scene-1',
          segmentId: 'seg-1',
          characterId: 'char-chen',
          role: '主角',
          usage: '手工绑定',
          stateId: 'state-chen-manual',
          selectedAssetIds: [],
          state: 'ACTIVE',
          provenance: { sourceId: 'manual', sourceRevision: '1', createdAt: '2026-11-23T00:00:00Z', confirmed: true },
        },
        {
          id: 'cb-2',
          projectId: 'proj-1',
          workId: 'work-1',
          actOrEpisodeId: 'scene-1',
          segmentId: 'seg-1',
          characterId: 'char-su',
          role: '主角',
          usage: '本场出场',
          stateId: 'state-su-default',
          selectedAssetIds: [],
          state: 'ACTIVE',
          provenance: { sourceId: 'scene', sourceRevision: '1', createdAt: '2026-11-23T00:00:00Z', confirmed: true },
        },
      ],
    );
    const scoped = scopeSelectionToPortfolioSegment(
      'proj-1',
      'seg-1',
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(scoped.characters).toEqual([
      { characterId: 'char-chen', stateId: 'state-chen-manual' },
    ]);
  });

  it('keeps full scene cast for unsegmented legacy segments with no explicit bindings', () => {
    const production = makeProduction(
      {},
      [
        {
          id: 'cb-scene-1',
          projectId: 'proj-1',
          workId: 'work-1',
          actOrEpisodeId: 'scene-1',
          segmentId: 'seg-1',
          characterId: 'char-zhou',
          role: '主角',
          usage: '本场出场',
          stateId: 'state-zhou-scene1',
          selectedAssetIds: [],
          state: 'ACTIVE',
          provenance: { sourceId: 'scene', sourceRevision: '1', createdAt: '2026-11-23T00:00:00Z', confirmed: true },
        },
      ],
    );
    const scoped = scopeSelectionToPortfolioSegment(
      'proj-1',
      'seg-1',
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(scoped.characters).toEqual(resolvedSceneSelection.characters);
  });

  it('scopes a contiguous segment range to the union of target segment casts and falls back if any target is unscoped', () => {
    const production = makeProduction({ plannedCharacters: ['周建国'] });
    production.segments.push(
      {
        id: 'seg-2',
        projectId: 'proj-1',
        workId: 'work-1',
        actOrEpisodeId: 'scene-1',
        timelineId: 'tl-1',
        startNodeId: 'n-1',
        endNodeId: 'n-2',
        order: 1,
        durationSeconds: 10,
        sourceRevision: 1,
        state: 'ACTIVE',
        plannedCharacters: ['陈默'],
      },
      {
        id: 'seg-3',
        projectId: 'proj-1',
        workId: 'work-1',
        actOrEpisodeId: 'scene-1',
        timelineId: 'tl-1',
        startNodeId: 'n-2',
        endNodeId: 'n-3',
        order: 2,
        durationSeconds: 8,
        sourceRevision: 1,
        state: 'ACTIVE',
      },
    );

    const unionScoped = scopeSelectionToPortfolioSegments(
      'proj-1',
      ['seg-1', 'seg-2'],
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(unionScoped.characters).toEqual([
      { characterId: 'char-zhou', stateId: 'state-zhou-scene1' },
      { characterId: 'char-chen', stateId: 'state-chen-scene1' },
    ]);

    const fallbackScoped = scopeSelectionToPortfolioSegments(
      'proj-1',
      ['seg-1', 'seg-3'],
      resolvedSceneSelection,
      production,
      readers,
    );
    expect(fallbackScoped.characters).toEqual(resolvedSceneSelection.characters);
  });
});
