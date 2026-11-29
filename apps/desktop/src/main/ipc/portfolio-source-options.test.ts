import { describe, expect, it, vi } from 'vitest';
import type { DatabaseClient } from '@hairuibo/database';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';

const mockState = vi.hoisted(() => ({
  characters: [] as { id: string; name: string }[],
  assets: [] as { id: string; name: string; mimeType: string; type: string; lifecycleState: string; deletedAt: string | null }[],
  assetById: new Map<string, { id: string; name: string; mimeType: string; type: string; lifecycleState: string; deletedAt: string | null }>(),
  locations: [] as { id: string; name: string; coverAssetRef?: { assetId: string } }[],
  scriptDocsByStory: new Map<string, { id: string; status: string; documentType: string }[]>(),
  scriptBlocksByDoc: new Map<string, { id: string; type: string; index: number; text: string }[]>(),
  canonicalHistory: null as unknown,
}));

vi.mock('@hairuibo/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@hairuibo/database')>();
  return {
    ...actual,
    LocationRepository: class {
      findByProjectId() {
        return { records: mockState.locations };
      }
    },
  };
});

vi.mock('@hairuibo/screenplay-engine', () => ({
  ScriptService: class {
    listDocumentsByStory(_projectId: string, storyId: string) {
      return mockState.scriptDocsByStory.get(storyId) ?? [];
    }
    getDocumentWithBlocks(docId: string) {
      return { blocks: mockState.scriptBlocksByDoc.get(docId) ?? [] };
    }
  },
}));

vi.mock('@hairuibo/character-core', () => ({
  CharacterService: class {
    listCharacters() {
      return mockState.characters;
    }
  },
}));

vi.mock('@hairuibo/asset-core', () => ({
  AssetRepository: class {
    list() {
      return { records: [...mockState.assets] };
    }
    findByIdAndProject(assetId: string) {
      return mockState.assetById.get(assetId) ?? null;
    }
  },
}));

vi.mock('@hairuibo/prompt-workspace', () => ({
  PromptWorkspaceRepository: class {
    async load() {
      return mockState.canonicalHistory ? { state: { history: mockState.canonicalHistory } } : null;
    }
  },
}));

import { readPortfolioSources } from './portfolio-source-options';

describe('readPortfolioSources bulk SQL queries', () => {
  it('uses O(1) bulk queries instead of N+1 loops across assets, characters, refs, and scenes', async () => {
    mockState.characters = Array.from({ length: 10 }, (_, idx) => ({
      id: `char-${idx}`,
      name: `角色${idx}`,
    }));
    mockState.assets = Array.from({ length: 25 }, (_, idx) => ({
      id: `asset-${idx}`,
      name: `素材${idx}`,
      mimeType: 'image/png',
      type: 'IMAGE',
      lifecycleState: 'ACTIVE',
      deletedAt: null,
    }));
    mockState.assetById = new Map(mockState.assets.map((a) => [a.id, a]));
    mockState.locations = [{ id: 'loc-1', name: '夜雨码头', coverAssetRef: { assetId: 'asset-2' } }];
    mockState.scriptDocsByStory = new Map();
    mockState.scriptBlocksByDoc = new Map();
    mockState.canonicalHistory = null;

    const sqlLog: string[] = [];
    const fakeDb = {
      prepare(sql: string) {
        sqlLog.push(sql);
        return {
          all() {
            if (sql.includes('FROM t_asset_reference') && sql.includes('target_type IN')) {
              return [
                {
                  assetId: 'asset-0',
                  targetType: 'CHARACTER_STATE',
                  targetId: 'state-char-0',
                  role: 'TURNAROUND',
                },
                {
                  assetId: 'asset-1',
                  targetType: 'CHARACTER_STATE',
                  targetId: 'state-char-1',
                  role: 'FACE_CLOSEUP',
                },
                {
                  assetId: 'asset-2',
                  targetType: 'LOCATION',
                  targetId: 'loc-1',
                  role: 'REF',
                },
                {
                  assetId: 'asset-3',
                  targetType: 'SCENE',
                  targetId: 'sc-0',
                  role: 'REF',
                },
              ];
            }
            if (sql.includes('FROM t_character_state')) {
              return mockState.characters.flatMap((c) => [
                { id: `state-${c.id}`, characterId: c.id, name: '常服' },
                { id: `state2-${c.id}`, characterId: c.id, name: '战损' },
              ]);
            }
            if (sql.includes('target_type = \'WORK_ENTRY\'')) {
              return [
                // asset-0 is already CHARACTER_STATE, COVER overwrites it; asset-10 is new from work entry.
                { assetId: 'asset-0', role: 'COVER', entryId: 'we-1', libraryKey: 'SCENE', name: '主封面' },
                { assetId: 'asset-1', role: 'REF', entryId: 'we-2', libraryKey: 'PROP', name: '普通道具' },
              ];
            }
            if (sql.includes('FROM t_story WHERE')) {
              return [{ id: 'work-1', title: '长街灯火' }];
            }
            if (sql.includes('FROM t_story_act WHERE')) {
              return [{ id: 'act-1', title: '第一幕' }];
            }
            if (sql.includes('FROM t_story_scene')) {
              return Array.from({ length: 15 }, (_, idx) => ({
                id: `sc-${idx}`,
                title: `第${idx + 1}场`,
                location: '老街',
                timeOfDay: 'NIGHT',
                summary: null,
              }));
            }
            if (sql.includes('FROM t_asset_version')) {
              return [
                { assetId: 'asset-0', id: 'ver-0-2' },
                { assetId: 'asset-0', id: 'ver-0-1' },
                { assetId: 'asset-5', id: 'ver-5-1' },
              ];
            }
            return [];
          },
        };
      },
    } as unknown as ReturnType<DatabaseClient['getDb']>;

    const state: PortfolioProductionState = {
      schemaVersion: 'hairuibo-portfolio-production/1',
      projectId: 'proj-1',
      works: [
        { id: 'work-1', projectId: 'proj-1', kind: 'MOVIE' },
        { id: 'work-missing', projectId: 'proj-1', kind: 'MOVIE' },
      ],
      divisions: [
        { id: 'act-1', projectId: 'proj-1', workId: 'work-1', kind: 'ACT' },
        { id: 'act-missing', projectId: 'proj-1', workId: 'work-1', kind: 'ACT' },
        ...Array.from({ length: 15 }, (_, idx) => ({
          id: `sc-${idx}`,
          projectId: 'proj-1',
          workId: 'work-1',
          kind: 'SCENE' as const,
          parentActId: 'act-1',
        })),
        { id: 'sc-missing', projectId: 'proj-1', workId: 'work-1', kind: 'SCENE', parentActId: 'act-1' },
      ],
      timelines: [],
      nodes: [],
      segments: [],
      characterBindings: [],
      shots: [],
      promptBindings: [],
      executionPackages: [],
      videoResults: [],
    } as unknown as PortfolioProductionState;

    const result = await readPortfolioSources(fakeDb, state);

    // Bounded bulk queries regardless of 25 assets / 20 states / 15 scenes.
    expect(sqlLog.length).toBeLessThanOrEqual(8);
    expect(sqlLog.some((s) => s.includes('FROM t_asset_version'))).toBe(true);
    expect(sqlLog.some((s) => s.includes('FROM t_character_state'))).toBe(true);
    expect(sqlLog.some((s) => s.includes('FROM t_asset_reference'))).toBe(true);

    // Asset versions & metadata precedence preserved.
    expect(result.assets.find((a) => a.id === 'asset-0')?.versionIds).toEqual(['ver-0-2', 'ver-0-1']);
    expect(result.assets.find((a) => a.id === 'asset-5')?.versionIds).toEqual(['ver-5-1']);
    expect(result.assetMeta?.['asset-0']).toEqual({
      kind: 'SCENE',
      ownerName: '主封面',
      roleLabel: '场景设定图',
      entryId: 'we-1',
    });
    // Non-COVER work entry does NOT overwrite CHARACTER_STATE.
    expect(result.assetMeta?.['asset-1']).toEqual({
      kind: 'CHARACTER',
      ownerName: '角色1',
      stateName: '常服',
      roleLabel: '面部特写',
      isTurnaround: false,
    });
    expect(result.assetMeta?.['asset-2']?.roleLabel).toBe('场景封面图');
    expect(result.assetMeta?.['asset-3']).toEqual({
      kind: 'SCENE',
      ownerName: '第1场',
      roleLabel: '场次参考图',
    });

    // Missing story / act / scene resolve as sourceGap: true.
    expect(result.works).toEqual([
      { id: 'work-1', title: '长街灯火', sourceGap: false },
      { id: 'work-missing', title: '来源已删除', sourceGap: true },
    ]);
    expect(result.divisions.find((d) => d.id === 'act-missing')).toEqual({
      id: 'act-missing',
      workId: 'work-1',
      title: '来源已删除',
      sourceGap: true,
    });
    expect(result.divisions.find((d) => d.id === 'sc-missing')).toEqual({
      id: 'sc-missing',
      workId: 'work-1',
      title: '来源已删除',
      sourceGap: true,
    });
    expect(result.characters[0]?.states).toHaveLength(2);
  });

  it('populates stateName, sceneNumbers, and stateNote on multi-state WORK_ENTRY assets', async () => {
    mockState.characters = [];
    mockState.locations = [];
    mockState.scriptDocsByStory = new Map();
    mockState.scriptBlocksByDoc = new Map();
    mockState.canonicalHistory = null;
    mockState.assets = [
      {
        id: 'asset-alley-cover',
        name: '大门默认.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        lifecycleState: 'ACTIVE',
        deletedAt: null,
      },
      {
        id: 'asset-alley-newyear',
        name: '除夕红灯笼.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        lifecycleState: 'ACTIVE',
        deletedAt: null,
      },
    ];
    mockState.assetById = new Map(mockState.assets.map((a) => [a.id, a]));

    const fakeDb = {
      prepare(sql: string) {
        return {
          all() {
            if (sql.includes("target_type = 'WORK_ENTRY'")) {
              return [
                {
                  assetId: 'asset-alley-cover',
                  role: 'COVER',
                  entryId: 'we-alley',
                  libraryKey: 'SCENE',
                  name: '栖霞里老街与19号院黑木大门',
                  context: JSON.stringify({
                    stage: '日常日景',
                    scenes: [3],
                    note: '青苔石阶与沉稳黑木大门',
                  }),
                  assetName: '大门默认.png',
                  assetDescription: null,
                },
                {
                  assetId: 'asset-alley-newyear',
                  role: 'REFERENCE',
                  entryId: 'we-alley',
                  libraryKey: 'SCENE',
                  name: '栖霞里老街与19号院黑木大门',
                  context: JSON.stringify({
                    stage: '除夕夜·红灯笼壁画',
                    scenes: [21, 22],
                    note: '门挂双排红灯笼',
                  }),
                  assetName: '除夕红灯笼.png',
                  assetDescription: null,
                },
              ];
            }
            if (sql.includes('FROM t_asset_version')) {
              return [
                { assetId: 'asset-alley-cover', id: 'ver-cover' },
                { assetId: 'asset-alley-newyear', id: 'ver-newyear' },
              ];
            }
            return [];
          },
        };
      },
    } as unknown as ReturnType<DatabaseClient['getDb']>;

    const state: PortfolioProductionState = {
      schemaVersion: 'hairuibo-portfolio-production/1',
      projectId: 'proj-1',
      works: [],
      divisions: [],
      timelines: [],
      nodes: [],
      segments: [],
      characterBindings: [],
      shots: [],
      promptBindings: [],
      executionPackages: [],
      videoResults: [],
    } as unknown as PortfolioProductionState;

    const result = await readPortfolioSources(fakeDb, state);

    expect(result.assetMeta?.['asset-alley-cover']).toEqual({
      kind: 'SCENE',
      ownerName: '栖霞里老街与19号院黑木大门',
      roleLabel: '场景设定图',
      entryId: 'we-alley',
      stateName: '日常日景',
      sceneNumbers: [3],
      stateNote: '青苔石阶与沉稳黑木大门',
    });
    expect(result.assetMeta?.['asset-alley-newyear']).toEqual({
      kind: 'SCENE',
      ownerName: '栖霞里老街与19号院黑木大门',
      roleLabel: '场景设定图',
      entryId: 'we-alley',
      stateName: '除夕夜·红灯笼壁画',
      sceneNumbers: [21, 22],
      stateNote: '门挂双排红灯笼',
    });
  });
});
