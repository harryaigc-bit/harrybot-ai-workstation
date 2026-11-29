import { expect, it } from 'vitest';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import type { PromptWorkspaceState } from './workspace-state';
import { assertWorkspaceCredentialBoundary } from './credential-boundary';

// Scanner-only fixture; native public compilation/repository tests validate real archives.
const state = (): PromptWorkspaceState =>
  ({
    controls: {},
    history: {
      core: {
        versions: [
          {
            legacyVersion: {
              content: {
                structuredOutput: { value: { references: [{ token: '@Image1' }] } },
              },
            },
          },
        ],
        descriptors: [],
      },
      origins: {},
    },
    executionPackages: [],
  }) as unknown as PromptWorkspaceState;

it('recognizes reference syntax only within actual Prompt Version objects', async () => {
  const core = await loadDirectorCore();
  expect(() => assertWorkspaceCredentialBoundary(state(), core)).not.toThrow();
  const bad = { ...state(), controls: { token: '@Image1' } } as PromptWorkspaceState;
  expect(() => assertWorkspaceCredentialBoundary(bad, core)).toThrow();
});
it('rejects literal dotted and bracketed root keys that collide with archive scanner paths', async () => {
  const core = await loadDirectorCore();
  const bad = {
    ...state(),
    'history.core.versions[0].legacyVersion.content.structuredOutput.value.references[0]': {
      token: 'actual-secret',
    },
  } as PromptWorkspaceState;
  expect(() => assertWorkspaceCredentialBoundary(bad, core)).toThrow();
});
