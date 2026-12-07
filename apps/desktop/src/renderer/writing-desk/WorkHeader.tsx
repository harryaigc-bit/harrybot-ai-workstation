/**
 * 作品 header: name, the bindings it creates, and the 作品类别 (未选择 / 电影 / 短剧). The first
 * choice of 电影 or 短剧 is final: it creates and binds the same-named 角色库合集 and 作品集作品
 * (`setWorkCategory`), and the three names then stay in sync.
 */
import { useEffect, useRef, useState } from 'react';
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { useWritingDesk } from './WritingDeskProvider';
import { WorkCover } from '../work-intro/WorkCover';
import { CATEGORY_LABELS } from './writing-tabs';
import { ExchangeDialog } from './creative-pack/ExchangeDialog';

export function WorkHeader({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, lockCategory, selectWork, reload } = useWritingDesk();
  const { toast } = useFeedback();
  const [choosing, setChoosing] = useState<WorkCategoryDto | null>(null);
  const [packMenuOpen, setPackMenuOpen] = useState(false);
  const [pack, setPack] = useState<{
    mode: 'export' | 'import';
    storyId: string;
    path?: string;
    dropId?: number;
  } | null>(null);
  const packBusy = useRef(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const exchange = window.hairuiboExchange;
  const openPack = (mode: 'export' | 'import'): void => {
    setPackMenuOpen(false);
    setPack({ mode, storyId: work.storyId });
  };
  const locked = work.locked;

  useEffect(() => {
    setPackMenuOpen(false);
  }, [work.storyId]);

  useEffect(() => {
    if (!packMenuOpen) return undefined;
    const onPointerDown = (event: MouseEvent): void => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setPackMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPackMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [packMenuOpen]);

  useEffect(() => {
    if (!exchange) return;
    const visible = (): boolean => header.current !== null && !header.current.closest('[hidden]');
    const dragOver = (event: DragEvent): void => {
      if (!visible() || packBusy.current || event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
    };
    const drop = (event: DragEvent): void => {
      if (!visible() || packBusy.current || event.defaultPrevented) return;
      const reply = Array.from(event.dataTransfer?.files ?? []).find((file) => /\.hbreply\.(?:zip|json)$/iu.test(file.name));
      if (!reply) return;
      event.preventDefault();
      const path = exchange.pathForFile(reply);
      if (!path) {
        toast('无法读取拖入的回执文件，请从「创作包」菜单选择「导入回执」。');
        return;
      }
      setPackMenuOpen(false);
      setPack((current) => ({
        mode: 'import',
        storyId: work.storyId,
        path,
        dropId: (current?.dropId ?? 0) + 1,
      }));
    };
    window.addEventListener('dragover', dragOver);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', dragOver);
      window.removeEventListener('drop', drop);
    };
  }, [exchange, work.storyId, toast]);

  const options: readonly { readonly id: WorkCategoryDto | null; readonly label: string }[] = [
    { id: null, label: '未选择' },
    { id: 'MOVIE', label: '电影' },
    { id: 'SHORT_DRAMA', label: '短剧' },
  ];

  return (
    <div className="whead" data-od-id="work-header" ref={header}>
      <WorkCover projectId={projectId} storyId={work.storyId} title={work.title} large />
      <div className="grow">
        <h1>{work.title}</h1>
      </div>
      {exchange && (
        <div className="work-exchange-actions" ref={menuWrapRef}>
          <div className="work-pack-menu-wrap">
            <button
              type="button"
              className="btn btn-ghost sm"
              aria-haspopup="menu"
              aria-expanded={packMenuOpen}
              onClick={() => setPackMenuOpen((open) => !open)}
            >
              创作包 ▾
            </button>
            {packMenuOpen && (
              <div className="work-pack-popover" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="work-pack-menu-item"
                  data-od-id="exchange-export"
                  disabled={!work.category}
                  onClick={() => openPack('export')}
                >
                  <b>导出断点续写包</b>
                  <small>导出当前作品信息，提交给 Gemini 续写</small>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="work-pack-menu-item"
                  data-od-id="exchange-import"
                  onClick={() => openPack('import')}
                >
                  <b>导入回执</b>
                  <small>导入 Gemini 续写完成的回执，预览差异后写入</small>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="catbox" data-od-id="work-category">
        <span className="lbl">作品类别</span>
        <div className={`seg${locked ? ' locked' : ''}`} role="group" aria-label="作品类别">
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              data-cat={option.id ?? 'none'}
              aria-pressed={work.category === option.id}
              disabled={locked || readOnly || option.id === null}
              onClick={() => option.id && setChoosing(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {locked ? (
          <span className="tag">
            <Icon name="lock" size={12} />
            已锁定
          </span>
        ) : (
          <span className="muted" style={{ fontSize: 12 }}>
            首次选择后锁定
          </span>
        )}
      </div>
      {choosing && (
        <ConfirmDialog
          title={`将《${work.title}》设为「${CATEGORY_LABELS[choosing]}」？`}
          body={
            <>
              类别属于作品自身，<b>首次确认后将锁定，不能再修改</b>。
            </>
          }
          okLabel="确认并锁定"
          onConfirm={async () => {
            await lockCategory(work.storyId, choosing);
            toast(`已锁定为「${CATEGORY_LABELS[choosing]}」`);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
      {pack?.storyId === work.storyId && (
        <ExchangeDialog
          key={work.storyId + ':' + pack.mode + ':' + (pack.dropId ?? 0)}
          projectId={projectId}
          work={work}
          mode={pack.mode}
          droppedPath={pack.path}
          readOnly={readOnly}
          onBusyChange={(nextBusy) => { packBusy.current = nextBusy; }}
          onClose={() => setPack(null)}
          onSaved={(message, result) => {
            setPack(null);
            toast(message);
            if (result.storyId && result.storyId !== work.storyId) {
              void reload().then(() => selectWork(result.storyId!)).catch(() => selectWork(result.storyId!));
            }
          }}
        />
      )}
    </div>
  );
}
