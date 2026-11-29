/**
 * AUTHORED TEST FIXTURES for the M13 ComfyUI runtime adapter. The stub server and fake frontend are
 * not ComfyUI; the real bridge scripts run against them in a VM sandbox. Never evidence of live
 * ComfyUI execution.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';
import { FAKE_FRONTEND_SCRIPT } from '../../../../../../scripts/m13/comfy-stub-server.mjs';
import { ComfyConnection } from '../comfy-connection';

export function runtimeFixtureRoot(name: string): string {
  const base = resolve('../../.tmp/m13/runtime-fixtures', name);
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, 'case-'));
}

export function connectedTo(port: number): ComfyConnection {
  const connection = new ComfyConnection();
  const revision = connection.setEndpoint(normalizeComfyEndpoint(`127.0.0.1:${port}`), 'SESSION');
  connection.markConnected(revision);
  connection.markFrontend(revision, 'stub-1.0.0');
  return connection;
}

export interface StubFrontend {
  execute: (script: string) => Promise<unknown>;
  window: Record<string, unknown>;
}

/** The stub page's fake frontend, hosted in a VM sandbox that talks to the stub over real HTTP. */
export function createStubFrontend(
  baseUrl: string,
  nodes: string[],
  options: { withoutQueueApi?: boolean } = {},
): StubFrontend {
  const window: Record<string, unknown> = {
    __COMFY_STUB_BASE__: baseUrl.replace(/\/$/u, ''),
    __COMFY_STUB_NODES__: nodes,
  };
  const context = createContext({ window, fetch });
  runInContext(FAKE_FRONTEND_SCRIPT, context);
  if (options.withoutQueueApi) window['comfyAPI'] = undefined;
  return {
    window,
    execute: (script: string): Promise<unknown> =>
      Promise.resolve(runInContext(script, context) as unknown).then(
        (value): unknown => JSON.parse(JSON.stringify(value ?? null)) as unknown,
      ),
  };
}
