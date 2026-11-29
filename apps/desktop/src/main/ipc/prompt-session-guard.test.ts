import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PromptSessionGuard, type PromptActiveSession } from './prompt-session-guard';

function fixture() {
  let active: PromptActiveSession | null = {
    projectId: randomUUID(),
    sessionId: `session-${randomUUID()}`,
    readOnly: false,
  };
  const request = {
    projectId: active.projectId,
    sessionId: active.sessionId,
    requestId: randomUUID(),
    revision: 0,
  };
  return {
    guard: new PromptSessionGuard(() => active),
    request,
    change(value: PromptActiveSession | null) {
      active = value;
    },
  };
}
it('rejects closed, malformed, borrowed and read-only calls before starting work', () => {
  const { guard, request, change } = fixture();
  expect(() => guard.begin({ ...request, projectId: 'bad-id' }, true)).toThrow();
  expect(() => guard.begin({ ...request, projectId: randomUUID() }, true)).toThrow();
  expect(() => guard.begin({ ...request, revision: -1 }, true)).toThrow();
  change({ ...request, readOnly: true });
  expect(() => guard.begin(request, true)).toThrow();
  expect(() => guard.begin(request, false)).not.toThrow();
  change(null);
  expect(() => guard.begin(request, false)).toThrow();
});
it.each(['close', 'switch', 'reopen', 'readOnly', 'supersede', 'cancel'] as const)(
  'rejects the late origin token after %s',
  (operation) => {
    const { guard, request, change } = fixture();
    const token = guard.begin(request, true);
    if (operation === 'close') change(null);
    if (operation === 'switch')
      change({ projectId: randomUUID(), sessionId: `session-${randomUUID()}`, readOnly: false });
    if (operation === 'reopen')
      change({ ...request, sessionId: `session-${randomUUID()}`, readOnly: false });
    if (operation === 'readOnly') change({ ...request, readOnly: true });
    if (operation === 'supersede') guard.begin({ ...request, requestId: randomUUID() }, true);
    if (operation === 'cancel') expect(guard.cancel(request.requestId)).toBe(true);
    expect(() => guard.check(token)).toThrow();
  },
);
it('keeps a pending operation while reading models and only cancels its own request', () => {
  const { guard, request } = fixture();
  const token = guard.begin(request, true);
  const reading = guard.begin({ ...request, requestId: randomUUID() }, false);
  expect(guard.cancel(randomUUID())).toBe(false);
  expect(() => guard.check(token)).not.toThrow();
  guard.dispose();
  expect(() => guard.check(reading)).toThrow();
  expect(token.controller.signal.aborted).toBe(true);
});
