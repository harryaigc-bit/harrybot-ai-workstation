import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import type { AIProposalInfo } from './types';
export const CHARACTER_AI_UNAVAILABLE_MESSAGE =
  '角色 AI 建议功能暂未开放：尚未接入可用的模型服务，不会修改任何角色数据';
export class CharacterAIProposalService {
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
  requestProposal(
    projectId: string,
    _proposalType: string,
    _characterId?: string,
    _context?: Record<string, unknown>,
  ): AIProposalInfo {
    throw this.unavailable('request', projectId);
  }
  applyProposal(
    projectId: string,
    _proposalId: string,
  ): { applied: boolean; result: Record<string, unknown> | null } {
    throw this.unavailable('apply', projectId);
  }
  rejectProposal(_projectId: string, _proposalId: string, _reason?: string): boolean {
    return false;
  }
}
