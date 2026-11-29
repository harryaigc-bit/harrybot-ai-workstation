/**
 * Domain Payload Contributor Registry (M08-A16 Architecture Fix)
 *
 * Registry for DomainPayloadContributor instances.
 * The shared engine (DatabaseBindingService) resolves contributors
 * via this registry instead of hardcoded if-branching.
 *
 * Usage:
 *   const registry = new DomainPayloadContributorRegistry();
 *   registry.register(new ActionDomainPayloadContributor(actionRepo, actionSequenceService));
 *   registry.register(new DialogueDomainPayloadContributor(dialogueCaseService));
 *
 *   const contributor = registry.resolve(entry);
 *   if (contributor) {
 *     const domainPayload = contributor.getCanonicalPayload(entry);
 *   }
 */

import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayloadContributor } from './domain-payload-contributor';

/**
 * Registry for domain payload contributors.
 *
 * The shared engine does NOT know about specific categories (ACTION, DIALOGUE, etc.).
 * It only knows: resolve → getCanonicalPayload.
 *
 * Idempotency: register() uses the contributor's stable `key` for dedup.
 * If a contributor with the same key is already registered, the new one replaces it
 * (last-write-wins). This prevents duplicate registrations in multi-initialization
 * scenarios without breaking existing architecture.
 */
export class DomainPayloadContributorRegistry {
  private readonly contributors: DomainPayloadContributor[] = [];

  /**
   * Register a domain payload contributor.
   * Contributors are resolved in registration order (first match wins).
   *
   * Idempotent: if a contributor with the same `key` already exists,
   * it is replaced in-place (preserving order) to avoid duplicates.
   */
  register(contributor: DomainPayloadContributor): void {
    const existingIndex = this.contributors.findIndex((c) => c.key === contributor.key);
    if (existingIndex >= 0) {
      // Replace in-place to preserve registration order
      this.contributors[existingIndex] = contributor;
    } else {
      this.contributors.push(contributor);
    }
  }

  /**
   * Resolve the contributor for the given entry.
   * Returns the first registered contributor that supports the entry,
   * or null if no contributor supports it.
   */
  resolve(entry: DatabaseEntry): DomainPayloadContributor | null {
    for (const contributor of this.contributors) {
      if (contributor.supports(entry)) {
        return contributor;
      }
    }
    return null;
  }

  /**
   * Get all registered contributors (for testing/introspection).
   */
  getAll(): readonly DomainPayloadContributor[] {
    return this.contributors;
  }
}
