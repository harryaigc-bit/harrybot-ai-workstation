/**
 * Capability wiring for the real application: derives FACSAuthoringCapabilities from the ports
 * that are actually installed (authoring api, library port, preview driver, F01 stage).
 */

import type { AuthoringApi } from '../authoring/authoring-api';
import { resolveFacsAuthoringCapabilities } from './capabilities';
import type { FACSAuthoringCapabilities } from './capabilities';
import { browserExpressionLibraryPort } from './library-port';
import type { ExpressionLibraryPort } from './library-port';
import { PRODUCTION_PREVIEW_STAGE_PROVIDER } from './preview-stage';
import type { PreviewDriverPort } from './preview-stage';

export function resolveProductionCapabilities(input: {
  readonly driver: Pick<PreviewDriverPort, 'kind' | 'deforms'>;
  readonly authoringApi: Pick<AuthoringApi, 'getBuiltIn'>;
  readonly library?: Pick<ExpressionLibraryPort, 'deleteUserExpression'>;
}): FACSAuthoringCapabilities {
  const library = input.library ?? browserExpressionLibraryPort;
  return resolveFacsAuthoringCapabilities({
    previewStage: PRODUCTION_PREVIEW_STAGE_PROVIDER,
    previewDriver: input.driver,
    canDeleteUserExpression: typeof library.deleteUserExpression === 'function',
    canReadBuiltInSeed: typeof input.authoringApi.getBuiltIn === 'function',
  });
}
