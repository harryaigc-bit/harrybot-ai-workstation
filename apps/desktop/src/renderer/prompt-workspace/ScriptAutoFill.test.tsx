/** @vitest-environment jsdom */
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import { byText, press, selectOption, settle } from '../testing/dom-helpers';
import { PromptWorkspaceStore, type PromptPageApi } from './promptWorkspaceStore';
import { setupPrompt } from './testing/prompt-harness';

const rig = setupPrompt();
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;

function baseView(inputKind: 'SCRIPT' | 'NATURAL_LANGUAGE', resultId: string, usePlaceholder = false): PromptWorkspaceView {
  return {
    revision: 2,
    state: {
      schemaVersion: 'hairuibo-prompt-workspace/1',
      projectId: 'p-1',
      configuration: {
        creativeProfile: 'MOVIE',
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      input:
        inputKind === 'SCRIPT'
          ? {
              kind: 'SCRIPT',
              sceneHeadingBlockId: 'hd-1',
              portfolioUnit: { id: 'sc-1', kind: 'SCENE' },
              direction: '',
            }
          : { kind: 'NATURAL_LANGUAGE', text: '雨夜街头' },
      controls: {},
      selection: { storyId: 'st-1', scriptId: 'doc-1', characters: [], assets: [] },
      assetSelections: [],
      materialPlacements: [],
      context: null,
      director: {
        resultId,
        sourceFingerprint: 'fp-1',
        context: {
          schemaVersion: 'hairuibo-prompt-context/1',
          projectId: 'p-1',
          sourceFingerprint: 'fp-1',
          configuration: {
            creativeProfile: 'MOVIE',
            professionalLevel: 'director',
            tokenMode: 'balanced',
            generationMode: 't2v',
            targetModel: 'minimax_h3',
            modelVersion: 'h3',
            outputMode: 'hairuibo_native_h3',
          },
          coreContext: {
            creationText: '第1场 雨夜码头',
            characters: [],
            materials: {},
          },
          gaps: [],
        },
        generationPlanning: [],
        portfolioFill: {
          workId: 'st-1',
          actOrEpisodeId: 'sc-1',
          targets: [
            {
              segmentId: usePlaceholder ? 'beat-plan-1' : 'pf-seg-1',
              sourceRevision: 1,
              durationSeconds: 10,
              startSeconds: 0,
              coreSegmentIds: ['clip-1'],
            },
          ],
        },
        planning: {
          provenance: { contentFingerprint: 'plan-fp-1' },
          directorIR: {
            legacy: {
              segments: [
                {
                  id: 'clip-1',
                  durationSeconds: 10,
                  startSeconds: 0,
                  narrativePurpose: '开场',
                  shots: [{ id: 'shot-1' }],
                },
              ],
            },
          },
        },
      } as unknown as NonNullable<PromptWorkspaceView['state']['director']>,
      executionPackages: [],
      history: {
        needsRegeneration: false,
        origins: {
          'ver-1': {
            projectId: 'p-1',
            resultId,
            configuration: {
              creativeProfile: 'MOVIE',
              professionalLevel: 'director',
              tokenMode: 'balanced',
              generationMode: 't2v',
              targetModel: 'minimax_h3',
              modelVersion: 'h3',
              outputMode: 'hairuibo_native_h3',
            },
          } as unknown as PromptWorkspaceView['state']['history']['origins'][string],
        },
        core: {
          descriptors: [
            {
              variantKey: 'v-1',
              identity: {
                keyVersion: 1,
                sourceScope: 'WORK',
                targetModelId: 'minimax_h3',
                modelVersion: 'h3',
                outputMode: 'hairuibo_native_h3',
                generationMode: 't2v',
              },
              activeVersionId: 'ver-1',
            },
          ] as unknown as PromptWorkspaceView['state']['history']['core']['descriptors'],
          versions: [
            {
              id: 'ver-1',
              shotId: 'shot-1',
              version: 1,
              prompt: '雨夜码头，林知夏亮出银色怀表',
              stale: false,
              legacyVersion: {
                variantKey: 'v-1',
                creation: { userEdited: false },
              },
            } as unknown as PromptWorkspaceView['state']['history']['core']['versions'][number],
          ],
        },
      },
    },
  };
}

describe('SCRIPT mode reference material isolation and auto-fill', () => {
  it('hides left-panel manual material uploads in SCRIPT mode and restores them when switching back to NATURAL_LANGUAGE', async () => {
    await rig.mount(
      (fake) => {
        fake.stories.push({ id: 'st-1', label: '雾港纪事' });
        const doc = {
          id: 'doc-1',
          projectId: 'p-1',
          storyId: 'st-1',
          title: '第一稿',
          documentType: 'MAIN',
          status: 'ACTIVE',
          version: 1,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        };
        Object.assign(fake.api, {
          listScriptDocuments: vi.fn(async () => ({ records: [doc] })),
          getScriptDocument: vi.fn(async () => ({
            document: doc,
            references: [],
            blocks: [
              { id: 'hd-1', index: 0, type: 'SCENE_HEADING', text: '第1场 渡轮站' },
              { id: 'act-1', index: 1, type: 'ACTION', text: '海风吹过。' },
            ],
          })),
        });
      },
      { planning: true },
    );

    // Switch to i2v so NATURAL_LANGUAGE shows manual upload slots, and verify notice is absent.
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'i2v');
    expect(u3().querySelector('[data-od-id="ref-script-mode-notice"]')).toBeNull();
    expect(u3().querySelector('[data-add="image"]')).not.toBeNull();

    await press(u3().querySelector('#btn-params'));
    await act(async () => document.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    await press(byText(document, '.dialog .foot button', '完成'));
    await press(u3().querySelector('[data-od-id="prompt-mode-script"]'));
    await settle();

    expect(u3().querySelector('[data-od-id="script-scene-panel"]')).not.toBeNull();
    expect(u3().querySelector('#prompt-script-work')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-settings-mode-summary"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-inline-refs"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-preview-panel"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="ref-materials"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-task-queue-panel"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"]')).toBeNull();

    // Switch back to manual text creation: full reference materials panel and OutputPanel return.
    await press(u3().querySelector('[data-od-id="prompt-mode-text"]'));
    await settle();
    expect(u3().querySelector('[data-od-id="script-scene-panel"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="ref-materials"] [data-add="image"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"]')).not.toBeNull();
  });

  it('automatically triggers portfolio fill-prompts after SCRIPT generation completes when real segmentIds are present', async () => {
    const view = baseView('SCRIPT', 'res-auto-1');
    const portfolioLoad = vi.fn(async () => ({
      production: { revision: 7, state: {} },
    }));
    const portfolioMutate = vi.fn(async () => ({
      production: { revision: 8, state: {} },
    }));

    const api = {
      getCurrentProjectContext: vi.fn(async () => ({
        projectId: 'p-1',
        sessionId: 's-1',
        readOnly: false,
        projectRoot: '',
        projectDbPath: '',
        openedAt: '',
        projectFormatVersion: 1,
      })),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
      promptWorkspace: {
        LOAD: vi.fn(async () => view),
        MODEL_OPTIONS: vi.fn(async () => ({
          planning: [{ id: 'plan-1', providerId: 'prov', label: 'Model', available: true }],
          targets: [],
        })),
        SOURCE_OPTIONS: vi.fn(async () => ({
          stories: [],
          scripts: [],
          scenes: [],
          characters: [],
          assets: [],
        })),
        GENERATE: vi.fn(async () => view),
        COMPILE: vi.fn(async () => view),
      },
      portfolio: {
        LOAD: portfolioLoad,
        MUTATE: portfolioMutate,
      },
    } as unknown as PromptPageApi;

    const store = new PromptWorkspaceStore(api);
    await store.init();
    await store.generate();

    expect(portfolioLoad).toHaveBeenCalledTimes(1);
    expect(portfolioMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p-1',
        revision: 7,
        command: {
          action: 'fill-prompts',
          workId: 'st-1',
          actOrEpisodeId: 'sc-1',
          resultId: 'res-auto-1',
          versionIds: ['ver-1'],
          mode: 'update-existing',
        },
      }),
    );
    expect(store.getState().callLog.status).toBe('done');
    expect(store.getState().callLog.lines.some((line) => line.text.includes('自动导入作品集并补齐'))).toBe(true);
  });

  it('skips placeholder beat-plan segmentIds and treats auto-fill rejection as non-fatal', async () => {
    const placeholderView = baseView('SCRIPT', 'res-placeholder', true);
    const portfolioMutatePlaceholder = vi.fn();
    const storeA = new PromptWorkspaceStore({
      getCurrentProjectContext: vi.fn(async () => ({
        projectId: 'p-1',
        sessionId: 's-1',
        readOnly: false,
        projectRoot: '',
        projectDbPath: '',
        openedAt: '',
        projectFormatVersion: 1,
      })),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
      promptWorkspace: {
        LOAD: vi.fn(async () => placeholderView),
        MODEL_OPTIONS: vi.fn(async () => ({
          planning: [{ id: 'plan-1', providerId: 'prov', label: 'Model', available: true }],
          targets: [],
        })),
        SOURCE_OPTIONS: vi.fn(async () => ({
          stories: [],
          scripts: [],
          scenes: [],
          characters: [],
          assets: [],
        })),
        GENERATE: vi.fn(async () => placeholderView),
        COMPILE: vi.fn(async () => placeholderView),
      },
      portfolio: {
        LOAD: vi.fn(),
        MUTATE: portfolioMutatePlaceholder,
      },
    } as unknown as PromptPageApi);

    await storeA.init();
    await storeA.generate();
    expect(portfolioMutatePlaceholder).not.toHaveBeenCalled();

    const realView = baseView('SCRIPT', 'res-real-err');
    const storeB = new PromptWorkspaceStore({
      getCurrentProjectContext: vi.fn(async () => ({
        projectId: 'p-1',
        sessionId: 's-1',
        readOnly: false,
        projectRoot: '',
        projectDbPath: '',
        openedAt: '',
        projectFormatVersion: 1,
      })),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
      promptWorkspace: {
        LOAD: vi.fn(async () => realView),
        MODEL_OPTIONS: vi.fn(async () => ({
          planning: [{ id: 'plan-1', providerId: 'prov', label: 'Model', available: true }],
          targets: [],
        })),
        SOURCE_OPTIONS: vi.fn(async () => ({
          stories: [],
          scripts: [],
          scenes: [],
          characters: [],
          assets: [],
        })),
        GENERATE: vi.fn(async () => realView),
        COMPILE: vi.fn(async () => realView),
      },
      portfolio: {
        LOAD: vi.fn(async () => ({ production: { revision: 3, state: {} } })),
        MUTATE: vi.fn(async () => {
          throw new Error('simulated portfolio failure');
        }),
      },
    } as unknown as PromptPageApi);

    await storeB.init();
    await storeB.generate();
    expect(storeB.getState().callLog.status).toBe('done');
    expect(storeB.getState().error).toBeNull();
  });
});
