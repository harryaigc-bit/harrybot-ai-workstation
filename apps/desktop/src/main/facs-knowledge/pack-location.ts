/**
 * FACS Knowledge runtime bundle location (Main-process decision only).
 *
 * The Renderer never supplies, sees or influences this path. Whatever is found
 * here is still only committed if the loader verifies it against a pinned,
 * sealed source pack (source identity + SHA-256), so a wrong directory can at
 * worst produce an ERROR state, never foreign knowledge.
 *
 *   packaged app : <resourcesPath>/facs-knowledge/runtime-bundle
 *   development  : HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR (Main environment), else
 *                  <appPath>/resources/facs-knowledge/runtime-bundle
 *
 * The environment override is ignored in packaged builds.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const FACS_KNOWLEDGE_BUNDLE_DIR_ENV = 'HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR';
const BUNDLE_MANIFEST = 'RUNTIME_BUNDLE_MANIFEST.json';

export interface PackLocationInput {
  readonly isPackaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly pathExists?: (path: string) => boolean;
}

export function resolveFacsKnowledgeBundleDirectory(input: PackLocationInput): string {
  if (input.isPackaged) {
    const primary = join(input.resourcesPath, 'facs-knowledge', 'runtime-bundle');
    const fallback = join(input.appPath, 'resources', 'facs-knowledge', 'runtime-bundle');
    const check = input.pathExists ?? existsSync;
    if (!check(join(primary, BUNDLE_MANIFEST)) && check(join(fallback, BUNDLE_MANIFEST))) {
      return fallback;
    }
    return primary;
  }
  const override = input.env[FACS_KNOWLEDGE_BUNDLE_DIR_ENV];
  if (override !== undefined && override.length > 0) return override;
  return join(input.appPath, 'resources', 'facs-knowledge', 'runtime-bundle');
}
