/**
 * Lifecycle contributor atomicity — M08-F03 (F03.7 transaction rollback).
 *
 * Clone and Restore run module contributors (Asset / Character / Story / Location / …)
 * whose ID-remap steps re-key every project-owned entity. Those steps previously caught a
 * contributor error, logged a warning and continued, which would commit a half-remapped
 * clone / restore (orphan children, leaked source ids). The Import service already treated
 * a contributor failure as fatal; Clone and Restore must behave the same so the outer
 * staging transaction is discarded and no half project is left behind.
 *
 * These tests pin that fail-fast contract at the contributor-runner seam.
 */

import { describe, it, expect, vi } from 'vitest';
import { ProjectDuplicateService } from './project-duplicate-service';
import { ProjectRestoreService } from './project-restore-service';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

const fakeDb = {} as never;

describe('Project clone contributors fail fast (M08-F03)', () => {
  it('aborts and stops invoking contributors when copy/remap throws', async () => {
    const service = new ProjectDuplicateService();
    const failing = {
      name: 'location-clone',
      contributeClone: vi.fn().mockResolvedValue(undefined),
      remapProjectReferences: vi.fn().mockRejectedValue(new Error('FK integrity check failed')),
    };
    const later = {
      name: 'later-clone',
      contributeClone: vi.fn().mockResolvedValue(undefined),
      remapProjectReferences: vi.fn().mockResolvedValue(undefined),
    };
    service.registerCloneContributor(failing);
    service.registerCloneContributor(later);

    await expect(
      (
        service as unknown as {
          runCloneContributors: (...args: unknown[]) => Promise<void>;
        }
      ).runCloneContributors('src', '/src', 'new', '/staging', fakeDb),
    ).rejects.toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED,
    });

    expect(failing.contributeClone).toHaveBeenCalledTimes(1);
    expect(failing.remapProjectReferences).toHaveBeenCalledTimes(1);
    // Cleanup precedes all remaps so the operation can allocate one complete ID map.
    expect(later.contributeClone).toHaveBeenCalledTimes(1);
    // The remap failure still prevents every subsequent owner rewrite.
    expect(later.remapProjectReferences).not.toHaveBeenCalled();
  });

  it('runs every contributor (copy + remap) on the happy path', async () => {
    const service = new ProjectDuplicateService();
    const first = {
      name: 'a-clone',
      contributeClone: vi.fn().mockResolvedValue(undefined),
      remapProjectReferences: vi.fn().mockResolvedValue(undefined),
    };
    const second = {
      name: 'b-clone',
      contributeClone: vi.fn().mockResolvedValue(undefined),
    };
    service.registerCloneContributor(first);
    service.registerCloneContributor(second);

    await (
      service as unknown as {
        runCloneContributors: (...args: unknown[]) => Promise<void>;
      }
    ).runCloneContributors('src', '/src', 'new', '/staging', fakeDb);

    expect(first.contributeClone).toHaveBeenCalledTimes(1);
    expect(first.remapProjectReferences).toHaveBeenCalledTimes(1);
    expect(second.contributeClone).toHaveBeenCalledTimes(1);
  });

  it('wraps a non-Hairuibo contributor error in a typed PROJECT_DUPLICATE_FAILED', async () => {
    const service = new ProjectDuplicateService();
    service.registerCloneContributor({
      name: 'boom-clone',
      contributeClone: vi.fn().mockRejectedValue(new Error('disk full')),
    });

    try {
      await (
        service as unknown as {
          runCloneContributors: (...args: unknown[]) => Promise<void>;
        }
      ).runCloneContributors('src', '/src', 'new', '/staging', fakeDb);
      throw new Error('expected runCloneContributors to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED);
      expect((error as HairuiboError).message).toContain('boom-clone');
    }
  });
});

describe('Project restore contributors fail fast (M08-F03)', () => {
  it('aborts and stops invoking contributors when restore throws', async () => {
    const service = new ProjectRestoreService();
    const failing = {
      name: 'location-restore',
      contributeRestore: vi.fn().mockRejectedValue(new Error('orphan anchor after restore')),
    };
    const later = {
      name: 'later-restore',
      contributeRestore: vi.fn().mockResolvedValue(undefined),
    };
    service.registerRestoreContributor(failing);
    service.registerRestoreContributor(later);

    await expect(
      (
        service as unknown as {
          runRestoreContributors: (...args: unknown[]) => Promise<void>;
        }
      ).runRestoreContributors('proj', '/staging', fakeDb),
    ).rejects.toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_RESTORE_FAILED,
    });

    expect(failing.contributeRestore).toHaveBeenCalledTimes(1);
    expect(later.contributeRestore).not.toHaveBeenCalled();
  });
});
