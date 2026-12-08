import type {
  ExpressionAuthoringResponse,
  ExpressionDraftRecordDto,
  FacsBuiltInExpressionDto,
  FacsExpressionSummaryDto,
  FacsKnowledgeResponse,
} from '@hairuibo/ipc-contracts';
import type { Expression } from '@hairuibo/shared-types';
import {
  cardFromBuiltInDetail,
  cardFromBuiltInSummary,
  cardFromExpressionRow,
  cardFromRecord,
} from './expression-card-view-model';
import type { ExpressionCardViewModel } from './expression-card-view-model';
import type { FACSAuthoringCapabilities } from './capabilities';
export type DeleteUserExpressionResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };
export interface ExpressionLibraryPort {
  listExpressionRows(): Promise<readonly Expression[]>;
  listBuiltIns(): Promise<FacsKnowledgeResponse<readonly FacsExpressionSummaryDto[]>>;
  getBuiltIn(id: string): Promise<FacsKnowledgeResponse<FacsBuiltInExpressionDto>>;
  loadRecord(id: string): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>>;
  deleteUserExpression?(id: string): Promise<DeleteUserExpressionResult>;
}
export const browserExpressionLibraryPort: ExpressionLibraryPort = {
  listExpressionRows: () => window.hairuiboAPI.listExpressions({}),
  listBuiltIns: () => window.hairuiboAPI.facsKnowledgeListBuiltInExpressions({}),
  getBuiltIn: (id) => window.hairuiboAPI.facsKnowledgeGetBuiltInExpression({ id }),
  loadRecord: (id) => window.hairuiboAPI.expressionAuthoringLoad({ expressionId: id }),
  deleteUserExpression: async (id) => {
    try {
      await window.hairuiboAPI.deleteExpression({ id });
      return { ok: true };
    } catch {
      return { ok: false, message: 'The expression could not be deleted.' };
    }
  },
};
export interface ExpressionCollections {
  readonly system: readonly ExpressionCardViewModel[];
  readonly user: readonly ExpressionCardViewModel[];
  readonly systemUnavailable: boolean;
}
type CardCapabilities = Pick<
  FACSAuthoringCapabilities,
  'supportsBuiltInCopy' | 'supportsUserDelete'
>;
export async function loadExpressionCollections(
  port: ExpressionLibraryPort,
  capabilities: CardCapabilities,
): Promise<ExpressionCollections> {
  const [rows, seeds] = await Promise.all([
    port.listExpressionRows(),
    port.listBuiltIns().catch(() => null),
  ]);
  const rowCards = rows.map((row) => cardFromExpressionRow(row, capabilities));
  const seedCards =
    seeds !== null && seeds.ok
      ? seeds.data.map((seed) => cardFromBuiltInSummary(seed, capabilities))
      : [];
  return {
    system: [...seedCards, ...rowCards.filter((card) => card.isBuiltIn)],
    user: rowCards.filter((card) => !card.isBuiltIn),
    systemUnavailable: seeds === null || !seeds.ok,
  };
}
export async function loadExpressionCardDetail(
  port: ExpressionLibraryPort,
  card: ExpressionCardViewModel,
  capabilities: CardCapabilities,
): Promise<ExpressionCardViewModel | null> {
  try {
    if (card.source === 'knowledge-seed') {
      const response = await port.getBuiltIn(card.id);
      return response.ok ? cardFromBuiltInDetail(response.data, capabilities) : null;
    }
    const response = await port.loadRecord(card.id);
    return response.ok ? cardFromRecord(response.data, capabilities) : null;
  } catch {
    return null;
  }
}
