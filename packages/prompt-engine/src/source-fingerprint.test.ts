import { describe, expect, it } from 'vitest';
import type { PromptInput, PromptInputControls } from '@hairuibo/prompt-domain';
import type { PromptSourceFacts } from './fact-contract';
import {
  createLegacyPromptSourceFingerprint,
  createPromptSourceFingerprint,
} from './source-fingerprint';

const facts = (project: Record<string, unknown>): PromptSourceFacts =>
  ({
    project: { owner: 'Project', id: 'p1', revision: '2030-01-01T00:00:00.000Z', value: project },
  }) as unknown as PromptSourceFacts;
const input = { kind: 'NATURAL_LANGUAGE', text: '海边' } as unknown as PromptInput;
const controls: PromptInputControls = {};

describe('source fingerprint', () => {
  it('ignores the project open time: opening a project is not a change of what was authored', () => {
    const a = facts({ name: 'P', lastOpenedAt: '2030-01-01T00:00:00.000Z', updatedAt: 'x' });
    const b = facts({ name: 'P', lastOpenedAt: '2031-06-06T00:00:00.000Z', updatedAt: 'y' });
    expect(createPromptSourceFingerprint(a, input, controls)).toBe(
      createPromptSourceFingerprint(b, input, controls),
    );
  });

  it('still changes with an authored fact', () => {
    expect(createPromptSourceFingerprint(facts({ name: 'P' }), input, controls)).not.toBe(
      createPromptSourceFingerprint(facts({ name: 'Q' }), input, controls),
    );
  });

  it('the legacy form still counts the open time (it is how older builds saved their workspaces)', () => {
    const a = facts({ name: 'P', lastOpenedAt: '2030-01-01T00:00:00.000Z' });
    const b = facts({ name: 'P', lastOpenedAt: '2031-06-06T00:00:00.000Z' });
    expect(createLegacyPromptSourceFingerprint(a, input, controls)).not.toBe(
      createLegacyPromptSourceFingerprint(b, input, controls),
    );
    expect(createLegacyPromptSourceFingerprint(a, input, controls)).not.toBe(
      createPromptSourceFingerprint(a, input, controls),
    );
  });
});
