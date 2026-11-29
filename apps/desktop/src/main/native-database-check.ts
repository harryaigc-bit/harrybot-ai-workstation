/**
 * Start-up check of the native database addon (better-sqlite3).
 *
 * The addon is compiled for ONE runtime: the Node ABI (tests, tooling) or Electron's. When it was built for the
 * other one, every database open fails with the same generic "数据库连接失败" and nothing in the Main process
 * says why. This check loads the addon once at start-up and, when it cannot be loaded, writes the real reason
 * (including both ABI numbers) to the console and to `<logs>/startup-diagnostics.log`, so the cause is
 * visible without a debugger. It changes nothing and never touches any user data (an in-memory database only).
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { isNativeModuleMismatch } from '@hairuibo/database';

export interface NativeDatabaseStatus {
  readonly ok: boolean;
  /** The addon's own error text (English, as thrown). */
  readonly detail: string | null;
  readonly mismatch: boolean;
  /** `NODE_MODULE_VERSION` numbers found in the error text: [built for, required by this runtime]. */
  readonly abi: readonly number[];
}

export function checkNativeDatabase(load: () => void = defaultLoad): NativeDatabaseStatus {
  try {
    load();
    return { ok: true, detail: null, mismatch: false, abi: [] };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const abi = [...detail.matchAll(/NODE_MODULE_VERSION (\d+)/g)].map((match) => Number(match[1]));
    return { ok: false, detail, mismatch: isNativeModuleMismatch(detail), abi };
  }
}

function defaultLoad(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Database = require('better-sqlite3') as new (file: string) => { close(): void };
  new Database(':memory:').close();
}

/** One readable line (plus the raw text) for the diagnostics log. */
export function describeNativeStatus(status: NativeDatabaseStatus, runtime: string): string {
  if (status.ok) return `database addon OK (${runtime})`;
  const built = status.abi[0];
  const needs = status.abi[1];
  const hint = status.mismatch
    ? `The better-sqlite3 binary was built for another runtime${built !== undefined && needs !== undefined ? ` (ABI ${built}, this runtime needs ${needs})` : ''}. ` +
      'Development: run `pnpm native:electron` and restart (tests need `pnpm native:node`). Packaged app: reinstall. No user data was changed.'
    : 'The better-sqlite3 addon could not be loaded.';
  return `${hint}\n  runtime: ${runtime}\n  raw: ${status.detail ?? ''}`;
}

export function reportNativeDatabase(
  logsDir: string,
  status: NativeDatabaseStatus,
  runtime: string,
): void {
  const line = `[${new Date().toISOString()}] ${describeNativeStatus(status, runtime)}\n`;
  if (!status.ok) console.error(`[启动] 数据库组件无法加载：${line}`);
  try {
    mkdirSync(logsDir, { recursive: true });
    appendFileSync(join(logsDir, 'startup-diagnostics.log'), line, 'utf8');
  } catch {
    // diagnostics must never stop the application
  }
}
