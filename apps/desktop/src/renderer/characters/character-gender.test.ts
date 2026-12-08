// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CharacterState } from '@hairuibo/shared-types';
import { normalizeCharacterGenderZh, validateCharacterGenderZh } from './character-gender';
import { readField, SECTIONS, validateField } from './profile-sections';

function mockState(overrides: Partial<CharacterState> = {}): CharacterState {
  return {
    id: 'state-1',
    projectId: 'proj-1',
    characterId: 'char-1',
    name: '默认',
    ageLabel: null,
    aliasesOverride: null,
    birthDateOverride: null,
    birthplaceOverride: null,
    coreBiographyOverride: null,
    corePersonalityOverride: null,
    baseSpeechStyleOverride: null,
    baseBehaviorHabitsOverride: null,
    backgroundStoryOverride: null,
    generalNotesOverride: null,
    baseRelationshipNotesOverride: null,
    baseVoiceReferenceOverride: null,
    profileFields: null,
    visualMetadata: null,
    metadata: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('character gender localization & aliases field', () => {
  it('normalizes English/mixed gender tokens into Chinese and rejects residual English text', () => {
    expect(normalizeCharacterGenderZh('male')).toBe('男');
    expect(normalizeCharacterGenderZh('FEMALE')).toBe('女');
    expect(normalizeCharacterGenderZh('non-binary')).toBe('其他');
    expect(normalizeCharacterGenderZh('unknown')).toBe('未知');
    expect(normalizeCharacterGenderZh('女性')).toBe('女');
    expect(validateCharacterGenderZh('male')).toBeNull();
    expect(validateCharacterGenderZh('男')).toBeNull();
    expect(validateCharacterGenderZh('dragonborn')).toMatch(/中文/);
  });

  it('includes 别名 in base section and validates gender in Chinese', () => {
    const base = SECTIONS.find((s) => s.id === 'base')!;
    const aliasesField = base.fields.find((f) => f.id === 'aliases');
    const genderField = base.fields.find((f) => f.id === 'gender');
    expect(aliasesField).toBeDefined();
    expect(genderField).toBeDefined();

    const char = { name: '林深', aliases: '老林、小林', roleLabel: '男主', defaultStateId: 'state-1' };
    expect(readField(aliasesField!, char, mockState())).toBe('老林、小林');
    expect(readField(aliasesField!, char, mockState({ aliasesOverride: '深哥' }))).toBe('深哥');
    expect(validateField(genderField!, 'alien_male')).toMatch(/中文/);
    expect(validateField(genderField!, '男')).toBeNull();
  });
});
