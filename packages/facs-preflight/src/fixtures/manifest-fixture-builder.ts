/**
 * In-memory Morph Manifest test fixture builder.
 *
 * TEST FIXTURES ONLY — canonicalAU is a fixed placeholder and carries no
 * Canonical FACS meaning. This is not, and must not become, an AU list.
 */

export const FIXTURE_CANONICAL_AU_PLACEHOLDER = 'FIXTURE_PLACEHOLDER_NOT_CANONICAL';
export const FIXTURE_ASSET_VERSION = 'preflight-fixture-0.0.0';

export function buildFixtureManifestEntry(
  morphName: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    morphName,
    canonicalAU: FIXTURE_CANONICAL_AU_PLACEHOLDER,
    side: 'CENTER',
    description: 'Preflight test fixture entry.',
    supportedIntensityRange: [0, 1],
    status: 'DRAFT',
    assetVersion: FIXTURE_ASSET_VERSION,
    ...overrides,
  };
}

export function buildFixtureManifest(
  morphNames: readonly string[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    assetVersion: FIXTURE_ASSET_VERSION,
    preflightTestFixture: true,
    morphs: morphNames.map((name) => buildFixtureManifestEntry(name, overrides)),
  };
}
