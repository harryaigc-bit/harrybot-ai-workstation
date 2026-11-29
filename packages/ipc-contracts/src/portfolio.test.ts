import { expect, it } from 'vitest';
import { isAllowedChannel } from './index';
it.each([
  'load',
  'mutate',
  'segment-view',
  'workspace-load',
  'workspace-save',
  'draft-load',
  'draft-save',
  'preference-get',
  'preference-set',
  'media',
])('public root whitelists the actual Portfolio %s transport channel', (action) => {
  expect(isAllowedChannel(`hairuibo:portfolio:${action}`)).toBe(true);
});
it('does not expose Portfolio raw SQL, private Core or arbitrary media path transport', () => {
  for (const action of ['sql', 'raw-core', 'read-file'])
    expect(isAllowedChannel(`hairuibo:portfolio:${action}`)).toBe(false);
});
