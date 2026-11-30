/**
 * @hairuibo/error-codes
 *
 * Unified error code definitions for Harrybot AI Workstation.
 * Zero external dependencies.
 */

export { HairuiboError } from './hairuibo-error';
export { PROMPT_ERROR_CODES } from './prompt-error-codes';
export { PORTFOLIO_ERROR_CODES } from './portfolio-error-codes';
export { WORKFLOW_ERROR_CODES } from './workflow-error-codes';
export { COMFYUI_ERROR_CODES } from './comfyui-error-codes';
export { EXECUTION_ERROR_CODES } from './execution-error-codes';
export {
  ALL_ERROR_CODES,
  DB_ERROR_CODES,
  AI_ERROR_CODES,
  APP_ERROR_CODES,
  SYS_ERROR_CODES,
  PROJECT_ERROR_CODES,
  ASSET_ERROR_CODES,
  CHARACTER_ERROR_CODES,
  STORY_ERROR_CODES,
  SCRIPT_ERROR_CODES,
  LOCATION_ERROR_CODES,
  WORLD_MAP_ERROR_CODES,
  DATABASE_ENTRY_ERROR_CODES,
  FACS_KNOWLEDGE_ERROR_CODES,
  isHairuiboErrorCode,
} from './error-codes';
export type { HairuiboErrorCode } from './error-codes';
