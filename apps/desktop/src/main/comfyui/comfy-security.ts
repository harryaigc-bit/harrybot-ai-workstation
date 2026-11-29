/**
 * Security policy for the untrusted ComfyUI mirror (M12).
 *
 * The mirror has no preload, no Node and no IPC. It may only navigate within the configured
 * endpoint origin; new windows, downloads and permission requests are refused. The overlay is a
 * workstation-owned local page and may not navigate at all.
 */
import { isComfyOriginUrl } from '@hairuibo/workflow-domain';
import type { ComfyEndpoint } from '@hairuibo/workflow-domain';
import type { Session, WebContents } from 'electron';

/** In-memory partition: the workstation writes nothing to disk for the mirror (no `persist:`). */
export const COMFY_MIRROR_PARTITION = 'hairuibo-comfyui-mirror';
export const COMFY_OVERLAY_PARTITION = 'hairuibo-comfyui-overlay';

export const MIRROR_WEB_PREFERENCES = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  partition: COMFY_MIRROR_PARTITION,
} as const;

/** Allowed only for subframes: blank documents ComfyUI may create itself. */
function isInertSubframeUrl(url: string): boolean {
  return url === 'about:blank' || url === 'about:srcdoc';
}

export function isMirrorNavigationAllowed(
  endpoint: ComfyEndpoint | null,
  url: string,
  isMainFrame: boolean,
): boolean {
  if (!endpoint) return false;
  if (!isMainFrame && isInertSubframeUrl(url)) return true;
  return isComfyOriginUrl(endpoint, url);
}

/** Same-origin clipboard write is the only permission the mirror may use (node copy/paste). */
export function isMirrorPermissionAllowed(
  endpoint: ComfyEndpoint | null,
  permission: string,
  requestingUrl: string,
): boolean {
  return (
    permission === 'clipboard-sanitized-write' &&
    !!endpoint &&
    isComfyOriginUrl(endpoint, requestingUrl)
  );
}

export function applyMirrorSessionPolicy(
  session: Session,
  endpoint: () => ComfyEndpoint | null,
): void {
  session.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(isMirrorPermissionAllowed(endpoint(), permission, webContents.getURL()));
  });
  session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    isMirrorPermissionAllowed(endpoint(), permission, requestingOrigin),
  );
  session.on('will-download', (event) => {
    event.preventDefault();
  });
}

export function applyMirrorContentsPolicy(
  contents: WebContents,
  endpoint: () => ComfyEndpoint | null,
): void {
  contents.on('will-frame-navigate', (event) => {
    if (!isMirrorNavigationAllowed(endpoint(), event.url, event.isMainFrame))
      event.preventDefault();
  });
  contents.on('will-redirect', (event) => {
    if (!isMirrorNavigationAllowed(endpoint(), event.url, event.isMainFrame))
      event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

export function applyOverlayContentsPolicy(contents: WebContents): void {
  contents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  contents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
}
