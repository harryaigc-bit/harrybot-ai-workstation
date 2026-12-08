export const GENERAL_LIBRARY_PROJECT_ID = 'general-character-library';
export const GENERAL_LIBRARY_COLLECTION_NAME = '通用角色';
export const GENERAL_LIBRARY_CHANNEL_PREFIXES: readonly string[] = [
  'hairuibo:character:',
  'hairuibo:asset:',
];
export function isGeneralLibraryChannel(channel: string): boolean {
  return GENERAL_LIBRARY_CHANNEL_PREFIXES.some((prefix) => channel.startsWith(prefix));
}
