import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DraftIssueCode } from '@hairuibo/ipc-contracts';
import {
  AU_SUMMARY_ZH_CODES,
  auNameZh,
  ISSUE_MESSAGE_ZH,
  describeIssue,
  describeIssuePath,
  errorMessageZh,
  localizeAuSummary,
  runtimeErrorZh,
} from './zh-messages';

const CJK = /[一-鿿]/u;

describe('AU descriptions', () => {
  const pack = JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        '../../../../resources/facs-knowledge/runtime-bundle/anatomy/anatomy-safe.json',
      ),
      'utf8',
    ),
  ) as { profiles: { auCode: string; observableSummary: string }[] };

  it('every AU description of the shipped knowledge pack has a Chinese text', () => {
    const untranslated = pack.profiles
      .filter(
        (profile) =>
          localizeAuSummary(profile.auCode, profile.observableSummary) ===
          profile.observableSummary,
      )
      .map((profile) => profile.auCode);
    expect(untranslated).toEqual([]);
    expect([...AU_SUMMARY_ZH_CODES].sort()).toEqual(
      pack.profiles.map((profile) => profile.auCode).sort(),
    );
  });

  it('every AU of the shipped knowledge pack has a short Chinese name for the selector rows', () => {
    const unnamed = pack.profiles.filter((profile) => auNameZh(profile.auCode) === null);
    expect(unnamed.map((profile) => profile.auCode)).toEqual([]);
    expect(auNameZh('AU12')).toBe('嘴角上扬');
    expect(auNameZh('AU99')).toBeNull();
  });

  it('shows the pack text as it is when it is not the text the translation was written for', () => {
    expect(localizeAuSummary('AU12', 'The lip corners lift.')).toBe('The lip corners lift.');
    expect(localizeAuSummary('AU99', 'Something new.')).toBe('Something new.');
  });
});

describe('validation issues and errors in Chinese', () => {
  it('has a message for every issue code', () => {
    const codes: DraftIssueCode[] = [
      'NAME_REQUIRED',
      'FIELD_TOO_LONG',
      'MODE_INVALID',
      'AU_CODE_INVALID',
      'AU_DUPLICATE',
      'AU_INTENSITY_RANGE',
      'AU_LATERALITY_INVALID',
      'AU_LIMIT',
      'PHASE_TYPE_INVALID',
      'PHASE_DUPLICATE',
      'PHASE_DURATION_INVALID',
      'VALUE_INVALID',
      'SHAPE_INVALID',
    ];
    expect(Object.keys(ISSUE_MESSAGE_ZH).sort()).toEqual([...codes].sort());
    for (const code of codes) expect(ISSUE_MESSAGE_ZH[code]).toMatch(CJK);
  });

  it('names the field of an issue in Chinese, with the position of list items', () => {
    expect(describeIssuePath('aus[1].intensity')).toBe('AU 列表 #2 · 强度');
    expect(describeIssuePath('phases[0].aus[0].auNumber')).toBe(
      '动态时间段 #1 · AU 列表 #1 · AU 编号',
    );
    expect(describeIssuePath('')).toBe('');
    expect(
      describeIssue({ path: 'name', code: 'NAME_REQUIRED', message: 'Name is required' }),
    ).toBe('名称：请填写表情名称。');
    expect(describeIssue({ path: '', code: 'SHAPE_INVALID', message: 'x' })).toMatch(CJK);
  });

  it('never shows the English text of an error answered by Main', () => {
    expect(
      errorMessageZh({ category: 'NOT_FOUND', message: 'Expression not found' }, '失败'),
    ).toMatch(CJK);
    expect(errorMessageZh({ category: 'INTERNAL', message: 'SQLITE_BUSY' }, '无法保存。')).toBe(
      '无法保存。',
    );
    expect(errorMessageZh({ message: '已经是中文' }, '失败')).toBe('已经是中文');
  });

  it('maps FACS runtime failures to Chinese without the diagnostic text', () => {
    expect(runtimeErrorZh({ code: 'FACS_UNKNOWN_AU', message: 'FACS_UNKNOWN_AU: AU99' })).toBe(
      '头部模型不支持这个 AU。',
    );
    expect(runtimeErrorZh(new Error('boom'))).toMatch(CJK);
    expect(runtimeErrorZh(undefined)).toMatch(CJK);
  });
});
