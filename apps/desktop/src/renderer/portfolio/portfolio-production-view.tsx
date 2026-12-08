import { selectedUnitDetached, type PortfolioViewProps } from './portfolio-view-props';
import { CleanSceneStudio, type CleanSceneHeaderProps } from './CleanSceneStudio';
export function PortfolioProductionView({
  state,
  store,
  onOpenPrompt,
  sceneMode = false,
  initialShotId = null,
  workKind,
  sceneHeader,
}: PortfolioViewProps & {
  onOpenPrompt: () => void;
  sceneMode?: boolean;
  initialViewMode?: 'WORKBENCH' | 'DAILIES';
  initialShotId?: string | null;
  workKind?: 'MOVIE' | 'SHORT_DRAMA';
  sceneHeader?: CleanSceneHeaderProps;
}): React.ReactElement {
  return (
    <div
      className={
        sceneMode
          ? 'pf-production pf-scene-production pf-clean-movie-wrap'
          : 'pf-production pf-clean-movie-wrap'
      }
    >
      {selectedUnitDetached(state) && (
        <div className="pstate" role="status" data-od-id="archived-unit-notice">
          <b>这是已归档的制作历史</b>
          这个制作单元已从写作台移除，它的制作内容原样保留，仅供查看，不能再修改。
        </div>
      )}
      <CleanSceneStudio
        state={state}
        store={store}
        sceneMode={sceneMode}
        initialShotId={initialShotId}
        onOpenPrompt={onOpenPrompt}
        {...(workKind ? { workKind } : {})}
        {...(sceneHeader ? { sceneHeader } : {})}
      />
    </div>
  );
}
