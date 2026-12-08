export interface CharacterLookScene {
  scriptId: string;
  headingBlockId: string;
}
export function characterLookNotes(metadata: string | null): string | null {
  if (!metadata) return null;
  let value: unknown;
  try {
    value = JSON.parse(metadata);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const note = (value as Record<string, unknown>)['appearanceNotes'];
  if (note === undefined || note === null) return null;
  if (typeof note !== 'string' || Array.from(note).length > 4000)
    throw new Error('妆容 / 身体状态须为 4000 字以内的文字。');
  return note.trim() || null;
}
export function withCharacterLookNotes(metadata: string | null, note: string): string {
  let value: unknown = {};
  if (metadata) {
    try {
      value = JSON.parse(metadata);
    } catch {
      throw new Error('角色状态元数据 JSON 无效。');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('角色状态元数据必须是对象。');
  const result = JSON.stringify({ ...value, appearanceNotes: note.trim() || null });
  characterLookNotes(result);
  return result;
}
export function characterLookScenes(metadata: string | null): CharacterLookScene[] {
  if (!metadata) return [];
  let value: unknown;
  try {
    value = JSON.parse(metadata);
  } catch {
    return [];
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const scenes = (value as Record<string, unknown>)['sceneLooks'];
  if (scenes === undefined || scenes === null) return [];
  if (!Array.isArray(scenes) || scenes.length > 2000) throw new Error('适用场次格式无效。');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return scenes.map((scene: unknown) => {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene))
      throw new Error('适用场次格式无效。');
    const row = scene as Record<string, unknown>;
    if (
      typeof row['scriptId'] !== 'string' ||
      !uuid.test(row['scriptId']) ||
      typeof row['headingBlockId'] !== 'string' ||
      !uuid.test(row['headingBlockId'])
    )
      throw new Error('适用场次标识无效。');
    return { scriptId: row['scriptId'], headingBlockId: row['headingBlockId'] };
  });
}
export function withCharacterLookScenes(
  metadata: string | null,
  scenes: CharacterLookScene[],
): string {
  let value: unknown = {};
  if (metadata) {
    try {
      value = JSON.parse(metadata);
    } catch {
      throw new Error('角色状态元数据 JSON 无效。');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('角色状态元数据必须是对象。');
  const result = JSON.stringify({ ...value, sceneLooks: scenes });
  characterLookScenes(result);
  return result;
}
