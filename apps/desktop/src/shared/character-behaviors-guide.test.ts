import { describe, expect, it } from 'vitest';
import { characterBehaviors } from '@hairuibo/shared-types';
import {
  CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS,
  CHARACTER_BEHAVIOR_GUIDE,
} from './character-behaviors-guide';

describe('CHARACTER_BEHAVIOR_GUIDE', () => {
  it('provides schema-valid examples across all three behavior kinds and lookBinding modes', () => {
    const metadataJson = JSON.stringify({
      characterBehaviors: CHARACTER_BEHAVIOR_GUIDE.examples,
    });
    const parsed = characterBehaviors(metadataJson);
    expect(parsed).toHaveLength(4);
    expect(parsed.map((item) => item.kind)).toEqual([
      'SIGNATURE_SEQUENCE',
      'HABIT_ACTION',
      'HABIT_ACTION',
      'MICRO_EXPRESSION',
    ]);
    expect(parsed[2]?.lookBinding).toEqual({
      mode: 'FROM_TIMELINE',
      anchorKind: 'TIMELINE_EVENT',
      fromTimelineEventId: 'ev-leg-fracture',
      anchorLabel: '第5场 右腿骨折',
    });
  });

  it('instructs Antigravity / Codex on behavior-first authoring, FROM_TIMELINE inheritance, and screenwriting', () => {
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('createCharacter');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('updateCharacterState');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('characterBehaviors');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('lookBinding');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('FROM_TIMELINE');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('write_screenplay');
    expect(CHARACTER_BEHAVIOR_AGENT_INSTRUCTIONS).toContain('castPersonas');
  });
});
