/**
 * M04 AssetExistenceChecker — Production Adapter
 *
 * Implements the AssetExistenceChecker port defined in @hairuibo/database.
 * This is the SINGLE production adapter that connects SpatialAnchor's
 * assetRef validation to M04's real Asset truth.
 *
 * Architecture:
 * - Port: AssetExistenceChecker interface (defined in @hairuibo/database)
 * - Adapter: M04AssetExistenceChecker (this file, in @hairuibo/asset-core)
 * - Underlying truth: AssetRepository.findByIdAndProject() from M04
 * - No second Asset lookup, no second Asset truth
 *
 * A22 ABSOLUTE FINAL: This adapter is MANDATORY when assetRef is present.
 * Composition root MUST inject this adapter into SpatialAnchorServiceDeps.
 */

import { AssetRepository } from './asset-repository';
import type { AssetExistenceChecker } from '@hairuibo/database';

/**
 * Production M04 AssetExistenceChecker.
 *
 * Verifies that an assetRef points to a real, non-deleted, accessible Asset
 * in the M04 Asset Engine. Uses AssetRepository.findByIdAndProject() as the
 * single source of truth — no duplicate lookup, no fake data.
 *
 * Lifecycle states:
 * - ACTIVE → valid (returns null)
 * - RECYCLED → unresolvable (returns 'UNRESOLVABLE')
 * - Any other non-ACTIVE state → unresolvable
 * - deletedAt !== null → deleted (returns 'DELETED')
 * - Not found → not found (returns 'NOT_FOUND')
 */
export class M04AssetExistenceChecker implements AssetExistenceChecker {
  private readonly assetRepo: AssetRepository;

  constructor(assetRepo: AssetRepository) {
    this.assetRepo = assetRepo;
  }

  /**
   * Verify that an assetRef points to a real, accessible M04 Asset.
   *
   * @param assetRef - The Asset ID to verify
   * @param projectId - The project scope for the lookup
   * @returns null if valid, or a reason string:
   *   - 'NOT_FOUND' — Asset does not exist in this project
   *   - 'DELETED' — Asset exists but is soft-deleted
   *   - 'UNRESOLVABLE' — Asset exists but not in ACTIVE lifecycle state
   */
  verifyAssetRef(assetRef: string, projectId: string): string | null {
    const asset = this.assetRepo.findByIdAndProject(assetRef, projectId, true);

    if (asset === null) {
      return 'NOT_FOUND';
    }

    if (asset.deletedAt !== null) {
      return 'DELETED';
    }

    if (asset.lifecycleState !== 'ACTIVE') {
      return 'UNRESOLVABLE';
    }

    return null; // Valid: exists, not deleted, ACTIVE
  }
}
