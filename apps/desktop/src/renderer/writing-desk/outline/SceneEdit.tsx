/**
 * The in-place editor of an opened scene card: 场景标题, 地点, 时间, 出场角色, 场景目的, 剧情概要 and the Beats.
 * Every field autosaves through the Story Engine; the scene title is never saved empty (an empty
 * title is restored, Escape restores the title the field was entered with).
 */
import { useEffect, useRef, useState } from 'react';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { AutosaveField } from '../AutosaveField';
import { useWritingDesk } from '../WritingDeskProvider';
import { SceneDpLockCard } from '../../shared/SceneDpLockCard';
import { useAutosaveText } from '../use-autosave-text';
import { BeatSection } from './BeatList';
import type { OutlineScene } from './outline-model';
import type { OutlineApi } from './use-outline';

const nullable = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export interface SceneEditProps {
  readonly item: OutlineScene;
  readonly outline: OutlineApi;
  readonly beatsOpen: boolean;
  readonly onToggleBeats: () => void;
  readonly onAddCast: () => void;
}

export function SceneEdit({
  item,
  outline,
  beatsOpen,
  onToggleBeats,
  onAddCast,
}: SceneEditProps): React.ReactElement {
  const { projectId, work, readOnly, trackSave } = useWritingDesk();
  const { toast } = useFeedback();
  const api = window.hairuiboAPI;
  const sceneId = item.scene.id;
  const orderedScenes = outline.outline.units.flatMap((unit) => unit.scenes);
  const currentSceneIndex = orderedScenes.findIndex((entry) => entry.scene.id === sceneId);
  const previousSceneId =
    currentSceneIndex > 0 ? (orderedScenes[currentSceneIndex - 1]?.scene.id ?? null) : null;

  const title = useAutosaveText(item.scene.title ?? '', (value) => {
    // An empty title is never written (the field restores on blur).
    if (value.trim() === '') return Promise.resolve();
    return outline.updateScene(sceneId, { title: value.trim() });
  });
  const entered = useRef(item.scene.title ?? '');
  const location = useAutosaveText(item.scene.location ?? '', (value) =>
    outline.updateScene(sceneId, { location: nullable(value) }),
  );
  const time = useAutosaveText(item.scene.timeOfDay ?? '', (value) =>
    outline.updateScene(sceneId, { timeOfDay: nullable(value) }),
  );
  const summary = useAutosaveText(item.scene.summary ?? '', (value) =>
    outline.updateScene(sceneId, { summary: nullable(value) }),
  );
  const purpose = useAutosaveText('', (value) =>
    trackSave(api.setScenePurpose({ projectId, sceneId, purpose: nullable(value) })),
  );
  const [purposeReady, setPurposeReady] = useState(false);

  // 场景目的 lives beside the scene (story profile service): read it when the card opens.
  useEffect(() => {
    let alive = true;
    api
      .getScenePurpose({ projectId, sceneId })
      .then((result) => {
        if (!alive) return;
        purpose.reset(result.purpose ?? '');
        setPurposeReady(true);
      })
      .catch((error: unknown) => {
        if (alive) toast(describeIpcError(error));
      });
    return () => {
      alive = false;
    };
    // `purpose.reset` is stable; the purpose is re-read only for another scene.
  }, [api, projectId, sceneId]);

  const restoreTitle = (): void => {
    if (title.value.trim() === '') {
      title.reset(item.scene.title ?? '');
      toast('名称不能为空，已恢复为原名称');
    } else {
      title.onBlur();
    }
  };

  return (
    <div className="ob-edit">
      <div className="grid2">
        <div className="field span2">
          <label htmlFor={`oc-title-${sceneId}`}>场景标题</label>
          <input
            className="input"
            id={`oc-title-${sceneId}`}
            data-bind={`node|${sceneId}|t`}
            value={title.value}
            readOnly={readOnly}
            aria-invalid={title.value.trim() === '' ? true : undefined}
            onFocus={() => {
              entered.current = title.value;
            }}
            onChange={(event) => title.onChange(event.target.value)}
            onBlur={restoreTitle}
            onCompositionStart={title.onCompositionStart}
            onCompositionEnd={title.onCompositionEnd}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                title.reset(entered.current);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <AutosaveField name={`${sceneId}-loc`} label="地点" text={location} readOnly={readOnly} />
        <AutosaveField name={`${sceneId}-time`} label="时间" text={time} readOnly={readOnly} />
        <div className="field span2">
          <label>出场角色</label>
          <div className="chips">
            {item.cast.map((entry) => (
              <span className="chip" key={entry.refId}>
                {entry.name}
                <button
                  type="button"
                  className="chip-x"
                  aria-label={`移除 ${entry.name}`}
                  disabled={readOnly}
                  onClick={() => {
                    outline
                      .removeCast(entry.refId)
                      .catch((error: unknown) =>
                        toast(error instanceof Error ? error.message : describeIpcError(error)),
                      );
                  }}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              className="chip"
              style={{ color: 'var(--muted)' }}
              data-act="addcast"
              disabled={readOnly}
              onClick={onAddCast}
            >
              <Icon name="plus" size={14} />
              添加
            </button>
          </div>
        </div>
        <AutosaveField
          name={`${sceneId}-goal`}
          label="场景目的"
          text={purpose}
          kind="textarea"
          rows={2}
          span2
          readOnly={readOnly || !purposeReady}
        />
        <AutosaveField
          name={`${sceneId}-summary`}
          label="剧情概要"
          text={summary}
          kind="textarea"
          rows={4}
          span2
          readOnly={readOnly}
        />
      </div>
      <BeatSection sceneId={sceneId} open={beatsOpen} onToggle={onToggleBeats} />
      {work?.category === 'MOVIE' && (
        <SceneDpLockCard
          projectId={projectId}
          sceneId={sceneId}
          workCategory={work.category}
          readOnly={readOnly}
          previousSceneId={previousSceneId}
          compact
        />
      )}
    </div>
  );
}
