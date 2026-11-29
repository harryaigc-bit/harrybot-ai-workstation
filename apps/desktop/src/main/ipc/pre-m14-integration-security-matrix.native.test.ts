/**
 * Pre-M14 integration acceptance — whole-registry security matrix (native).
 *
 * ONE real `registerIpcHandlers()` call (strict path boundary, legacy guard, project-scoped
 * registrar, real services and migrations; only Electron is faked). Every registered channel is
 * called three ways and the outcome is checked:
 *   1. from an UNTRUSTED sender                       → refused, nothing readable leaks
 *   2. trusted sender, NO project open, a project id  → project-scoped channels refuse (Chinese)
 *   3. trusted sender, project A open, project B named → project-scoped channels refuse (Chinese)
 * A "refusal" is a rejection or an `{ ok: false }` envelope (Workflow / Execution style).
 * The test also writes the observed matrix to PRE_M14_MATRIX_OUT when that variable is set.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { decodeIpcError } from '@hairuibo/ipc-contracts';
import { registerIpcHandlers } from './handlers';
import { harness, newBase, usePaths, createProject, callAs } from './native-harness';

type Outcome = 'REFUSED' | 'RESOLVED' | 'UNREADABLE';
interface Probe {
  readonly outcome: Outcome;
  /** The code of the refusal (what refused the call), '' when it did not refuse. */
  readonly code: string;
}

/** Channels that are, by design, usable without a project (or without any caller context). */
const GLOBAL_GROUPS = new Set(['app', 'project', 'settings', 'library', 'location', 'dbentry']);
const group = (channel: string): string => channel.split(':')[1] ?? '';
/**
 * WorldMap V2 editor session channels of the application window: the unsaved-state flag, the connection
 * release and the answer to the window-close question. They carry no project data (the renderer cannot
 * name a project, path or grant on them), validate the sender (the untrusted-sender check above still
 * covers them) and are idempotent, so they are legitimately usable while no project is open.
 */
const WINDOW_SESSION_CHANNELS = new Set([
  'hairuibo:wmv2:dirty-set',
  'hairuibo:wmv2:disconnect',
  'hairuibo:wmv2:exit-decision',
]);

async function probe(sender: unknown, channel: string, request: unknown): Promise<Probe> {
  try {
    const value = await callAs(sender, channel, request);
    if (value !== null && typeof value === 'object' && (value as { ok?: unknown }).ok === false) {
      const code = (value as { error?: { code?: unknown } }).error?.code;
      return { outcome: 'REFUSED', code: typeof code === 'string' ? code : 'ENVELOPE' };
    }
    return { outcome: 'RESOLVED', code: '' };
  } catch (error) {
    const wire = `Error invoking remote method '${channel}': ${String(error)}`;
    if (wire.includes('[object Object]')) return { outcome: 'UNREADABLE', code: '' };
    const payload = decodeIpcError(new Error(wire));
    return payload.message.length > 0 && /[一-鿿]/u.test(payload.message)
      ? { outcome: 'REFUSED', code: payload.code }
      : { outcome: 'UNREADABLE', code: payload.code };
  }
}

describe('Pre-M14 whole-registry security matrix (native)', () => {
  const base = newBase('integration-matrix');
  let channels: string[] = [];
  const matrix: Record<string, { untrusted: Probe; noProject: Probe; wrongProject: Probe }> = {};
  let projectA = '';

  beforeAll(async () => {
    const paths = usePaths(base);
    registerIpcHandlers();
    channels = [...harness.handlers.keys()].sort();
    // no project open yet: a named project must be refused by every project-scoped channel
    for (const channel of channels) {
      matrix[channel] = {
        untrusted: await probe(harness.untrusted, channel, {}),
        noProject: await probe(harness.sender, channel, { projectId: 'project-none' }),
        wrongProject: { outcome: 'RESOLVED', code: '' },
      };
    }
    projectA = (await createProject(paths.parent, '安全矩阵')).projectId;
    // `project:close` (global, answers with any request) would close project A for every channel
    // probed after it: the project lifecycle group is probed last.
    const ordered = [
      ...channels.filter((c) => group(c) !== 'project'),
      ...channels.filter((c) => group(c) === 'project'),
    ];
    for (const channel of ordered) {
      matrix[channel]!.wrongProject = await probe(harness.sender, channel, {
        projectId: 'another-project',
      });
    }
    const out = process.env['PRE_M14_MATRIX_OUT'];
    if (out) {
      const reasons: Record<string, number> = {};
      for (const entry of Object.values(matrix)) {
        for (const key of ['untrusted', 'noProject', 'wrongProject'] as const) {
          const label = key + ':' + entry[key].outcome + ':' + entry[key].code;
          reasons[label] = (reasons[label] ?? 0) + 1;
        }
      }
      writeFileSync(
        join(out),
        JSON.stringify({ channels: channels.length, reasons, matrix }, null, 1),
      );
    }
  }, 240_000);

  afterAll(() => {
    harness.handlers.clear();
  });

  it('registers the real application surface', () => {
    expect(channels.length).toBeGreaterThan(500);
    expect(projectA).not.toBe('');
  });

  it('refuses every untrusted sender, readably', () => {
    const open = channels.filter((c) => matrix[c]!.untrusted.outcome !== 'REFUSED');
    // the only channel that may answer a caller of unknown origin: the public version number
    expect(open).toEqual(['hairuibo:app:get-version']);
  });

  it('never answers a named project when no project is open (project-scoped groups)', () => {
    const scoped = channels.filter(
      (c) => !GLOBAL_GROUPS.has(group(c)) && !WINDOW_SESSION_CHANNELS.has(c),
    );
    expect(scoped.filter((c) => matrix[c]!.noProject.outcome !== 'REFUSED')).toEqual([]);
  });

  it('never answers a project other than the open one (project-scoped groups)', () => {
    const scoped = channels.filter(
      (c) => !GLOBAL_GROUPS.has(group(c)) && !WINDOW_SESSION_CHANNELS.has(c),
    );
    expect(scoped.filter((c) => matrix[c]!.wrongProject.outcome !== 'REFUSED')).toEqual([]);
  });

  it('never produces an unreadable error', () => {
    const unreadable = channels.filter((c) =>
      Object.values(matrix[c]!).some((entry) => entry.outcome === 'UNREADABLE'),
    );
    expect(unreadable).toEqual([]);
  });
});
