/**
 * Vitest setupFile: yield the worker's event loop after every test.
 *
 * The sql.js-backed tests here are almost entirely synchronous, and Vitest's
 * runner chains tests through microtasks only. In a long file (e.g. the
 * 593-test database-entry-core.test.ts, ~60s) the worker's macrotask queue
 * is never drained, so replies to the runner's "onTaskUpdate" RPCs are not
 * read until the file ends — by which time birpc's 60s per-call timer has
 * already fired ("Timeout calling onTaskUpdate").
 *
 * setImmediate runs in the check phase, after the poll phase, so awaiting it
 * lets pending IPC replies resolve their RPC calls between tests. The reference
 * is captured at load time so a test enabling fake timers cannot stall it.
 */
import { afterEach } from 'vitest';

const realSetImmediate = globalThis.setImmediate;

afterEach(() => new Promise<void>((resolve) => realSetImmediate(resolve)));
