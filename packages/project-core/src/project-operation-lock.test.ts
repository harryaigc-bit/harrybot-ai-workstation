/**
 * Project Operation Lock Tests
 *
 * Tests lock acquisition, release, conflict detection, force release, and withLock/withLockSync.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ProjectOperationLock } from './project-operation-lock';
import { HairuiboError } from '@hairuibo/error-codes';

let lock: ProjectOperationLock;

beforeEach(() => {
  lock = new ProjectOperationLock();
});

describe('ProjectOperationLock', () => {
  describe('acquire', () => {
    it('should acquire a lock successfully', () => {
      const result = lock.acquire('project-1', 'RESTORE', 'Restore from backup');
      expect(result.acquired).toBe(true);
      expect(result.lockEntry).toBeDefined();
      expect(result.lockEntry!.projectId).toBe('project-1');
      expect(result.lockEntry!.operationType).toBe('RESTORE');
      expect(result.lockEntry!.operationId).toBeTruthy();
    });

    it('should reject concurrent lock on same project', () => {
      const first = lock.acquire('project-1', 'RESTORE');
      expect(first.acquired).toBe(true);

      const second = lock.acquire('project-1', 'DUPLICATE');
      expect(second.acquired).toBe(false);
      expect(second.conflictingLock).toBeDefined();
      expect(second.conflictingLock!.operationType).toBe('RESTORE');
      expect(second.message).toContain('locked');
    });

    it('should allow locks on different projects', () => {
      const r1 = lock.acquire('project-1', 'RESTORE');
      const r2 = lock.acquire('project-2', 'DUPLICATE');
      expect(r1.acquired).toBe(true);
      expect(r2.acquired).toBe(true);
    });
  });

  describe('release', () => {
    it('should release a held lock', () => {
      const result = lock.acquire('project-1', 'RESTORE');
      expect(lock.isLocked('project-1')).toBe(true);

      lock.release('project-1', result.lockEntry!.operationId);
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should be idempotent when releasing non-existent lock', () => {
      expect(() => lock.release('project-1', 'op-nonexistent')).not.toThrow();
    });

    it('should throw when releasing with wrong operationId', () => {
      lock.acquire('project-1', 'RESTORE');
      expect(() => lock.release('project-1', 'wrong-op-id')).toThrow(HairuiboError);
    });

    it('should allow re-acquiring after release', () => {
      const first = lock.acquire('project-1', 'RESTORE');
      lock.release('project-1', first.lockEntry!.operationId);

      const second = lock.acquire('project-1', 'DUPLICATE');
      expect(second.acquired).toBe(true);
      expect(second.lockEntry!.operationType).toBe('DUPLICATE');
    });
  });

  describe('forceRelease', () => {
    it('should force-release a lock and return the entry', () => {
      lock.acquire('project-1', 'RESTORE');
      const entry = lock.forceRelease('project-1');
      expect(entry).not.toBeNull();
      expect(entry!.operationType).toBe('RESTORE');
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should return null when no lock held', () => {
      const entry = lock.forceRelease('project-1');
      expect(entry).toBeNull();
    });
  });

  describe('isLocked', () => {
    it('should return false when no lock held', () => {
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should return true when lock held', () => {
      lock.acquire('project-1', 'RESTORE');
      expect(lock.isLocked('project-1')).toBe(true);
    });
  });

  describe('getActiveLock', () => {
    it('should return null when no lock held', () => {
      expect(lock.getActiveLock('project-1')).toBeNull();
    });

    it('should return the active lock entry', () => {
      const result = lock.acquire('project-1', 'RESTORE', 'Test description');
      const active = lock.getActiveLock('project-1');
      expect(active).not.toBeNull();
      expect(active!.operationId).toBe(result.lockEntry!.operationId);
      expect(active!.description).toBe('Test description');
    });
  });

  describe('getAllActiveLocks', () => {
    it('should return empty array when no locks', () => {
      expect(lock.getAllActiveLocks()).toHaveLength(0);
    });

    it('should return all active locks', () => {
      lock.acquire('project-1', 'RESTORE');
      lock.acquire('project-2', 'DUPLICATE');
      expect(lock.getAllActiveLocks()).toHaveLength(2);
    });
  });

  describe('releaseAll', () => {
    it('should release all locks and return count', () => {
      lock.acquire('project-1', 'RESTORE');
      lock.acquire('project-2', 'DUPLICATE');
      lock.acquire('project-3', 'IMPORT');

      const count = lock.releaseAll();
      expect(count).toBe(3);
      expect(lock.isLocked('project-1')).toBe(false);
      expect(lock.isLocked('project-2')).toBe(false);
      expect(lock.isLocked('project-3')).toBe(false);
    });
  });

  describe('withLock', () => {
    it('should acquire and release lock around async operation', async () => {
      const result = await lock.withLock('project-1', 'RESTORE', async () => {
        expect(lock.isLocked('project-1')).toBe(true);
        return 'done';
      });
      expect(result).toBe('done');
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should release lock even if operation throws', async () => {
      await expect(
        lock.withLock('project-1', 'RESTORE', async () => {
          throw new Error('operation failed');
        }),
      ).rejects.toThrow('operation failed');
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should throw HairuiboError if lock cannot be acquired', async () => {
      lock.acquire('project-1', 'RESTORE');
      await expect(lock.withLock('project-1', 'DUPLICATE', async () => 'never')).rejects.toThrow(
        HairuiboError,
      );
    });
  });

  describe('withLockSync', () => {
    it('should acquire and release lock around sync operation', () => {
      const result = lock.withLockSync('project-1', 'RESTORE', () => {
        expect(lock.isLocked('project-1')).toBe(true);
        return 42;
      });
      expect(result).toBe(42);
      expect(lock.isLocked('project-1')).toBe(false);
    });

    it('should release lock even if sync operation throws', () => {
      expect(() =>
        lock.withLockSync('project-1', 'RESTORE', () => {
          throw new Error('sync fail');
        }),
      ).toThrow('sync fail');
      expect(lock.isLocked('project-1')).toBe(false);
    });
  });
});
