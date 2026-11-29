/**
 * Tool panels. Opening a panel checks that its layer is editable, drops any unfinished draft and chooses
 * the panel's default pointer tool. A panel with an unapplied draft cannot be closed silently.
 */
import type { WorldEditor } from './WorldEditor';
import type { LayerKey, PanelId } from './types';

export const PANEL_LAYER: Readonly<Record<PanelId, LayerKey>> = {
  terrain: 'terrain',
  prec: 'terrain',
  water: 'water',
  road: 'road',
  build: 'building',
  object: 'veg',
  expand: 'terrain',
};

export const PANEL_TITLE: Readonly<Record<PanelId, string>> = {
  terrain: '地形笔刷',
  prec: '数值高程与坡度',
  water: '水系',
  road: '道路',
  build: '建筑',
  object: '场景对象',
  expand: '扩展世界',
};

export function panelBlock(ed: WorldEditor, panel: PanelId): { ok: boolean; reason: string } {
  return ed.layerEditable(PANEL_LAYER[panel]);
}

export function openPanel(ed: WorldEditor, panel: PanelId): void {
  if (ed.ui.panel === panel) {
    closePanel(ed, false);
    return;
  }
  const block = panelBlock(ed, panel);
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return;
  }
  ed.cancelDrafts();
  ed.ui.draftDone = false;
  ed.ui.edgePrompt = false;
  ed.ui.panel = panel;
  ed.setTool(
    panel === 'terrain'
      ? 'brush'
      : panel === 'prec'
        ? 'prec-pick'
        : panel === 'build'
          ? 'place-building'
          : panel === 'object' && ed.ui.object.mode === 'place'
            ? 'place'
            : 'select',
  );
  ed.scheduleOverlay();
  ed.notify();
}

export function closePanel(ed: WorldEditor, force: boolean): boolean {
  const prec = ed.ui.precision;
  const open =
    ed.hasOpenDraft() && (ed.ui.panel !== 'prec' || prec.points.length > 0 || prec.slope !== null);
  if (!force && open) {
    ed.setStatus('invalid', '有未应用的草稿：请先应用或取消');
    return false;
  }
  if (force) ed.cancelDrafts();
  ed.ui.panel = null;
  ed.ui.draftDone = false;
  ed.setTool('select');
  ed.scheduleOverlay();
  ed.notify();
  return true;
}
