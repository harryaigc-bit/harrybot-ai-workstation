import { describe, expect, it } from 'vitest';
import type { PromptSourceFacts } from './fact-contract';
import { resolvePromptAssets } from './asset-bridge';
import { withCharacterLookReferences } from './character-look-guidance';
import type { WorkspacePromptContext } from './context-adapter';

describe('Tier 1 & Tier 3 reference image pipeline (pure JS)', () => {
  it('withCharacterLookReferences drops character-sheet images when skipCharacterSheetImages is true while keeping non-character images and look prose', () => {
    const charMedia = {
      kind: 'image' as const,
      mimeType: 'image/png',
      data: 'CHAR_SHEET_BASE64',
    };
    const sceneMedia = {
      kind: 'image' as const,
      mimeType: 'image/png',
      data: 'SCENE_REF_BASE64',
    };
    const context = {
      coreContext: {
        characters: [
          {
            characterId: 'char-1',
            displayName: '林知夏',
            currentState: '雨夜便装',
            clothing: '深灰风衣',
          },
        ],
        materials: {
          referenceImages: [
            {
              materialId: 'mat-char',
              kind: 'image',
              subjectBindings: ['char-1'],
              referencePurpose: 'appearance',
              modelInput: charMedia,
            },
            {
              materialId: 'mat-scene',
              kind: 'image',
              subjectBindings: [],
              referencePurpose: 'environment',
              modelInput: sceneMedia,
            },
          ],
        },
      },
    } as unknown as WorkspacePromptContext;

    const req = {
      purpose: 'director_plan' as const,
      responseFormat: 'json' as const,
      systemPrompt: 'sys',
      prompt: 'plan script scene',
      attachments: [charMedia, sceneMedia],
    };

    const fullReq = withCharacterLookReferences(req, context, true);
    expect(fullReq.attachments).toHaveLength(2);
    expect(fullReq.prompt).toContain('深灰风衣');

    const scriptModeReq = withCharacterLookReferences(req, context, true, {
      skipCharacterSheetImages: true,
    });
    expect(scriptModeReq.attachments).toEqual([sceneMedia]);
    expect(scriptModeReq.prompt).toContain('深灰风衣');
    expect(scriptModeReq.prompt).toContain('林知夏');
  });

  it('resolvePromptAssets falls back to metadata.generationPrompt when asset.description is null', async () => {
    const assetId = '11111111-1111-4111-8111-111111111111';
    const facts = {
      project: {
        source: { projectId: 'proj-1', sourceType: 'project', sourceId: 'proj-1', revision: '1' },
        value: { id: 'proj-1', name: 'Demo' },
      },
      characters: [],
      assets: [
        {
          source: { projectId: 'proj-1', sourceType: 'project', sourceId: assetId, revision: 'v1' },
          value: {
            asset: {
              assetId,
              projectId: 'proj-1',
              name: 'ferry.png',
              description: null,
              mimeType: 'image/png',
              hashSha256: 'abc123',
              currentVersionId: 'ver-1',
              lifecycleState: 'ACTIVE',
              deletedAt: null,
              metadata: { generationPrompt: '暴雨夜霓虹渡轮码头远景' },
            },
            version: { id: 'ver-1', assetId },
          },
        },
      ],
      actions: [],
      expressions: [],
      dialogues: [],
      idioms: [],
      anchors: [],
      blocking: [],
      places: [],
      routes: [],
      requiredFacts: [],
    } as unknown as PromptSourceFacts;

    const bridge = await resolvePromptAssets(facts, [
      { owner: 'asset', id: assetId, type: 'image', role: { role: 'subject', purpose: '环境参考图' } },
    ]);
    expect(bridge.materials[0]?.description).toBe('暴雨夜霓虹渡轮码头远景');
  });
});
