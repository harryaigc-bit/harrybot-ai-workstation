/**
 * The 通用角色库 (general character library) — M14.
 *
 * A global store of the author's own character IPs, kept beside the Global database (not inside any 作品):
 * `<app data>/general-library/project.db`, the same schema the Character Engine and the Asset Engine use for a
 * 作品, so a general character has the same form (基础资料, 角色资产, 表情联动, 动作联动, 角色时间线).
 *
 * The Renderer addresses it with the reserved id below in the `projectId` field of the character and asset
 * channels it already uses; the main process answers those calls from the general store instead of the open
 * 作品 (see main/ipc/general-library.ts). It never appears in the project list and is never a 作品.
 */
export const GENERAL_LIBRARY_PROJECT_ID = 'general-character-library';

/** The one 合集 of the general library (a general character belongs to no 作品 and no platform). */
export const GENERAL_LIBRARY_COLLECTION_NAME = '通用角色';

/** Channels the general library answers (everything else about a 作品 stays refused for this id). */
export const GENERAL_LIBRARY_CHANNEL_PREFIXES: readonly string[] = [
  'hairuibo:character:',
  'hairuibo:asset:',
];

export function isGeneralLibraryChannel(channel: string): boolean {
  return GENERAL_LIBRARY_CHANNEL_PREFIXES.some((prefix) => channel.startsWith(prefix));
}
