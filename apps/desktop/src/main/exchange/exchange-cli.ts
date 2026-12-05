import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { ProjectRegistryService, ProjectSessionService } from '@hairuibo/project-core';
import { applyReviewedExchange, loadExchangeBaseline, reviewExchangeReply } from './exchange-review';
import { readReplyArchive } from './reply-archive';
import { ReferenceLibraryHost } from '../reference-library/host';

async function importReply(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: 'string' },
      'user-data': { type: 'string' },
      'dry-run': { type: 'boolean' },
      approve: { type: 'string' },
      patches: { type: 'string' },
      overwrite: { type: 'boolean' },
      'apply-creative': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('exchange:import <reply.hbreply.zip 或 reply.hbreply.json> --user-data <工作站数据目录> [--project <id>] [--dry-run]');
    console.log('审阅后使用 --approve <approval> 导入，可用 --patches <补丁编号，以逗号分隔> 选择范围。');
    console.log('默认只导入无冲突项，明确覆盖已审阅冲突时同时传 --overwrite；写入创作协议回执传 --apply-creative。');
    return;
  }
  if (positionals.length !== 1) throw new Error('请指定一个 .hbreply.zip 或 .hbreply.json 回执文件。');
  const userData = values['user-data'] ?? process.env['HAIRUIBO_AGENT_USER_DATA'];
  if (!userData) throw new Error('请用 --user-data 指定导出请求时使用的工作站数据目录。');
  const reply = readReplyArchive(resolve(positionals[0]!));
  const projectId = values.project ?? reply.manifest.project.id;
  if (projectId === 'new_project') throw new Error('该回执是新立项，请先在工作站中创建作品。');
  if (projectId !== reply.manifest.project.id) throw new Error('回执与指定项目不一致。');
  const baseline = loadExchangeBaseline(resolve(userData), reply.manifest.inReplyTo);
  if (baseline.projectId !== projectId) throw new Error('回执与原导出项目不一致。');

  const registry = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: resolve(userData, 'registry'),
    readonly: true,
  });
  const dryRun = values['dry-run'] === true || values.approve === undefined;
  const session = new ProjectSessionService();
  const reference = new ReferenceLibraryHost({ userDataDirectory: resolve(userData), environment: process.env });
  try {
    registry.connect();
    const root = new ProjectRegistryService().resolveProjectRoot(projectId, registry.getDb());
    if (!root) throw new Error('该数据目录没有登记回执对应的项目。');
    await session.open({ projectId, projectRoot: root, readOnly: dryRun, autoMigrate: false });
    const db = session.getDb();
    const review = reviewExchangeReply(db, projectId, baseline.storyId, reply, baseline);
    const approval = createHash('sha256')
      .update(JSON.stringify([projectId, baseline.storyId, review.currentFingerprint, review.replyFingerprint]))
      .digest('hex');
    if (dryRun) {
      console.log(JSON.stringify({ ...review.preview, approval }, null, 2));
      return;
    }
    if (approval !== values.approve) throw new Error('回执或作品在预审后发生变化，请重新执行 --dry-run。');
    const selected = values.patches?.split(',').map((id) => id.trim()).filter(Boolean) ??
      review.preview.items.map((item) => item.id);
    const result = applyReviewedExchange(db, review, {
      previewId: review.preview.previewId,
      selectedPatchIds: selected,
      conflictStrategy: values.overwrite ? 'overwrite' : 'non-conflicting',
      ...(values['apply-creative'] ? { applyCreativeResult: true } : {}),
    }, reference.library());
    console.log(JSON.stringify(result, null, 2));
  } finally {
    reference.dispose();
    if (session.isOpen()) await session.close();
    registry.dispose();
  }
}

void importReply().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '无法导入 Gemini 创作回执。');
  process.exitCode = 1;
});
