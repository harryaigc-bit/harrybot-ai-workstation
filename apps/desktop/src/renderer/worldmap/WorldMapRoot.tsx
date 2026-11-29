/** The content of the one embedded editor: the open map, or the work's map library, plus the dialogs. */
import { Dialogs } from './dialogs/Dialogs';
import { EditorView } from './EditorView';
import { EntryPage } from './Entry';
import { useWorldMap } from './WorldMapProvider';
import { useState } from 'react';
import { ConfirmDialog } from '../shell/DialogKit';
import { getWorldMapV2Api } from './editor/host';
import { useFeedback } from '../shell/FeedbackProvider';

export function WorldMapRoot(): React.ReactElement {
  const w = useWorldMap();
  const [archive, setArchive] = useState(false);
  const { toast } = useFeedback();
  const showList = w.view === 'list' || (w.status !== null && !w.status.available);
  return (
    <div className="wm-u3" data-od-id="worldmap-surface">
      {w.editor ? (
        <EditorView key={w.editor.info.worldMapId} ed={w.editor} />
      ) : showList ? (
        <EntryPage />
      ) : w.openError ? (
        <div className="wm-empty">
          <b role="alert">{w.openError.text}</b>
          <div className="row-flex">
            <button type="button" className="btn btn-secondary" onClick={() => w.setView('list')}>
              返回地图列表
            </button>
            <button type="button" className="btn btn-secondary" onClick={w.retryOpening}>
              重试
            </button>
            {w.openError.canArchive && (
              <button type="button" className="btn btn-primary" onClick={() => setArchive(true)}>
                归档旧临时草稿
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="wm-empty" role="status">
          <b>{w.mapsError ?? '正在打开地图…'}</b>
        </div>
      )}
      <Dialogs />
      {archive && w.projectId && w.openError?.canArchive && (
        <ConfirmDialog
          title="归档旧临时地图草稿"
          body="将本机各作品的旧临时地图草稿移到独立归档，释放编辑名额。归档后这些草稿不再参与当前编辑，已保存的地图仍可在作品中打开。"
          okLabel="归档并重试"
          onClose={() => setArchive(false)}
          onConfirm={async () => {
            if (!w.projectId) return;
            const { archiveName } = await getWorldMapV2Api().archiveDrafts({
              projectId: w.projectId,
            });
            toast(`草稿已归档至 world-map-v2/${archiveName}`);
            w.retryOpening();
          }}
        />
      )}
    </div>
  );
}
