/**
 * The real sealed PACK-v001 runtime bundle the integration tests run against: the bundle the desktop app
 * ships (`apps/desktop/resources/facs-knowledge/runtime-bundle`), unless HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR
 * points to another one. They are skipped only when neither exists. No production path is hard-coded.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SHIPPED = resolve(
  __dirname,
  '../../../../apps/desktop/resources/facs-knowledge/runtime-bundle',
);

export function realBundleDir(): string | undefined {
  const override = process.env['HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR'];
  if (override !== undefined && override.length > 0) return override;
  return existsSync(SHIPPED) ? SHIPPED : undefined;
}
