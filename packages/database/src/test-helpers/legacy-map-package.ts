/**
 * CR-04 B14 — TEST-ONLY: render a package in the legacy 1.0.0 layout.
 *
 * Production never writes 1.0.0 any more (and never downgrades). The legacy import path is still
 * supported and pinned, so the tests need genuine 1.0.0 packages. This helper reproduces the exact
 * 1.0.0 shape by construction: the 13 original sections without the live terrain Placement, the
 * 1.0.0 manifest metadata, and an integrity block over exactly that content. (A byte-for-byte file
 * written by the pre-1.1.0 exporter is kept as a fixture too: see legacy-fixtures.)
 */
import {
  MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS,
  type MapPackage,
  type MapPackageRow,
} from '@hairuibo/shared-types';
import { canonicalStringify, countPackageContent } from '@hairuibo/world-map-core';
import { Sha256Service } from '../services/sha256-service';

const sha = new Sha256Service();

export function toLegacyPackage(pkg: MapPackage): MapPackage {
  const source = pkg.content as unknown as Record<string, unknown>;
  const content: Record<string, unknown> = { map: source['map'], unit: source['unit'] };
  for (const section of MAP_PACKAGE_SECTIONS) {
    const rows = source[section] as readonly MapPackageRow[];
    content[section] =
      section === 'terrains'
        ? rows.map((row) => {
            const legacy: Record<string, string | number | null> = { ...row };
            delete legacy['placement_json']; // 1.0.0 never carried the live Placement
            return legacy;
          })
        : rows;
  }
  const sectionHashes: Record<string, string> = {
    map: sha.hashString(canonicalStringify(content['map'])).hex,
    unit: sha.hashString(canonicalStringify(content['unit'])).hex,
  };
  for (const section of MAP_PACKAGE_SECTIONS)
    sectionHashes[section] = sha.hashString(canonicalStringify(content[section])).hex;
  const counts = countPackageContent(content as unknown as MapPackage['content']);
  const meta = JSON.parse(pkg.manifest.metadata ?? '{}') as Record<string, unknown>;
  return {
    packageFormat: pkg.packageFormat,
    manifest: {
      ...pkg.manifest,
      schemaVersion: MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
      metadata: JSON.stringify({
        sourceMapName: meta['sourceMapName'],
        unit: meta['unit'],
        counts,
      }),
    },
    integrity: {
      algorithm: 'SHA-256',
      contentHash: sha.hashString(canonicalStringify(content)).hex,
      sectionHashes,
    },
    content: content as unknown as MapPackage['content'],
  };
}
