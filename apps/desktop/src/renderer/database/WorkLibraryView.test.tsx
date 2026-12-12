// @vitest-environment jsdom
import { cleanup, render, screen, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { WorkEntryPage } from './WorkLibraryView';

const db = vi.hoisted(() => ({
  projectId: 'project',
  nav: { key: 'PROP', selected: 'entry' },
  work: null,
  readOnly: false,
  registerNavigationGuard: () => () => undefined,
}));
vi.mock('./DatabaseProvider', () => ({ useDatabase: () => db }));
vi.mock('./reference/ReferenceLibraryProvider', () => ({
  useReferenceLibrary: () => ({ trees: [] }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(['PROP', 'SCENE', 'COSTUME', 'SOUND', 'SHOT'])(
  'keeps %s details mounted after resolving the entry name and images',
  async (libraryKey) => {
    db.nav.key = libraryKey;
    const entry = {
      id: 'entry',
      libraryKey,
      name: '条目甲',
      description: null,
      fields: {},
      categoryPath: [],
    };
    const getWorkEntry = vi
      .fn()
      .mockResolvedValueOnce(entry)
      .mockImplementation(() => new Promise(() => {}));
    const updateWorkEntry = vi.fn();
    vi.stubGlobal('hairuiboAPI', { getWorkEntry, updateWorkEntry });
    await act(async () => {
      render(
        <FeedbackProvider>
          <WorkEntryPage />
        </FeedbackProvider>,
      );
    });
    expect(getWorkEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: '条目甲' })).toBeTruthy();
    expect(updateWorkEntry).not.toHaveBeenCalled();
  },
);
