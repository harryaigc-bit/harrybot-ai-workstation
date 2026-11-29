import type { TerrainSessionToken, TerrainV2Result } from '@hairuibo/shared-types';
import { validTokenVersion, type TerrainSessionState } from './session-history';
export function checkSessionToken(
  state: TerrainSessionState,
  token: TerrainSessionToken,
): TerrainV2Result<true> {
  if (state.closed)
    return { ok: false, error: { code: 'SESSION_CLOSED', message: 'Session is closed' } };
  const own = state.token;
  if (
    !validTokenVersion(token) ||
    token.sessionId !== own.sessionId ||
    token.sessionEpoch !== own.sessionEpoch ||
    token.projectId !== own.projectId ||
    token.worldMapId !== own.worldMapId ||
    token.documentId !== own.documentId
  )
    return {
      ok: false,
      error: { code: 'SCOPE_MISMATCH', message: 'Session token belongs to another scope' },
    };
  if (
    !Number.isSafeInteger(token.expectedRevision) ||
    token.expectedRevision !== own.expectedRevision
  )
    return { ok: false, error: { code: 'REVISION_CONFLICT', message: 'Session token is stale' } };
  return { ok: true, value: true };
}
