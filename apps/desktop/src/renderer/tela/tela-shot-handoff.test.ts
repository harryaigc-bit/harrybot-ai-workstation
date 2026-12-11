// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  consumePendingTelaShot,
  markTelaShotConsumed,
  onOpenTelaShot,
  peekPendingTelaShot,
  requestOpenTelaShot,
} from './tela-shot-handoff';

describe('tela-shot-handoff', () => {
  it('peeks non-destructively, enforces projectId on consume, and consumes each handoffId once', () => {
    const received: string[] = [];
    const unsubscribe = onOpenTelaShot((req) => {
      received.push(req.handoffId);
    });

    try {
      const issued = requestOpenTelaShot({
        projectId: 'proj-A',
        workId: 'work-1',
        divisionId: 'div-1',
        segmentId: 'seg-1',
        shotId: 'shot-2',
      });
      expect(issued.handoffId).toBeTruthy();
      expect(received).toEqual([issued.handoffId]);

      // Peeking does not clear the pending request
      expect(peekPendingTelaShot()?.handoffId).toBe(issued.handoffId);
      expect(peekPendingTelaShot()?.shotId).toBe('shot-2');

      // Wrong project cannot consume it
      expect(consumePendingTelaShot('proj-B')).toBeNull();
      expect(peekPendingTelaShot()?.handoffId).toBe(issued.handoffId);

      // Matching project consumes and clears once
      const firstConsume = consumePendingTelaShot('proj-A');
      expect(firstConsume?.handoffId).toBe(issued.handoffId);
      expect(peekPendingTelaShot()).toBeNull();
      expect(consumePendingTelaShot('proj-A')).toBeNull();

      // Duplicate event/consumption with same handoffId is rejected
      expect(markTelaShotConsumed(issued.handoffId)).toBe(false);

      // New request receives a fresh handoffId and is consumable once
      const second = requestOpenTelaShot({
        projectId: 'proj-A',
        workId: 'work-1',
        divisionId: 'div-1',
        segmentId: 'seg-1',
        shotId: 'shot-3',
      });
      expect(second.handoffId).not.toBe(issued.handoffId);
      expect(markTelaShotConsumed(second.handoffId)).toBe(true);
      expect(peekPendingTelaShot()).toBeNull();
      expect(consumePendingTelaShot('proj-A')).toBeNull();
    } finally {
      unsubscribe();
      vi.restoreAllMocks();
    }
  });
});
