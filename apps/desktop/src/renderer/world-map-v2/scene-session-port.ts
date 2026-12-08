import type { WorldMapDocumentSession } from './document-session';
export type SceneSessionPort = Pick<
  WorldMapDocumentSession,
  'state' | 'scene' | 'terrain' | 'snapshot' | 'restore'
>;
