import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { WorkflowExportResult, WorkflowPackageFile } from '@hairuibo/workflow-domain';
import { safePackageDirectory, packageFilePath } from './package-path';
import { sha256 } from './package-files';
function integrity(): never {
  throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出包文件缺失、已变化或校验清单无效。');
}
export async function verifyWorkflowPackage(location: string): Promise<WorkflowExportResult> {
  return verifyWorkflowPackageSync(location);
}
export function verifyWorkflowPackageSync(location: string): WorkflowExportResult {
  const root = safePackageDirectory(location);
  const listing = new Set<string>();
  function walk(directory: string, prefix = ''): void {
    for (const name of readdirSync(directory)) {
      const path = prefix + name,
        full = packageFilePath(root, path),
        stat = lstatSync(full);
      if (stat.isSymbolicLink()) integrity();
      if (stat.isDirectory()) walk(full, path + '/');
      else if (stat.isFile()) listing.add(path);
      else integrity();
      if (listing.size > 20001) integrity();
    }
  }
  walk(root);
  if (
    lstatSync(join(root, 'checksums.json')).size > 5 * 1024 * 1024 ||
    lstatSync(join(root, 'manifest.json')).size > 64 * 1024 * 1024
  )
    integrity();
  const checksumBytes = readFileSync(join(root, 'checksums.json'));
  if (checksumBytes.length > 5 * 1024 * 1024) integrity();
  const parsed: unknown = JSON.parse(checksumBytes.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || !('files' in parsed) || !Array.isArray(parsed.files))
    integrity();
  const files: WorkflowPackageFile[] = [];
  for (const raw of parsed.files as unknown[]) {
    if (
      !raw ||
      typeof raw !== 'object' ||
      !('path' in raw) ||
      typeof raw.path !== 'string' ||
      !('hashSha256' in raw) ||
      typeof raw.hashSha256 !== 'string' ||
      !('sizeBytes' in raw) ||
      typeof raw.sizeBytes !== 'number' ||
      raw.path === 'checksums.json' ||
      !listing.delete(raw.path)
    )
      integrity();
    const path = packageFilePath(root, raw.path),
      stat = lstatSync(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size !== raw.sizeBytes ||
      stat.size > 512 * 1024 * 1024
    )
      integrity();
    const bytes = readFileSync(path);
    if (sha256(bytes) !== raw.hashSha256) integrity();
    files.push({ path: raw.path, sizeBytes: raw.sizeBytes, hashSha256: raw.hashSha256 });
  }
  if (
    listing.size !== 1 ||
    !listing.has('checksums.json') ||
    !files.some((file) => file.path === 'manifest.json')
  )
    integrity();
  const manifestBytes = readFileSync(join(root, 'manifest.json'));
  const manifest: unknown = JSON.parse(manifestBytes.toString('utf8'));
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    !('exportId' in manifest) ||
    typeof manifest.exportId !== 'string' ||
    !('schemaVersion' in manifest) ||
    manifest.schemaVersion !== 'hairuibo-workflow-package/1'
  )
    integrity();
  files.push({
    path: 'checksums.json',
    sizeBytes: checksumBytes.length,
    hashSha256: sha256(checksumBytes),
  });
  return {
    exportId: manifest.exportId,
    location: root,
    files,
    manifestHashSha256: sha256(manifestBytes),
    checksumsHashSha256: sha256(checksumBytes),
  };
}
