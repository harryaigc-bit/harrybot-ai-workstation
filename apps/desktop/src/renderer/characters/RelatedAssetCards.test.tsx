// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { RelatedAssetCards } from './RelatedAssetCards';
import type { StateAssetsApi } from './use-state-assets';

it('opens in-app categorized asset modal on empty related card click and supports external file import', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => 'blob:mock-image');
  URL.revokeObjectURL = vi.fn(() => undefined);
  const attach = vi.fn(async () => ({ assetId: 'ext-1', referenceId: 'ref-ext-1' }));
  const assign = vi.fn(async (_role: string, assetId: string) => ({
    assetId,
    referenceId: `ref-${assetId}`,
  }));
  const updateCharacterState = vi.fn(async () => ({
    state: {
      id: 'st-1',
      characterId: 'ch-1',
      name: '默认造型',
      sortOrder: 0,
      isDefault: true,
      metadata: JSON.stringify({
        relatedAssetCards: [{ id: 'clothing', role: 'OUTFIT_DETAIL', referenceId: 'ref-ext-1' }],
      }),
      profileFields: '{}',
      visualMetadata: '{}',
    },
  }));

  vi.stubGlobal('hairuiboAPI', {
    getCurrentProjectContext: async () => ({ projectId: 'p1', sessionId: 's1' }),
    getCharacterState: async () => ({
      state: {
        id: 'st-1',
        characterId: 'ch-1',
        name: '默认造型',
        sortOrder: 0,
        isDefault: true,
        metadata: null,
        profileFields: '{}',
        visualMetadata: '{}',
      },
    }),
    updateCharacterState,
    listAssets: async () => ({
      assets: [
        { assetId: 'img-prop', name: '古铜怀表', type: 'IMAGE' },
        { assetId: 'img-coat', name: '黑风衣', type: 'IMAGE' },
      ],
      total: 2,
    }),
    getAsset: async ({ assetId }: { assetId: string }) => ({
      assetId,
      name: assetId === 'img-prop' ? '古铜怀表' : '黑风衣',
      type: 'IMAGE',
      deletedAt: null,
      currentVersionId: `${assetId}-v1`,
      mimeType: 'image/png',
    }),
    readAssetVersionBytes: async () => ({ bytes: new Uint8Array([0]), mimeType: 'image/png' }),
    portfolio: {
      LOAD: async () => ({
        production: null,
        sources: {
          works: [],
          divisions: [],
          assets: [],
          assetMeta: {
            'img-prop': { kind: 'PROP', ownerName: '古铜怀表', stateName: '停摆' },
            'img-coat': { kind: 'COSTUME', ownerName: '黑风衣', stateName: '雨夜版' },
          },
        },
      }),
    },
  });

  const assetsApi: StateAssetsApi = {
    loaded: true,
    error: null,
    items: [],
    bySlot: () => null,
    attach,
    detach: async () => undefined,
    assign,
  };

  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => {
      root.render(
        <FeedbackProvider>
          <RelatedAssetCards
            projectId="p1"
            characterId="ch-1"
            stateId="st-1"
            assets={assetsApi}
            items={[]}
            readOnly={false}
            trackSave={(p) => p}
            preview={() => undefined}
            decideDuplicate={async () => null}
          />
        </FeedbackProvider>,
      );
    });

    const importCardBtn = node.querySelector<HTMLButtonElement>('button[aria-label="导入服装图片"]');
    expect(importCardBtn).not.toBeNull();
    await act(async () => importCardBtn?.click());

    // In-app dialog opens via Portal in document.body instead of jumping straight to native OS file import
    expect(attach).not.toHaveBeenCalled();
    const modal = document.body.querySelector('[data-od-id="character-related-asset-picker"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('古铜怀表');
    expect(modal?.textContent).toContain('黑风衣');

    // Switch to 道具 tab
    const propTab = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.character-picker-tab'),
    ].find((btn) => btn.textContent?.includes('道具'));
    expect(propTab).toBeDefined();
    await act(async () => propTab?.click());
    expect(document.body.querySelectorAll('.character-picker-item').length).toBe(1);

    // Clicking 导入外部文件 closes modal and runs external file attach
    const extBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-od-id="character-picker-import-external"]',
    );
    expect(extBtn).not.toBeNull();
    await act(async () => extBtn?.click());
    expect(attach).toHaveBeenCalledWith('OUTFIT_DETAIL', expect.any(Function), false);
  } finally {
    await act(async () => root.unmount());
    node.remove();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    vi.unstubAllGlobals();
  }
});
