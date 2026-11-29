/**
 * Expression Library port — the Renderer's only doors to expression data for the library UI.
 *
 *   user expressions   → window.hairuiboAPI.listExpressions          (existing Expression service)
 *   built-in seeds     → window.hairuiboAPI.facsKnowledge*           (read-only knowledge bridge)
 *   full record        → window.hairuiboAPI.expressionAuthoringLoad  (AUTHORING-A load)
 *   delete user        → window.hairuiboAPI.deleteExpression         (service guards built-ins)
 *
 * No localStorage, no seed data, no direct database access. The port exists so the library can be
 * exercised with a fake; production uses `browserExpressionLibraryPort`.
 */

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
  /** Absent when the library cannot delete (the UI then offers no delete). */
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
  /** 默认合集 · 系统表情: Knowledge-pack seeds, then any built-in rows in the expression store. */
  readonly system: readonly ExpressionCardViewModel[];
  /** 用户表情: user-created expressions from the expression store. */
  readonly user: readonly ExpressionCardViewModel[];
  /** The seed list could not be read; the system collection may be incomplete. */
  readonly systemUnavailable: boolean;
}

type CardCapabilities = Pick<
  FACSAuthoringCapabilities,
  'supportsBuiltInCopy' | 'supportsUserDelete'
>;

/**
 * Real data → card view models. Rows are read from the expression store, seeds from the
 * knowledge bridge. A failed seed read leaves the system collection to the built-in rows (never
 * demo data) and sets `systemUnavailable`.
 */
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

/**
 * The full card for one listed card (AU composition, phases, performance): the expanded card and
 * AU-bar thumbnails need more than the list rows carry. Reads the real record; returns null when
 * it cannot be read (the compact card stays as it is — nothing is invented).
 */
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
