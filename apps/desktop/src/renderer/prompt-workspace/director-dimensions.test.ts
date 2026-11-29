import { expect, it } from 'vitest';
import { directorDimensions } from './director-dimensions';

it('keeps independently generated dimensions separate from shot language and localizes static labels for new versions', () => {
  const source = {
    legacy: {
      globalDirection: {
        narrativePriority: { objective: '等待消息' },
        cinematographyIntent: { cameraMovements: ['缓慢推进'] },
      },
      segments: [
        {
          narrativePurpose: 'English beat',
          durationSeconds: 10,
          shots: [{ camera: { movement: 'English camera' }, setting: 'English environment' }],
        },
      ],
    },
  };
  const dims = directorDimensions(source, { language: 'zh', includeShotFallback: false });
  expect(JSON.stringify(dims)).toContain('缓慢推进');
  expect(JSON.stringify(dims)).not.toContain('English');
  const english = directorDimensions(
    { globalDirection: { narrativePriority: { objective: 'Wait for the message' } } },
    { language: 'en', includeShotFallback: false },
  );
  expect(english[0]?.title).toBe('Narrative');
  expect(english[0]?.fields[0]?.label).toBe('Objective');
});

it('reads the eight dimensions from the public rich IR, resolves subject names and removes the host context wrapper', () => {
  const source = {
    legacy: {
      subjects: [{ id: 's1', identity: { name: '林见月' } }],
      scene: {
        environment: '渡轮站',
        characterPositions: ['栏杆旁'],
        spatialRelations: ['两人相隔一步'],
      },
      globalDirection: {
        narrativePriority: {
          objective:
            '{"userCreationText":"等待消息","relationships":[]}\n\nSourced Director Asset References:\n{"assets":[]}',
          conflict: '等待还是离开',
          beats: ['阅读消息'],
        },
        subjectFocus: { characters: ['s1'], objects: ['手机'], referenceRelations: [] },
        pacing: '先慢后快',
        tempoChanges: ['收起手机后加速'],
        pausePoints: ['停顿'],
        cinematographyIntent: {
          shotSizes: ['中景'],
          cameraMovements: ['缓慢推进'],
          composition: ['留白'],
        },
        visualStyle: { lighting: ['柔光'], atmosphere: ['晨雾'], colorLanguage: ['冷色'] },
        performanceStyle: {
          actions: ['收起手机'],
          facialExpressions: ['克制'],
          gaze: ['看向水面'],
          breathing: ['深呼吸'],
        },
        soundStyle: { ambience: ['海浪'], soundEffects: ['脚步'], music: ['无'] },
      },
    },
  };
  const dims = directorDimensions(source);
  expect(dims.map((d) => d.title)).toEqual([
    '叙事',
    '空间',
    '主体',
    '节奏',
    '摄影',
    '光线',
    '表演',
    '声音',
  ]);
  expect(dims.every((d) => d.fields.length > 0)).toBe(true);
  const text = JSON.stringify(dims);
  expect(text).toContain('林见月');
  expect(text).toContain('等待消息');
  expect(text).not.toMatch(/userCreationText|relationships|Sourced Director Asset References/);
});

it('uses already-saved beats, shots and segment timing when older plans have empty global dimension arrays', () => {
  const dims = directorDimensions({
    subjects: [{ id: 's1', identity: { name: '主角' } }],
    storyBeats: [{ event: '走进车站', purpose: '赶车' }],
    segments: [
      {
        order: 1,
        startSeconds: 0,
        durationSeconds: 10,
        narrativePurpose: '赶车',
        shots: [
          {
            setting: '雨夜车站',
            camera: { shotSize: '近景', movement: '跟拍', composition: '居中' },
            lighting: { cues: ['站台灯'] },
            actions: { events: [{ description: '抬手招呼' }] },
            performance: { expressions: ['焦急'], gaze: ['望向入口'] },
            sound: { ambience: ['雨声'], dialogue: [{ text: '等一下' }] },
          },
        ],
        sound: { soundscape: '车站广播', music: '无' },
      },
    ],
  });
  expect(dims).toHaveLength(8);
  expect(dims.every((d) => d.fields.length > 0)).toBe(true);
  expect(JSON.stringify(dims)).toContain('10 秒');
  expect(JSON.stringify(dims)).toContain('等一下');
});

it('does not invent dimensions for missing or malformed data', () => {
  expect(directorDimensions(null)).toEqual([]);
  expect(directorDimensions({ legacy: {} })).toEqual([]);
  expect(
    directorDimensions({ globalDirection: { soundStyle: { ambience: [{}, null, 7] } } }),
  ).toEqual([]);
});
