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
export type LogModule = (typeof LOG_MODULES)[keyof typeof LOG_MODULES];
