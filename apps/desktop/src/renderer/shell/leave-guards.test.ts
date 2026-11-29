import { describe, expect, it, vi } from 'vitest';
import { confirmLeaveProject, registerLeaveGuard } from './leave-guards';

describe('leave guards', () => {
  it('allows leaving when no module registered a guard', async () => {
    expect(await confirmLeaveProject('PROJECT_SWITCH')).toBe(true);
  });

  it('asks every guard in turn and stops at the first refusal', async () => {
    const order: string[] = [];
    const a = vi.fn(async () => (order.push('a'), true));
    const b = vi.fn(async () => (order.push('b'), false));
    const c = vi.fn(async () => (order.push('c'), true));
    const off = [registerLeaveGuard(a), registerLeaveGuard(b), registerLeaveGuard(c)];
    expect(await confirmLeaveProject('PROJECT_CLOSE')).toBe(false);
    expect(order).toEqual(['a', 'b']);
    expect(c).not.toHaveBeenCalled();
    off.forEach((fn) => fn());
  });

  it('forgets a guard once its module unregistered it', async () => {
    const guard = vi.fn(async () => false);
    const off = registerLeaveGuard(guard);
    expect(await confirmLeaveProject('PROJECT_SWITCH')).toBe(false);
    off();
    expect(await confirmLeaveProject('PROJECT_SWITCH')).toBe(true);
    expect(guard).toHaveBeenCalledTimes(1);
  });

  it('passes the reason to the guard', async () => {
    const guard = vi.fn(async () => true);
    const off = registerLeaveGuard(guard);
    await confirmLeaveProject('PROJECT_CLOSE');
    expect(guard).toHaveBeenCalledWith('PROJECT_CLOSE');
    off();
  });
});
