import { existsSync } from 'node:fs';
import { join } from 'node:path';
export const APP_USER_MODEL_ID = 'com.hairuibo.workstation';
const ICON_DIR = join(__dirname, '..', '..', 'resources', 'icons');
const WINDOWS_ICON = 'Hairuibote_H_centered_icon.ico';
const WINDOW_PNG = 'hairuibo-window-256.png';
export function appIconPath(
  platform: typeof process.platform = process.platform,
): string | undefined {
  const file = join(ICON_DIR, platform === 'win32' ? WINDOWS_ICON : WINDOW_PNG);
  return existsSync(file) ? file : undefined;
}
