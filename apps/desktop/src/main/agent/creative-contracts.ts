import { z } from 'zod';
import { projectIdentifier } from './contracts';

export const creativeDefinitions = {
  list_creative_actions: {
    description:
      'Discover the app’s creative capabilities. With no filter returns module counts. Then pass module (characters, writing, assets, database, map, portfolio, promptWorkspace, workflow, execution, comfyui, worldMapV2, mapEditor), query (case-insensitive action-name substring), or exact action to get real API names and required/optional parameter types. Paginate with offset. Use before execute_creative_action; never invent actions/IDs. Existing app validation and native import/export dialogs still apply. Prefer read_writing/write_work/write_screenplay for screenplay text.',
    schema: z
      .object({
        module: z.string().max(50).optional(),
        query: z.string().max(100).optional(),
        action: z.string().max(100).optional(),
        offset: z.number().int().min(0).default(0),
      })
      .strict(),
    readOnly: true,
  },
  execute_creative_action: {
    description:
      'Execute one existing app creative API action discovered via list_creative_actions. This operates the installed app through its existing preload/business handlers, not source files. Supply only documented business fields in parameters; projectId/sessionId/requestId are filled by the app. For character states, query the exact action first and use its profileFields keys and limits. If a field is rejected, correct that field on the same character/state and retry only the intended update. Read existing objects first, preserve unrelated fields, and perform only user-requested operations. Prefer dedicated screenplay tools for text edits. Native dialogs are handled by the user. Existing paid model calls retain the app’s current settings. Never change settings, billing or credentials. Returns actual API output; an error is not success.',
    schema: z
      .object({
        projectId: projectIdentifier,
        action: z.string().min(1).max(100),
        parameters: z.record(z.unknown()).default({}),
      })
      .strict(),
    readOnly: false,
  },
};
