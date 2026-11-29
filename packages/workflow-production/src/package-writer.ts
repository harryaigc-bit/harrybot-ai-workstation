import { mkdirSync, writeFileSync, renameSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { WorkflowExportPlan, WorkflowExportResult } from '@hairuibo/workflow-domain';
import type { ResolvedWorkflowSource } from './source-resolver';
import { packageFiles } from './package-files';
import { safePackageDirectory, packageFilePath } from './package-path';
import { verifyWorkflowPackageSync } from './package-verifier';
export async function writeWorkflowPackage(
  plan: WorkflowExportPlan,
  destination: string,
  source: ResolvedWorkflowSource,
  commit: (result: WorkflowExportResult) => void,
): Promise<WorkflowExportResult> {
  source.assertCurrent();
  const files = packageFiles(plan, source),
    parent = safePackageDirectory(destination, true);
  if (!/^[0-9a-f-]{36}$/iu.test(plan.id))
    throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出标识无效。');
  const final = join(parent, `工作流-${plan.id}`),
    staging = join(parent, `.hairuibo-${plan.id}-${randomUUID()}`);
  if (existsSync(final))
    throw new WorkflowContractError('OUTPUT_EXISTS', '导出包已存在，不会覆盖。');
  let published = false,
    created = false;
  try {
    await source.revalidate();
    source.assertCurrent();
    safePackageDirectory(parent, true);
    mkdirSync(staging);
    created = true;
    for (const [path, bytes] of files) {
      const target = packageFilePath(staging, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { flag: 'wx' });
    }
    await source.revalidate();
    source.assertCurrent();
    safePackageDirectory(parent, true);
    const verified = verifyWorkflowPackageSync(staging);
    if (existsSync(final))
      throw new WorkflowContractError('OUTPUT_EXISTS', '导出包已存在，不会覆盖。');
    // No async boundary between the final source witness, publication and record commit.
    renameSync(staging, final);
    published = true;
    const result = { ...verified, location: final };
    source.assertCurrent();
    commit(result);
    return result;
  } catch (error) {
    // Cleanup only our own ordinary directory under the same verified parent.
    safePackageDirectory(parent, true);
    const owned = published ? final : staging;
    if (created && existsSync(owned)) {
      safePackageDirectory(owned);
      rmSync(owned, { recursive: true, force: true });
    }
    throw error;
  }
}
