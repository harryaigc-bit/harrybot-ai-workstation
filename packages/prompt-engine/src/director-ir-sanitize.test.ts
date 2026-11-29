import { describe, expect, it } from 'vitest';
import type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
import {
  compileWorkspaceModel,
  loadDirectorCore,
  sanitizeBatchDirectorSubjects,
  sanitizeCompiledPromptText,
} from './index';
// @ts-expect-error untyped mjs fixture helper
import { createPublicNeutralFixture } from '../tests/support/neutral-planning.mjs';

describe('sanitizeBatchDirectorSubjects & sanitizeCompiledPromptText', () => {
  it('clears backfilled empty-cast subjectIds, resolves <Subject N>, and keeps IR valid & compilable', async () => {
    const core = await loadDirectorCore();
    const fix = (await createPublicNeutralFixture('t2v')) as {
      director: WorkspaceDirectorResult;
    };
    const planning = structuredClone(fix.director.planning) as {
      directorIR: {
        scenes: {
          shots: {
            continuity?: Record<string, unknown>;
          }[];
        }[];
        legacy: {
          subjects: { id: string; sourceType: string; identity: { name: string } }[];
          segments: {
            id: string;
            shots: {
              id: string;
              subjectIds: string[];
              endState?: string;
              actions: { events: unknown[] };
              sound: { dialogue: { line: string }[] };
            }[];
          }[];
        };
      };
    };

    const seg = planning.directorIR.legacy.segments[0]!;
    const subjects = planning.directorIR.legacy.subjects;
    const firstSubjId = subjects[0]?.id;
    const firstSubjName = subjects[0]?.identity.name;
    expect(firstSubjId).toBeTruthy();
    expect(firstSubjName).toBeTruthy();

    // Empty-cast shot with environment-only prose
    seg.shots[0]!.endState = '寒风吹过空巷，街灯独自闪烁';
    seg.shots[0]!.actions.events = [];
    seg.shots[0]!.sound.dialogue = [];
    const v2Shot = planning.directorIR.scenes[0]?.shots[0];
    if (v2Shot) {
      v2Shot.continuity = { ...(v2Shot.continuity ?? {}), nextState: '<Subject 1>静止状态' };
    }

    const sanitized = await sanitizeBatchDirectorSubjects(
      planning as unknown as WorkspaceDirectorResult['planning'],
      [{ coreSegmentIds: [seg.id], characters: [] }],
      subjects.map((s) => ({ characterId: s.id, displayName: s.identity.name })),
    );

    const sanitizedShot = sanitized.directorIR.legacy.segments[0]!.shots[0]!;
    expect(sanitizedShot.subjectIds).toEqual([]);
    expect(sanitizedShot.endState).toBe('寒风吹过空巷，街灯独自闪烁');
    expect(
      String(sanitized.directorIR.scenes[0]?.shots[0]?.continuity?.['nextState'] ?? ''),
    ).toBe(`${firstSubjName}静止状态`);

    expect(core.inspectDirectorIR(sanitized.directorIR.legacy)).toEqual([]);
    expect(core.validateDirectorIRV2(sanitized.directorIR).valid).toBe(true);

    const compiled = await compileWorkspaceModel({
      director: {
        ...fix.director,
        planning: sanitized,
      },
      selection: fix.director.context.configuration,
      createdAt: '2026-11-23T12:00:00.000Z',
      shotId: sanitizedShot.id,
    });
    expect(compiled.version.prompt).toContain(`${firstSubjName}静止状态`);
    const cleanedCompiled = sanitizeCompiledPromptText(compiled.version.prompt, {
      subjectNameByIndex: new Map([[1, firstSubjName!]]),
    });
    expect(cleanedCompiled).not.toContain('<Subject');
    expect(cleanedCompiled).not.toContain('无处于');

    // Separate check: leaked <Subject 1> in shot.endState resolves to character displayName on cast shot
    const castPlanning = structuredClone(fix.director.planning) as unknown as typeof planning;
    castPlanning.directorIR.legacy.segments[0]!.shots[0]!.endState = '<Subject 1>留在走廊尽头';
    const castSanitized = await sanitizeBatchDirectorSubjects(
      castPlanning as unknown as WorkspaceDirectorResult['planning'],
      [{ coreSegmentIds: [seg.id], characters: [firstSubjName!] }],
      subjects.map((s) => ({ characterId: s.id, displayName: s.identity.name })),
    );
    expect(castSanitized.directorIR.legacy.segments[0]!.shots[0]!.endState).toBe(
      `${firstSubjName}留在走廊尽头`,
    );
    expect(core.inspectDirectorIR(castSanitized.directorIR.legacy)).toEqual([]);
  }, 60_000);

  it('keeps declared segment cast and prose-mentioned cast while dropping off-screen backfill', async () => {
    const fix = (await createPublicNeutralFixture('t2v')) as {
      director: WorkspaceDirectorResult;
    };
    const mutable = structuredClone(fix.director.planning) as unknown as {
      directorIR: {
        legacy: {
          segments: {
            id: string;
            shots: {
              id: string;
              subjectIds: string[];
              actions: { events: { action: string }[]; processes: string[]; objectInteractions: string[]; environmentInteractions: string[]; physicalChanges: string[] };
              sound: { dialogue: { line: string }[] };
              endState?: string;
            }[];
          }[];
        };
      };
    };
    const seg = mutable.directorIR.legacy.segments[0]!;
    seg.shots[0]!.subjectIds = ['c-1', 'c-2', 'c-3'];
    seg.shots[0]!.actions = {
      events: [{ action: '陈默低头查看表盘' }],
      processes: [],
      objectInteractions: [],
      environmentInteractions: [],
      physicalChanges: [],
    };
    seg.shots[0]!.sound.dialogue = [];
    seg.shots[0]!.endState = '';

    const sanitized = await sanitizeBatchDirectorSubjects(
      mutable as unknown as WorkspaceDirectorResult['planning'],
      [{ coreSegmentIds: [seg.id], characters: ['周建国'] }],
      [
        { characterId: 'c-1', displayName: '周建国' },
        { characterId: 'c-2', displayName: '陈默' },
        { characterId: 'c-3', displayName: '唐耀宗' },
      ],
    );
    expect(sanitized.directorIR.legacy.segments[0]!.shots[0]!.subjectIds).toEqual(['c-1', 'c-2']);
  });

  it('sanitizes 无处于, None in, <Subject N> tags, and off-screen cast heads in compiled text', () => {
    const map = new Map<number, string>([[2, '周建国']]);
    const rawZh = [
      '===== 提示词组 1 =====',
      '[Shot 1] At 00:00.000, 无处于凌晨空巷，寒霜落在石板上。',
      '[Shot 2] At 00:03.000, 周建国；陈默；唐耀宗处于废弃仓库空镜，铁门微微晃动；镜头结束状态：<Subject 2>离开现场',
      '[Shot 3] At 00:06.000, 周建国；陈默；苏婉青处于渡轮码头，周建国举起手电照向水波。',
    ].join('\n');

    const cleanedEmpty = sanitizeCompiledPromptText(rawZh, {
      allowedCharacterNames: [],
      subjectNameByIndex: map,
    });
    expect(cleanedEmpty).toContain('[Shot 1] At 00:00.000, 画面位于凌晨空巷');
    expect(cleanedEmpty).toContain('[Shot 2] At 00:03.000, 画面位于废弃仓库空镜');
    expect(cleanedEmpty).toContain('镜头结束状态：周建国离开现场');
    expect(cleanedEmpty).not.toContain('<Subject 2>');
    expect(cleanedEmpty).not.toContain('陈默；唐耀宗');

    const cleanedSelective = sanitizeCompiledPromptText(rawZh, {
      allowedCharacterNames: ['陈默'],
      subjectNameByIndex: map,
    });
    expect(cleanedSelective).toContain('[Shot 3] At 00:06.000, 周建国；陈默处于渡轮码头');
    expect(cleanedSelective).not.toContain('苏婉青处于渡轮码头');

    const rawEn = '[Shot 1] At 00:00.000, None in an empty neon alley.';
    expect(sanitizeCompiledPromptText(rawEn)).toBe(
      '[Shot 1] At 00:00.000, Scene set in an empty neon alley.',
    );
  });
});
