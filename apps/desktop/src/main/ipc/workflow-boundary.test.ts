import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import * as boundary from './workflow-boundary';
import { workflowIpcError } from './workflow-ipc-error';
import { isHairuiboErrorCode } from '@hairuibo/error-codes';
const scope = () => ({
  projectId: randomUUID(),
  sessionId: 'session-native',
  requestId: randomUUID(),
});
it('unknown errors cross IPC as registered Chinese messages without paths, SQL or tokens', () => {
  const error = workflowIpcError(new Error('SELECT * FROM secret C:/private.sqlite apiKey=secret'));
  expect(isHairuiboErrorCode(error.code)).toBe(true);
  expect(error.message).toContain('工作流');
  expect(JSON.stringify(error)).not.toMatch(/SELECT|private|apiKey|secret/u);
});
it('validates a closed request shape and rejects arbitrary renderer file paths, JSON and generation pickers', () => {
  expect(boundary.validateWorkflowRequest).toBeTypeOf('function');
  for (const extra of [
    { path: 'C:/private.json' },
    { rawJson: '{}' },
    { generationSegmentId: randomUUID() },
  ])
    expect(() =>
      boundary.validateWorkflowRequest('hairuibo:workflow:import', { ...scope(), ...extra }),
    ).toThrow();
  expect(() => boundary.validateWorkflowRequest('hairuibo:workflow:import', scope())).not.toThrow();
});
it('one current-session witness detects close, wrong project and readonly changes', () => {
  expect(boundary.workflowSessionGuard).toBeTypeOf('function');
  const request = scope();
  let current: { projectId: string; sessionId: string; readOnly: boolean } | null = {
    ...request,
    readOnly: false,
  };
  const guard = boundary.workflowSessionGuard(() => current, request, true);
  guard();
  current.readOnly = true;
  expect(() => guard()).toThrow();
  current = { ...request, readOnly: false, projectId: randomUUID() };
  expect(() => guard()).toThrow();
  current = null;
  expect(() => guard()).toThrow();
});
