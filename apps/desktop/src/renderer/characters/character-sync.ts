/**
 * 一键同步 of a character: every expression it references is checked against the 数据库 表情库 and the
 * ones with a newer source are refreshed (the character keeps a frozen snapshot until the author asks
 * for this). Actions are intentionally not refreshed: a used action stays an independent copy.
 */
import { bindingsFrom } from './character-shapes';

export interface SyncSummary {
  readonly total: number;
  readonly refreshed: number;
  readonly sourceMissing: number;
}

export async function syncCharacterExpressions(characterId: string): Promise<SyncSummary> {
  const api = window.hairuiboAPI;
  const bindings = bindingsFrom(await api.listCharacterExpressions({ characterId }));
  let refreshed = 0;
  let sourceMissing = 0;
  for (const binding of bindings) {
    if (binding.syncState === 'UPDATE_AVAILABLE') {
      await api.refreshCharacterExpressionSync({ referenceId: binding.id });
      refreshed += 1;
    } else if (binding.syncState === 'SOURCE_MISSING') {
      sourceMissing += 1;
    }
  }
  return { total: bindings.length, refreshed, sourceMissing };
}

export function describeSync(summary: SyncSummary): string {
  if (summary.total === 0) return '这个角色还没有引用表情，没有需要同步的内容';
  const parts: string[] = [];
  parts.push(summary.refreshed > 0 ? `已同步 ${summary.refreshed} 个表情` : '表情已是最新');
  if (summary.sourceMissing > 0) {
    parts.push(`${summary.sourceMissing} 个表情的来源已不存在，保留原有快照`);
  }
  return parts.join('；');
}
