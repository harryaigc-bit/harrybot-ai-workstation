import { describe, expect, it } from 'vitest';
import { parseChineseScreenplay, parseCreativeImport } from './creative-pack-format';

describe('parseChineseScreenplay', () => {
  it('parses standard 2-line Chinese character dialogue without swallowing dialogue as ACTION', () => {
    const raw = [
      '第1场 内 老茶室 - 夜',
      '雨点敲打窗棂，油灯微晃。',
      '林深',
      '东西带来了吗？',
      '陈阿婆',
      '（压低声音）',
      '在桌底暗格里，趁巡夜还没过来拿走。',
    ].join('\n');

    const parsed = parseChineseScreenplay(raw, [], ['陈阿婆']);
    expect(parsed.blocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', '第1场 内 老茶室 - 夜'],
      ['ACTION', '雨点敲打窗棂，油灯微晃。'],
      ['CHARACTER', '林深'],
      ['DIALOGUE', '东西带来了吗？'],
      ['CHARACTER', '陈阿婆'],
      ['PARENTHETICAL', '（压低声音）'],
      ['DIALOGUE', '在桌底暗格里，趁巡夜还没过来拿走。'],
    ]);
  });

  it('rejects pseudo-speakers like camera directions, transitions, and long descriptive clauses before colons', () => {
    const raw = [
      '第2场 外 长街 - 夜',
      '镜头：沿着湿漉漉的青石板缓慢推近。',
      '画面：霓虹倒影在水洼里碎裂。',
      '与此同时：远处警笛由远及近。',
      '站在街角阴影里的男人低声说道：行动取消。',
      '林深：收到。',
    ].join('\n');

    const parsed = parseChineseScreenplay(raw, [], ['林深']);
    expect(parsed.blocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', '第2场 外 长街 - 夜'],
      ['ACTION', '镜头：沿着湿漉漉的青石板缓慢推近。'],
      ['ACTION', '画面：霓虹倒影在水洼里碎裂。'],
      ['ACTION', '与此同时：远处警笛由远及近。'],
      ['ACTION', '站在街角阴影里的男人低声说道：行动取消。'],
      ['CHARACTER', '林深'],
      ['DIALOGUE', '收到。'],
    ]);
  });

  it('merges pack.characters names into knownCharacterNames when importing full_pack JSON', () => {
    const payload = JSON.stringify({
      format: 'hairuibo-creative-pack',
      version: 1,
      characters: [{ name: '阿九' }, { name: '黑衣人队长' }],
      screenplayText: '第1场 内 码头 - 夜\n黑衣人队长：别让他跑了！\n阿九\n这边走。',
    });
    const parsed = parseCreativeImport(payload);
    expect(parsed.kind).toBe('full_pack');
    if (parsed.kind !== 'full_pack') return;
    expect(parsed.screenplayBlocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', '第1场 内 码头 - 夜'],
      ['CHARACTER', '黑衣人队长'],
      ['DIALOGUE', '别让他跑了！'],
      ['CHARACTER', '阿九'],
      ['DIALOGUE', '这边走。'],
    ]);
  });
  it('rejects pseudo-speakers in parenthetical lines and knows all aliases imported from a pack', () => {
    const parsed = parseCreativeImport(JSON.stringify({
      format: 'hairuibo-creative-pack',
      version: 1,
      characters: [{ name: '林深', aliases: '阿深、守城校尉林公子殿下' }],
      screenplayText: [
        '第1场 内 码头 - 夜',
        '特写（慢镜）：灯熄灭。',
        '画外（低沉）：钟响。',
        '众人沉默',
        '（久久）',
        '片刻之后',
        '（雷鸣）',
        '守城校尉林公子殿下（低声）：走。',
      ].join('\n'),
    }));
    expect(parsed.kind).toBe('full_pack');
    if (parsed.kind === 'full_pack') {
      expect(parsed.screenplayBlocks.filter((block) => block.type === 'CHARACTER').map(({ text }) => text))
        .toEqual(['守城校尉林公子殿下']);
    }
  });
});
