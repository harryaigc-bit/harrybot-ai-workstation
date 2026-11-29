/**
 * Log Module identifiers.
 *
 * Short codes used in log output for module identification.
 * These are NOT the same as Domain Names or Error Code module codes.
 */

/** Log module short codes */
export const LOG_MODULES = {
  APP: 'APP',
  MAIN: 'MAIN',
  RND: 'RND',
  IPC: 'IPC',
  DB: 'DB',
  AI: 'AI',
  CFY: 'CFY',
  CHR: 'CHR',
  PRM: 'PRM',
  WKS: 'WKS',
  WRT: 'WRT',
  CFG: 'CFG',
  SYS: 'SYS',
} as const;

/** Log module type */
export type LogModule = (typeof LOG_MODULES)[keyof typeof LOG_MODULES];
