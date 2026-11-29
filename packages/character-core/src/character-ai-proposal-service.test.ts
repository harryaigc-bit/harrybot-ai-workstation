import { describe, expect, it } from 'vitest';
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  CHARACTER_AI_UNAVAILABLE_MESSAGE,
  CharacterAIProposalService,
} from './character-ai-proposal-service';

describe('CharacterAIProposalService (Pre-M14 G-12 integrity)', () => {
  const service = new CharacterAIProposalService();

  it('is unavailable', () => {
    expect(service.isAvailable()).toBe(false);
  });

  it('never fabricates a proposal', () => {
    expect(() => service.requestProposal('p', 'REFINE', 'c', { note: 'x' })).toThrow(HairuiboError);
    try {
      service.requestProposal('p', 'REFINE');
    } catch (error) {
      expect(error).toMatchObject({
        code: CHARACTER_ERROR_CODES.AI_CAPABILITY_UNAVAILABLE,
        message: CHARACTER_AI_UNAVAILABLE_MESSAGE,
        context: { operation: 'request', projectId: 'p' },
      });
    }
  });

  it('never reports applied=true: apply is refused explicitly', () => {
    let result: unknown = 'not-returned';
    try {
      result = service.applyProposal('p', 'any-id');
    } catch (error) {
      expect(error).toMatchObject({
        code: CHARACTER_ERROR_CODES.AI_CAPABILITY_UNAVAILABLE,
        context: { operation: 'apply' },
      });
    }
    expect(result).toBe('not-returned');
  });

  it('reject records nothing and honestly returns false', () => {
    expect(service.rejectProposal('p', 'any-id', 'reason')).toBe(false);
  });
});
