/**
 * Remembers how far each tab of a Work is scrolled, per device (workspace state), and scrolls back
 * when the tab is opened again. The scroll container of a tab is the screenplay's page (`#doc`) or the
 * tab body (`#body`); the position is restored once the content is tall enough to reach it.
 */
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useWritingDesk } from './WritingDeskProvider';
import type { WritingTabId } from './writing-tabs';

const SAVE_DELAY_MILLISECONDS = 500;
const RESTORE_ATTEMPTS = 20;
const RESTORE_INTERVAL_MILLISECONDS = 50;

function scrollerOf(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('#doc') ?? root.querySelector<HTMLElement>('#body');
}

export function useScrollMemory(
  rootRef: RefObject<HTMLElement>,
  tab: WritingTabId,
  workKey: string | null,
): void {
  const { workspace, patchWorkspace } = useWritingDesk();
  const saved = useRef(workspace.scroll?.[tab]);
  saved.current = workspace.scroll?.[tab];
  const patch = useRef(patchWorkspace);
  patch.current = patchWorkspace;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !workKey) return undefined;
    let timer: number | null = null;
    let last = saved.current ?? 0;
    let attempts = 0;
    let restore: number | null = null;
    // The saved position may arrive after the tab opened, and the content after that: keep trying
    // for a moment, always with the latest saved value.
    const tryRestore = (): void => {
      const target = saved.current ?? 0;
      const scroller = scrollerOf(root);
      if (scroller && target > 0) {
        scroller.scrollTop = target;
        if (Math.abs(scroller.scrollTop - target) <= 1) {
          last = target;
          return;
        }
      }
      attempts += 1;
      if (attempts < RESTORE_ATTEMPTS) {
        restore = window.setTimeout(tryRestore, RESTORE_INTERVAL_MILLISECONDS);
      }
    };
    tryRestore();

    const onScroll = (event: Event): void => {
      const scroller = scrollerOf(root);
      if (!scroller || event.target !== scroller) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const top = Math.round(scroller.scrollTop);
        if (Math.abs(top - last) < 8) return;
        last = top;
        patch.current({ scroll: { [tab]: top } });
      }, SAVE_DELAY_MILLISECONDS);
    };
    root.addEventListener('scroll', onScroll, true);
    return () => {
      root.removeEventListener('scroll', onScroll, true);
      if (timer !== null) window.clearTimeout(timer);
      if (restore !== null) window.clearTimeout(restore);
    };
  }, [rootRef, tab, workKey]);
}
