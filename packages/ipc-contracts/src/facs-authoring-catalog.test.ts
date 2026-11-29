import { describe, expect, it } from 'vitest';
import { FACS_AUTHORING_CATALOG, FACS_PROCEDURAL_ACTIONS } from './facs-authoring-catalog';

describe('complete authoring inventory', () => {
  it('accounts for every reference row without inventing muscle actions for scoring codes', () => {
    expect(FACS_AUTHORING_CATALOG).toHaveLength(86);
    expect(new Set(FACS_AUTHORING_CATALOG.map((a) => a.code)).size).toBe(86);
    for (const code of [
      'AU19',
      'AU29',
      'AU30',
      'AU32',
      'AU33',
      'AU34',
      'AU35',
      'AU36',
      'AU37',
      'AU41',
      'AU42',
      'AU44',
      'AU51',
      'AU58',
      'AU61',
      'AU66',
    ])
      expect(FACS_PROCEDURAL_ACTIONS.some((a) => a.code === code)).toBe(true);
    for (const code of ['AU70', 'AU71', 'AU72', 'AU73', 'AU74', 'M55'])
      expect(FACS_AUTHORING_CATALOG.find((a) => a.code === code)?.mode).toBe('annotation');
    expect(FACS_AUTHORING_CATALOG.find((a) => a.code === 'AU0')?.mode).toBe('neutral');
    expect(FACS_AUTHORING_CATALOG.every((a) => a.name && a.summary && a.source)).toBe(true);
  });
});
