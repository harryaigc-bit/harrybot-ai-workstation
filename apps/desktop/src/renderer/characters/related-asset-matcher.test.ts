import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadWorkLibraryAssetEntries,
  matchWorkEntryForRelatedCard,
  parseCharacterNames,
  type RelatedMatchCharacterContext,
  type WorkEntryMediaCandidate,
} from './related-asset-matcher';

const sampleAsset = (assetId: string, name: string, mimeType = 'image/png') => ({
  referenceId: `ref-${assetId}`,
  assetId,
  role: 'COVER',
  name,
  versionId: `ver-${assetId}`,
  mimeType,
  tags: [] as string[],
});

describe('matchWorkEntryForRelatedCard', () => {
  const candidates: WorkEntryMediaCandidate[] = [
    {
      entryId: 'entry-prop-1',
      libraryKey: 'PROP',
      name: '红漆铁皮手电筒',
      description: '七十年代老式防风金属手电，筒身有磨损漆面。',
      coverAsset: sampleAsset('asset-torch', 'handtorch.png'),
    },
    {
      entryId: 'entry-costume-1',
      libraryKey: 'COSTUME',
      name: '深蓝劳动布工装服',
      description: '旧式厂服外套与工装长裤，略带油污痕迹。',
      coverAsset: sampleAsset('asset-outfit', 'workwear.png'),
    },
    {
      entryId: 'entry-sound-1',
      libraryKey: 'SOUND',
      name: '林见月（声纹）',
      description: '女声清亮温润音色。',
      coverAsset: sampleAsset('asset-vp', 'voiceprint.png'),
      audioAsset: sampleAsset('asset-wav', 'sample.wav', 'audio/wav'),
    },
    {
      entryId: 'entry-scene-1',
      libraryKey: 'SCENE',
      name: '雾港码头灯塔',
      description: '夜雾笼罩的海港灯塔外景。',
      coverAsset: sampleAsset('asset-scene', 'lighthouse.png'),
    },
  ];

  it('matches an unbound PROP card against PROP work entries', () => {
    const matched = matchWorkEntryForRelatedCard(
      { role: 'PROP', label: '老式手电筒', notes: '红漆铁皮材质' },
      candidates,
    );
    expect(matched?.entryId).toBe('entry-prop-1');
    expect(matched?.coverAsset.assetId).toBe('asset-torch');
  });

  it('matches an unbound OUTFIT_DETAIL card against COSTUME work entries', () => {
    const matched = matchWorkEntryForRelatedCard(
      { role: 'OUTFIT_DETAIL', label: '深蓝工装服', notes: '厂服外套' },
      candidates,
    );
    expect(matched?.entryId).toBe('entry-costume-1');
  });

  it('matches a VOICEPRINT card against SOUND work entries with cover & audio', () => {
    const matched = matchWorkEntryForRelatedCard(
      { role: 'VOICEPRINT', label: '林见月声纹图', notes: '女声清亮' },
      candidates,
    );
    expect(matched?.entryId).toBe('entry-sound-1');
    expect(matched?.audioAsset?.assetId).toBe('asset-wav');
  });

  it('matches a BACKGROUND card against SCENE work entries and prioritizes explicit workEntryId', () => {
    const matchedScene = matchWorkEntryForRelatedCard(
      { role: 'BACKGROUND', label: '码头灯塔', notes: '海港夜景' },
      candidates,
    );
    expect(matchedScene?.entryId).toBe('entry-scene-1');

    const explicitMatch = matchWorkEntryForRelatedCard(
      { role: 'PROP', workEntryId: 'entry-scene-1', label: '完全不同的标题' },
      candidates,
    );
    expect(explicitMatch?.entryId).toBe('entry-scene-1');
  });

  it('returns null when card has no label, notes, or workEntryId', () => {
    expect(matchWorkEntryForRelatedCard({ role: 'PROP' }, candidates)).toBeNull();
  });

  describe('strict ownership & token guards (no cross-character false matches)', () => {
    const dramaProps: WorkEntryMediaCandidate[] = [
      {
        entryId: 'prop-ebike',
        libraryKey: 'PROP',
        name: '赵小满的叠齐白衬衫与外卖电瓶车（含U型锁）',
        description:
          '赵小满藏在防水袋里的唯一一件干净雪白长袖衬衫，以及改装双电瓶外卖电动车和粗钢U型车锁。',
        ownerOrLocation: '赵小满（103室 / 院门停放）',
        coverAsset: sampleAsset('asset-ebike', 'ebike.png'),
      },
      {
        entryId: 'prop-sketch',
        libraryKey: 'PROP',
        name: '宋星河的《发光鲸鱼》速写本与黑色大画筒',
        description: '黑色塑料大画筒与炭笔速写本，撕下《发光鲸鱼》炭笔画。',
        ownerOrLocation: '宋星河（三楼阁楼 / 随身背负）',
        coverAsset: sampleAsset('asset-sketch', 'sketch.png'),
      },
      {
        entryId: 'prop-watch',
        libraryKey: 'PROP',
        name: '停在“03:17”的消防纪念银壳怀表',
        description: '表壳刻着宋大海赠陈默，指针凝固于03:17。',
        ownerOrLocation: '陈默贴身（左胸工装内袋）',
        coverAsset: sampleAsset('asset-watch', 'watch.png'),
      },
      {
        entryId: 'prop-leica',
        libraryKey: 'PROP',
        name: '周远航遗物·徕卡M6胶片相机与三脚架',
        description: '银黑机身徕卡M6胶片旁轴相机与铝合金三脚架。',
        ownerOrLocation: '周远航遗物 → 陈默跨国寻回 → 归还周建国',
        coverAsset: sampleAsset('asset-leica', 'leica.png'),
      },
      {
        entryId: 'prop-medal',
        libraryKey: 'PROP',
        name: '消防单兵通讯黑匣子录音笔与宋大海烈士军功章',
        description: '3·17化工厂大火遗物，被烟火熏黑的消防三等功军功章。',
        ownerOrLocation: '陈默 / 102室底层抽屉',
        coverAsset: sampleAsset('asset-medal', 'medal.png'),
      },
      {
        entryId: 'prop-notice',
        libraryKey: 'PROP',
        name: '鲜红《城市更新百日腾退通知书》',
        description: '贴在栖霞里19号大门上的城市更新百日腾退通知书。',
        ownerOrLocation: '栖霞里19号黑木大门外侧',
        coverAsset: sampleAsset('asset-notice', 'notice.png'),
      },
      {
        entryId: 'prop-laptop',
        libraryKey: 'PROP',
        name: '林知夏的旧笔记本电脑、2B铅笔与草莓棒棒糖',
        description: '银灰磨损旧笔记本电脑与绿色2B铅笔、草莓味棒棒糖。',
        ownerOrLocation: '林知夏（201室工作室）',
        coverAsset: sampleAsset('asset-laptop', 'laptop.png'),
      },
    ];

    const zhaoNames = parseCharacterNames('赵小满', '小满, 跑腿王');
    const songNames = parseCharacterNames('宋星河', '星河, 小画仙');
    const chenNames = parseCharacterNames('陈默', '陈师傅, 老陈');
    const zhouNames = parseCharacterNames('周建国', '老周, 周大厨');
    const linNames = parseCharacterNames('林知夏', '知夏');
    const fatherSongNames = parseCharacterNames('宋大海', '宋班长');
    const sonZhouNames = parseCharacterNames('周远航', '远航');

    const ctxFor = (own: readonly string[]): RelatedMatchCharacterContext => {
      const ownSet = new Set(own);
      const others = [
        ...zhaoNames,
        ...songNames,
        ...chenNames,
        ...zhouNames,
        ...linNames,
        ...fatherSongNames,
        ...sonZhouNames,
      ].filter((n) => !ownSet.has(n));
      return { ownNames: own, otherNames: others };
    };

    it('never cross-searches PROP for OUTFIT_DETAIL or ACCESSORY when COSTUME is empty', () => {
      expect(
        matchWorkEntryForRelatedCard(
          { role: 'OUTFIT_DETAIL', label: '烟灰长袖棉衬衫', notes: '初秋长袖衬衫' },
          dramaProps,
          ctxFor(zhouNames),
        ),
      ).toBeNull();
      expect(
        matchWorkEntryForRelatedCard(
          { role: 'OUTFIT_DETAIL', label: '黑色法务西装与金丝眼镜', notes: '冷色调法务形象' },
          dramaProps,
          ctxFor(parseCharacterNames('严总监', '严总')),
        ),
      ).toBeNull();
    });

    it('blocks props owned by another character unless the card explicitly names that owner', () => {
      // Other character's clothing/accessory/bag containing generic words must not hit e-bike or sketch
      expect(
        matchWorkEntryForRelatedCard(
          { role: 'PROP', label: '纯白长袖衬衫礼盒', notes: '白色布料衬衣' },
          dramaProps,
          ctxFor(zhouNames),
        ),
      ).toBeNull();

      // Explicit cross-character heirloom named in card label is still allowed
      expect(
        matchWorkEntryForRelatedCard(
          {
            role: 'PROP',
            label: '周远航遗物徕卡M6胶片相机',
            notes: '银黑机身旁轴相机',
          },
          dramaProps,
          ctxFor(zhouNames),
        )?.entryId,
      ).toBe('prop-leica');

      expect(
        matchWorkEntryForRelatedCard(
          {
            role: 'PROP',
            label: '父亲宋大海的旧速写本残页与消防勋章',
            notes: '消防烈士三等功勋章',
          },
          dramaProps,
          ctxFor(songNames),
        )?.entryId,
      ).toBe('prop-medal');
    });

    it('accurately matches alphanumeric codes like 03:17, M6, U型锁 for their true owners', () => {
      expect(
        matchWorkEntryForRelatedCard(
          {
            role: 'PROP',
            label: '改装双电瓶外卖电动车与U型车锁',
            notes: '加装保温箱的外卖电动车',
          },
          dramaProps,
          ctxFor(zhaoNames),
        )?.entryId,
      ).toBe('prop-ebike');

      expect(
        matchWorkEntryForRelatedCard(
          { role: 'PROP', label: '停在03:17的银壳旧怀表', notes: '机械怀表' },
          dramaProps,
          ctxFor(chenNames),
        )?.entryId,
      ).toBe('prop-watch');

      expect(
        matchWorkEntryForRelatedCard(
          { role: 'PROP', label: '银色徕卡M6胶片相机', notes: '弹片擦痕' },
          dramaProps,
          ctxFor(sonZhouNames),
        )?.entryId,
      ).toBe('prop-leica');
    });

    it('rejects generic colliding words such as 通知书 or 黑色/小本 without real object match', () => {
      expect(
        matchWorkEntryForRelatedCard(
          { role: 'PROP', label: '病危通知书与病历夹板', notes: '医院ICU签字文书' },
          dramaProps,
          ctxFor(parseCharacterNames('神经外科主治医生', 'ICU医生')),
        ),
      ).toBeNull();

      expect(
        matchWorkEntryForRelatedCard(
          { role: 'PROP', label: '黑色中性笔与灵感速记小本', notes: '记录第一行灵感' },
          dramaProps,
          ctxFor(linNames),
        ),
      ).toBeNull();
    });
  });
});

describe('loadWorkLibraryAssetEntries', () => {
  const prevApi = (globalThis as { window?: { hairuiboAPI?: unknown } }).window?.hairuiboAPI;

  afterEach(() => {
    if ((globalThis as { window?: { hairuiboAPI?: unknown } }).window) {
      (globalThis as unknown as { window: { hairuiboAPI: unknown } }).window.hairuiboAPI = prevApi;
    }
  });

  it('keeps limit <= 100 matching IPC bounds and paginates multi-page work libraries', async () => {
    const allProps = Array.from({ length: 120 }, (_, i) => ({
      id: `prop-${i}`,
      projectId: 'p-1',
      workId: 'w-1',
      libraryKey: 'PROP' as const,
      categoryPath: [],
      name: `道具 ${i + 1}`,
      description: null,
      fields: {},
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));

    const listWorkEntries = vi.fn(
      async (req: { limit?: number; offset?: number; libraryKey: string }) => {
        expect(req.limit).toBeLessThanOrEqual(100);
        expect(req.limit).toBeGreaterThanOrEqual(1);
        const offset = req.offset ?? 0;
        const limit = req.limit ?? 48;
        return {
          entries: allProps.slice(offset, offset + limit),
          total: allProps.length,
          categories: [],
          uncategorized: allProps.length,
        };
      },
    );

    (globalThis as unknown as { window: { hairuiboAPI: unknown } }).window = {
      hairuiboAPI: {
        listWorkEntries,
        listAssetReferences: vi.fn(async () => ({ references: [], total: 0 })),
        getAsset: vi.fn(),
      },
    };

    const loaded = await loadWorkLibraryAssetEntries('p-1', 'w-1', ['PROP']);
    expect(loaded).toHaveLength(120);
    expect(listWorkEntries).toHaveBeenCalledTimes(2);
    expect(listWorkEntries.mock.calls[0]?.[0]).toMatchObject({ limit: 100, offset: 0 });
    expect(listWorkEntries.mock.calls[1]?.[0]).toMatchObject({ limit: 100, offset: 100 });
  });
});
