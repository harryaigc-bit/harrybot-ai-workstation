/**
 * Browser file helpers (M08-B16). The Renderer exchanges JSON TEXT with files through
 * the browser: a download of the exported text (reading a picked file is done by the store,
 * which checks its size first).
 * No file PATH ever reaches the main process or the preload API.
 */

/**
 * Offer `text` as a download named by `fileNameHint` (a hint, not a path).
 *
 * The object URL is ALWAYS released — after the browser has started the download, or right
 * away if starting it failed — so repeated exports never accumulate blobs in memory.
 */
export function downloadTextFile(fileNameHint: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = fileNameHint;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
