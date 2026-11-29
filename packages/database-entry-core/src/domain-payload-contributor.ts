/**
 * Domain Payload Contributor (M08-A16 Architecture Fix)
 *
 * Generic extension point for domain-specific payload contribution
 * to A07 (checksum) and A08 (snapshot) operations.
 *
 * Instead of hardcoded if-branching in DatabaseBindingService:
 *   if ACTION → action payload
 *   if DIALOGUE → dialogue payload
 *   if LOCATION → ... (future)
 *
 * The shared engine resolves contributors via registry:
 *   entry → registry.resolve(entry) → contributor.getCanonicalPayload(entry)
 *
 * Invariants:
 * 1. A07 and A08 share the SAME canonical domain source
 * 2. No second version engine, no second snapshot engine
 * 3. Contributors are domain-specific, engine is generic
 */

import type { DatabaseEntry } from '@hairuibo/shared-types';

/**
 * Canonical domain payload contributed by a domain-specific contributor.
 *
 * - `key`: The payload key used in serialization (e.g., 'sequencePayload', 'dialoguePayload')
 * - `payload`: The canonical domain data (shared by A07 checksum and A08 snapshot)
 */
export interface DomainPayload {
  /** Payload key in the serialized snapshot (e.g., 'sequencePayload', 'dialoguePayload') */
  readonly key: string;
  /** Canonical domain data — shared source for A07 checksum and A08 snapshot */
  readonly payload: unknown;
}

/**
 * Domain Payload Contributor interface.
 *
 * Each domain (ACTION, DIALOGUE, LOCATION, SCENE, ...) implements this
 * to provide canonical payload data for A07/A08 operations.
 */
export interface DomainPayloadContributor {
  /**
   * Stable unique key for contributor identification and registry dedup.
   * Must be a domain-unique string (e.g., 'ACTION', 'DIALOGUE', 'SCENE_TEMPLATE', 'EXPRESSION_ACTION').
   * Used by DomainPayloadContributorRegistry to prevent duplicate registrations.
   */
  readonly key: string;

  /**
   * Determine if this contributor handles the given entry.
   * Returns true if the entry's entryType is supported by this contributor.
   */
  supports(entry: DatabaseEntry): boolean;

  /**
   * Get the canonical domain payload for the given entry.
   *
   * This is the SINGLE source of truth for both:
   * - A07 computeChecksum (hashes the canonical payload)
   * - A08 serializeEntry (embeds the canonical payload in snapshot)
   *
   * Returns null if the entry has no domain payload (e.g., ACTION with mode=SINGLE).
   */
  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null;
}
