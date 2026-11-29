/**
 * The application's own icon — the approved H emblem, never the Electron default. The window and the taskbar
 * use it; the packaged executable and its shortcut carry the same icon embedded by the packaging script.
 * Resolved relative to the bundled main script, so it is the same in development (apps/desktop) and packaged
 * (resources/app) runs.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Windows application user model id: groups the taskbar button under this app (with its own icon). */
export const APP_USER_MODEL_ID = 'com.hairuibo.workstation';

const ICON_DIR = join(__dirname, '..', '..', 'resources', 'icons');
const WINDOWS_ICON = 'Hairuibote_H_centered_icon.ico';
const WINDOW_PNG = 'hairuibo-window-256.png';

/** Absolute path of the icon file for this platform, or undefined when it is not on disk. */
export function appIconPath(
  platform: typeof process.platform = process.platform,
): string | undefined {
  const file = join(ICON_DIR, platform === 'win32' ? WINDOWS_ICON : WINDOW_PNG);
  return existsSync(file) ? file : undefined;
}
