/** A single ordered act/scene directory. Navigation never modifies screenplay text. */
import { useEffect, useRef } from 'react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { chineseNumber, unitLabel } from '../outline/outline-model';
import type { Outline } from '../outline/outline-model';
import type { SheetBlock } from './sheet-model';
import { sceneName } from './navigation-targets';

export interface ScriptNavProps {
  readonly work: WorkDto;
  readonly outline: Outline;
  readonly blocks: readonly SheetBlock[];
  readonly targets: ReadonlyMap<string, string>;
  readonly activeScene: string | null;
  readonly onPickScene: (sceneId: string) => void;
  readonly onPickBlock: (uid: string) => void;
  readonly canStartScene?: boolean;
  readonly onStartScene?: (sceneId: string, title: string) => void;
}

export function ScriptNav({
  work,
  outline,
  blocks,
  targets,
  activeScene,
  onPickScene,
  onPickBlock,
  canStartScene,
  onStartScene,
}: ScriptNavProps): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const known = new Set(outline.units.flatMap((unit) => unit.scenes.map((item) => item.scene.id)));
  const used = new Set(targets.values());
  const extras = blocks.filter(
    (block) =>
      block.kind === 'heading' &&
      block.text.trim() &&
      !used.has(block.uid) &&
      (!block.sceneId || !known.has(block.sceneId)),
  );
  useEffect(() => {
    const row = scrollRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    const container = scrollRef.current;
    if (!row || !container) return;
    const rowBox = row.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    if (rowBox.top < box.top + 8) container.scrollTop -= box.top + 8 - rowBox.top;
    else if (rowBox.bottom > box.bottom - 8) container.scrollTop += rowBox.bottom - box.bottom + 8;
  }, [activeScene]);
  let number = 0;
  return (
    <aside className="pnav script-scene-nav" id="pnav" data-od-id="page-nav" aria-label="场景导航">
      <div className="u2-head">
        <div className="u2-title">场景导航</div>
      </div>
      <div className="u2-scroll" ref={scrollRef}>
        {outline.units.map((unit, index) => (
          <div key={unit.act.id}>
            <div className="u2-label" data-act-of={unit.act.id} title={unit.act.title ?? undefined}>
              第{chineseNumber(index + 1)}
              {unitLabel(work.category)}
            </div>
            {unit.scenes.map((item) => {
              const sceneNumber = ++number;
              return (
                <button
                  type="button"
                  className="nav-row"
                  key={item.scene.id}
                  data-scene={item.scene.id}
                  data-target-uid={targets.get(item.scene.id)}
                  aria-selected={item.scene.id === activeScene}
                  title={
                    canStartScene && !targets.has(item.scene.id)
                      ? '点击开始写本场'
                      : (item.scene.title ?? undefined)
                  }
                  onClick={() => {
                    if (targets.has(item.scene.id) || !canStartScene || !onStartScene) {
                      onPickScene(item.scene.id);
                    } else {
                      onStartScene(item.scene.id, item.scene.title || `第${sceneNumber}场`);
                    }
                  }}
                >
                  <span className="script-scene-number">第{sceneNumber}场</span>
                  <span className="grow">{sceneName(item.scene.title ?? '')}</span>
                </button>
              );
            })}
          </div>
        ))}
        {extras.map((block) => {
          number++;
          return (
            <button
              type="button"
              className="nav-row"
              key={block.uid}
              data-orphan={block.uid}
              title={block.text}
              onClick={() => onPickBlock(block.uid)}
            >
              <span className="script-scene-number">第{number}场</span>
              <span className="grow">{sceneName(block.text)}</span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
