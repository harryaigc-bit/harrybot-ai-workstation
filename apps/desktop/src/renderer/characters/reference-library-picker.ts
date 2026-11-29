/**
 * Reads built-in expressions and actions from the delivered Reference Library package so
 * 角色库 → 表情联动 / 动作联动 can pick from the full catalog even before user entries exist.
 */
import type {
  ReferenceEntryDetail,
  ReferenceEntrySummary,
  ReferenceLibraryId,
  ReferenceTable,
} from '@hairuibo/ipc-contracts';

const PAGE_SIZE = 100;
const ACTION_PROMPT_MAX = 1000;
const ACTION_META_MAX = 100;

export interface BuiltinReferenceAction {
  readonly id: string;
  readonly refTable: ReferenceTable;
  readonly refId: number;
  readonly name: string;
  readonly category: string | null;
  readonly bodyRegion: string | null;
  readonly promptDescription: string | null;
}

export interface BuiltinReferenceExpression {
  readonly id: string;
  readonly refTable: ReferenceTable;
  readonly refId: number;
  readonly name: string;
  readonly category: string;
  readonly description: string | null;
  readonly imageUrl: string | null;
}

function clip(value: string | null | undefined, max: number): string | null {
  const clean = value?.trim() ?? '';
  if (!clean) return null;
  return Array.from(clean).slice(0, max).join('');
}

async function fetchAllBuiltinEntries(
  library: ReferenceLibraryId,
): Promise<readonly ReferenceEntrySummary[]> {
  const api = window.hairuiboAPI?.referenceLibrary;
  if (!api?.ENTRIES) return [];
  try {
    const first = await api.ENTRIES({ library, source: 'builtin', page: 0, pageSize: PAGE_SIZE });
    const size = Math.max(first.pageSize || PAGE_SIZE, 1);
    const totalPages = Math.ceil(first.total / size);
    if (totalPages <= 1) return first.entries;
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        api.ENTRIES({ library, source: 'builtin', page: i + 1, pageSize: size }),
      ),
    );
    return [...first.entries, ...rest.flatMap((page) => page.entries)];
  } catch {
    return [];
  }
}

async function fetchDetail(
  table: ReferenceTable,
  id: number,
): Promise<ReferenceEntryDetail | null> {
  const api = window.hairuiboAPI?.referenceLibrary;
  if (!api?.GET) return null;
  try {
    return await api.GET({ table, id });
  } catch {
    return null;
  }
}

function fieldValue(detail: ReferenceEntryDetail | null, labels: readonly string[]): string | null {
  if (!detail) return null;
  for (const label of labels) {
    for (const block of detail.blocks) {
      if (block.kind !== 'fields') continue;
      const found = block.fields.find((field) => field.label === label && field.value.trim());
      if (found) return found.value.trim();
    }
  }
  return null;
}

export function refSourceOf(metadata: string | null | undefined): string | null {
  if (!metadata) return null;
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (typeof parsed === 'object' && parsed !== null && 'refSource' in parsed) {
      const value = (parsed as Record<string, unknown>)['refSource'];
      return typeof value === 'string' && value ? value : null;
    }
  } catch {
    // Ignore non-JSON metadata.
  }
  return null;
}

export async function loadBuiltinReferenceActions(): Promise<readonly BuiltinReferenceAction[]> {
  const entries = await fetchAllBuiltinEntries('ACTION');
  return entries.map((entry) => {
    const fallbackCategory = entry.table === 'action_sequences' ? '打戏序列' : null;
    return {
      id: `reflib:${entry.table}:${entry.id}`,
      refTable: entry.table,
      refId: entry.id,
      name: entry.title,
      category: clip(entry.tags[0] ?? fallbackCategory, ACTION_META_MAX),
      bodyRegion: clip(entry.tags[2] ?? entry.tags[1] ?? null, ACTION_META_MAX),
      promptDescription: clip(entry.snippet, ACTION_PROMPT_MAX),
    };
  });
}

export async function resolveBuiltinActionSnapshot(item: BuiltinReferenceAction): Promise<{
  readonly name: string;
  readonly category: string | null;
  readonly bodyRegion: string | null;
  readonly promptDescription: string | null;
}> {
  const detail = await fetchDetail(item.refTable, item.refId);
  const category = clip(fieldValue(detail, ['大类']) ?? item.category, ACTION_META_MAX);
  const bodyRegion = clip(fieldValue(detail, ['身体部位']) ?? item.bodyRegion, ACTION_META_MAX);
  const promptDescription = clip(
    fieldValue(detail, ['提示词', '动作说明']) ?? item.promptDescription,
    ACTION_PROMPT_MAX,
  );
  return {
    name: clip(detail?.title ?? item.name, 200) ?? item.name,
    category,
    bodyRegion,
    promptDescription,
  };
}

export async function loadBuiltinReferenceExpressions(): Promise<
  readonly BuiltinReferenceExpression[]
> {
  const entries = await fetchAllBuiltinEntries('EXPRESSION');
  return entries.map((entry) => ({
    id: `reflib:${entry.table}:${entry.id}`,
    refTable: entry.table,
    refId: entry.id,
    name: entry.title,
    category: entry.table === 'expression_dynamics' ? '动态表情' : '静态表情',
    description: entry.snippet?.trim() || null,
    imageUrl: entry.image?.kind === 'local' ? entry.image.url : null,
  }));
}

export async function extractBuiltinExpressionPayload(
  item: BuiltinReferenceExpression,
): Promise<{
  readonly name: string;
  readonly category: string;
  readonly description?: string;
  readonly facsCompositionJson?: string;
  readonly metadata: string;
}> {
  const detail = await fetchDetail(item.refTable, item.refId);
  const codes = new Set<string>();
  if (detail) {
    for (const block of detail.blocks) {
      if (block.kind === 'recipe') {
        for (const step of block.recipe) {
          const code = step.au.replace(/^au\s*/iu, '').trim();
          if (code) codes.add(code);
        }
      } else if (block.kind === 'frames') {
        for (const frame of block.frames) {
          for (const step of frame.recipe) {
            const code = step.au.replace(/^au\s*/iu, '').trim();
            if (code) codes.add(code);
          }
        }
      }
    }
  }
  const description =
    fieldValue(detail, ['外观与面部状态', '动态结构说明', '影视使用场景']) ?? item.description;
  const facsCompositionJson =
    codes.size > 0
      ? JSON.stringify([...codes].map((auNumber) => ({ auNumber })))
      : undefined;

  return {
    name: detail?.title?.trim() || item.name,
    category: item.category,
    ...(description ? { description } : {}),
    ...(facsCompositionJson ? { facsCompositionJson } : {}),
    metadata: JSON.stringify({ refSource: item.id }),
  };
}
