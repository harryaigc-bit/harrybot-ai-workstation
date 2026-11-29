/**
 * The Renderer's only doors to data for the Authoring Workspace.
 *
 *   read knowledge  → window.hairuiboAPI.facsKnowledge*   (read-only bridge)
 *   load / save     → window.hairuiboAPI.expressionAuthoring* (existing write path in Main)
 *
 * No filesystem, no SQLite, no third-party source. The interface exists so the workspace can be
 * exercised with a fake in tests; production code uses `browserAuthoringApi`.
 */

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

/**
 * `search` / `getAnatomy` (AuKnowledgeTransport) feed the AU Knowledge port: the AU list is the
 * knowledge base's own `AU` search (anatomy domain), detail is its anatomy read.
 */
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

/** Production wiring over the preload bridge. */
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
  /** Short description from the knowledge base (display only). */
  readonly summary: string;
  /** Short Chinese name (display only), when known. */
  readonly name?: string | null;
  /** Primary face region of the knowledge base (`upper` / `lower` / `neck`), when known. */
  readonly region?: string | null;
}
