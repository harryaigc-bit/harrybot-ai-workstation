import type {
  FacsAuthoringAction,
  ExpressionAuthoringResponse,
  ExpressionDraftContentDto,
  ExpressionDraftRecordDto,
  FacsBuiltInExpressionDto,
  FacsExpressionSummaryDto,
  FacsKnowledgeResponse,
  FacsKnowledgeStatusDto,
} from '@hairuibo/ipc-contracts';
import { browserAuKnowledgeTransport } from '../ui-contract/au-knowledge-port';
import type { AuKnowledgeTransport } from '../ui-contract/au-knowledge-port';
export interface AuthoringApi extends AuKnowledgeTransport {
  knowledgeStatus(): Promise<FacsKnowledgeResponse<FacsKnowledgeStatusDto>>;
  getBuiltIn(id: string): Promise<FacsKnowledgeResponse<FacsBuiltInExpressionDto>>;
  listBuiltIns(): Promise<FacsKnowledgeResponse<readonly FacsExpressionSummaryDto[]>>;
  load(expressionId: string): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>>;
  save(
    expressionId: string | null,
    content: ExpressionDraftContentDto,
  ): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>>;
}
export const browserAuthoringApi: AuthoringApi = {
  knowledgeStatus: () => window.hairuiboAPI.facsKnowledgeGetStatus(),
  search: browserAuKnowledgeTransport.search,
  getAnatomy: browserAuKnowledgeTransport.getAnatomy,
  getBuiltIn: (id) => window.hairuiboAPI.facsKnowledgeGetBuiltInExpression({ id }),
  listBuiltIns: () => window.hairuiboAPI.facsKnowledgeListBuiltInExpressions({}),
  load: (expressionId) => window.hairuiboAPI.expressionAuthoringLoad({ expressionId }),
  save: (expressionId, content) =>
    window.hairuiboAPI.expressionAuthoringSave({ expressionId, content }),
};
export interface AuCatalogEntry {
  readonly mode?: FacsAuthoringAction['mode'];
  readonly note?: string;
  readonly code: string;
  readonly summary: string;
  readonly name?: string | null;
  readonly region?: string | null;
}
