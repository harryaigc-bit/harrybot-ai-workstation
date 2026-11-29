import type { WorldMapDocumentSession } from './document-session';
/** Existing synchronous planners only need this read/proposal boundary. */
export type SceneSessionPort = Pick<
  WorldMapDocumentSession,
  'state' | 'scene' | 'terrain' | 'snapshot' | 'restore'
>;
