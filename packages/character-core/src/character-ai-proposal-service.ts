/**
 * Character AI Proposal Service (M05-18) — integrity-safe contract (Pre-M14 G-12)
 *
 * AI → Proposal → user confirm → Service → DB
 *
 * No AI provider, proposal store or apply path is wired for characters. The earlier
 * stub echoed the request as a "proposal" and reported `{ applied: true }` without
 * changing anything, which would have told the user an AI change was saved when
 * nothing was written. That false success is removed.
 *
 * Invariant: `applied` is `true` only after approved changes were persisted. Until a
 * real provider and persistence exist, every operation answers explicitly that the
 * capability is unavailable, and no character data is read or modified.
 */

import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import type { AIProposalInfo } from './types';

/** Chinese user message shown whenever the capability is requested. */
export const CHARACTER_AI_UNAVAILABLE_MESSAGE =
  '角色 AI 建议功能暂未开放：尚未接入可用的模型服务，不会修改任何角色数据';

export class CharacterAIProposalService {
  /** True only when a provider and persistence are wired. Currently never. */
  isAvailable(): boolean {
    return false;
  }

  private unavailable(operation: string, projectId: string): HairuiboError {
    return new HairuiboError(
      CHARACTER_ERROR_CODES.AI_CAPABILITY_UNAVAILABLE,
      CHARACTER_AI_UNAVAILABLE_MESSAGE,
      { operation, projectId },
    );
  }

  /** Refuses: there is no provider to generate a proposal. Never fabricates one. */
  requestProposal(
    projectId: string,
    _proposalType: string,
    _characterId?: string,
    _context?: Record<string, unknown>,
  ): AIProposalInfo {
    throw this.unavailable('request', projectId);
  }

  /** Refuses: no proposal can exist, so nothing can be applied. Never reports success. */
  applyProposal(
    projectId: string,
    _proposalId: string,
  ): { applied: boolean; result: Record<string, unknown> | null } {
    throw this.unavailable('apply', projectId);
  }

  /** Nothing is ever stored, so there is nothing to reject: honestly `false`. */
  rejectProposal(_projectId: string, _proposalId: string, _reason?: string): boolean {
    return false;
  }
}
