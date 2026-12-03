import { createHash } from 'node:crypto';
import type { ThreeViewInput, ThreeViewResult } from '../../shared/agent';
import { AgentError, threeViewSchema } from './contracts';
import type { SheetPrepared } from './character-sheet';
export interface ThreeViewJob {
  fingerprint: string;
  result?: ThreeViewResult;
}
export interface ThreeViewPorts {
  context?(): { description?: string; referenceAssetId?: string };
  suppliedSheet?: boolean;
  check(): void;
  reference(id: string): Promise<Buffer>;
  readJob(id: string): ThreeViewJob | null;
  writeJob(id: string, job: ThreeViewJob): void;
  generate(description: string, references: Buffer[]): Promise<Buffer>;
  prepare(bytes: Buffer): Promise<SheetPrepared>;
  save(input: ThreeViewInput, prepared: SheetPrepared): Promise<ThreeViewResult>;
}
export class ThreeViewService {
  private busy = false;
  async generate(raw: ThreeViewInput, ports: ThreeViewPorts): Promise<ThreeViewResult> {
    const input = threeViewSchema.parse(raw);
    ports.check();
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const previous = ports.readJob(input.requestId);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new AgentError('REQUEST_ID_CONFLICT', '此请求编号已用于不同输入。');
      if (previous.result) return previous.result;
      throw new AgentError(
        'THREE_VIEW_INTERRUPTED',
        '该请求曾经开始但未完整结束。为避免重复扣费未重新调用；请检查资产后使用新的请求编号。',
      );
    }
    if (this.busy) throw new AgentError('THREE_VIEW_BUSY', '已有三视图任务正在生成，请稍后再试。');
    const context = ports.context?.();
    const description = [context?.description, input.description].filter(Boolean).join('\n');
    const referenceAssetId =
      input.referenceAssetId ??
      (input.useExistingReference === false ? undefined : context?.referenceAssetId);
    if (!description && !referenceAssetId)
      throw new AgentError('THREE_VIEW_INPUT_REQUIRED', '请提供参考图或人物描述。');
    this.busy = true;
    try {
      const references = referenceAssetId ? [await ports.reference(referenceAssetId)] : [];
      ports.check();
      if (!ports.suppliedSheet) ports.writeJob(input.requestId, { fingerprint });
      const sheet = await ports.generate(description, references);
      ports.check();
      const prepared = await ports.prepare(sheet);
      ports.check();
      if (ports.suppliedSheet) ports.writeJob(input.requestId, { fingerprint });
      const result = await ports.save(input, prepared);
      ports.writeJob(input.requestId, { fingerprint, result });
      return result;
    } finally {
      this.busy = false;
    }
  }
}
