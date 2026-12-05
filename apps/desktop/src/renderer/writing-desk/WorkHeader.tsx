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
import { flushAssistantWriting } from '../codex/page-context';
import { useWritingDesk } from './WritingDeskProvider';
import { WorkCover } from '../work-intro/WorkCover';
import { CATEGORY_LABELS } from './writing-tabs';
import { CreativePackDialog } from './creative-pack/CreativePackDialog';
import { ExchangeDialog } from './creative-pack/ExchangeDialog';
import { CreativeFlowDialog } from './creative-pack/CreativeFlowDialog';

export function WorkHeader({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, lockCategory, selectWork, reload } = useWritingDesk();
  const { toast } = useFeedback();
  const [choosing, setChoosing] = useState<WorkCategoryDto | null>(null);
  const [flowOpen, setFlowOpen] = useState(false);
  const [packMenuOpen, setPackMenuOpen] = useState(false);
  const [pack, setPack] = useState<{
    mode: 'export' | 'import';
    storyId: string;
    path?: string;
    dropId?: number;
    legacy?: boolean;
  } | null>(null);
  const packBusy = useRef(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const exchange = window.hairuiboExchange;
  const openPack = (mode: 'export' | 'import', legacy = false): void => {
    setPackMenuOpen(false);
    setPack({ mode, storyId: work.storyId, legacy });
  };
  const locked = work.locked;

  useEffect(() => {
    setFlowOpen(false);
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
        toast('无法读取拖入的回执文件，请点击「导入 Gemini 回执」手动选择。');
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
        <div className="binds">
          {locked ? (
            <>
              <span className="tag">角色库合集 · {work.title}</span>
              <span className="tag">作品集 · {work.title}</span>
              <span>三者名称保持同步</span>
            </>
          ) : (
            <span>选择类别后，将自动创建并绑定同名的角色库合集与作品集作品</span>
          )}
        </div>
      </div>
      {exchange ? (
        <div className="work-exchange-actions" ref={menuWrapRef}>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="exchange-export"
            onClick={() => openPack('export')}
            disabled={!work.category}
            title={work.category ? '打包作品上下文导出给 Gemini' : '请先在右侧选择作品类别'}
          >
            导出创作包
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="exchange-import"
            onClick={() => openPack('import')}
          >
            导入回执
          </button>
          <div className="work-pack-menu-wrap">
            <button
              type="button"
              className="btn btn-ghost sm"
              aria-haspopup="menu"
              aria-expanded={packMenuOpen}
              aria-label="更多创作包选项"
              onClick={() => setPackMenuOpen((open) => !open)}
            >
              更多 ▾
            </button>
            {packMenuOpen && (
              <div className="work-pack-popover" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="work-pack-menu-item"
                  onClick={() => openPack('export', true)}
                >
                  <b>纯文本创作包（网页版 Gemini）</b>
                  <small>剪贴板 / Markdown 轻量导入导出</small>
                </button>
                {typeof exchange.flowStatus === 'function' && (
                  <button
                    type="button"
                    role="menuitem"
                    className="work-pack-menu-item"
                    disabled={!work.category}
                    onClick={() => {
                      setPackMenuOpen(false);
                      setFlowOpen(true);
                    }}
                  >
                    <b>创作流程空跑检测</b>
                    <small>校验 C01–C18 阶段依赖与知识挂载</small>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary sm" data-od-id="work-creative-pack"
          onClick={() => openPack('export', true)}>
          网页 AI 创作包
        </button>
      )}
      {flowOpen && exchange && (
        <CreativeFlowDialog key={work.storyId} api={exchange} storyId={work.storyId} onClose={() => setFlowOpen(false)} />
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
              类别属于作品自身，<b>首次确认后将锁定，不能再修改</b>
              。确认后会自动创建并绑定同名的角色库合集和作品集作品，三者名称保持同步。
            </>
          }
          okLabel="确认并锁定"
          onConfirm={async () => {
            await lockCategory(work.storyId, choosing);
            toast(`已锁定为「${CATEGORY_LABELS[choosing]}」，并绑定角色库合集与作品集作品`);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
      {pack?.storyId === work.storyId && (pack.legacy ? (
        <CreativePackDialog
          projectId={projectId}
          work={work}
          readOnly={readOnly}
          initialTab={pack.mode}
          onBeforeImport={flushAssistantWriting}
          onNotice={toast}
          onClose={() => setPack(null)}
        />
      ) : (
        <ExchangeDialog
          key={work.storyId + ':' + pack.mode + ':' + (pack.dropId ?? 0)}
          projectId={projectId}
          work={work}
          mode={pack.mode}
          droppedPath={pack.path}
          readOnly={readOnly}
          onBusyChange={(nextBusy) => { packBusy.current = nextBusy; }}
          onClose={() => setPack(null)}
          onLegacy={() => openPack(pack.mode, true)}
          onSaved={(message, result) => {
            setPack(null);
            toast(message);
            if (result.storyId && result.storyId !== work.storyId) {
              void reload().then(() => selectWork(result.storyId!)).catch(() => selectWork(result.storyId!));
            }
          }}
        />
      ))}
    </div>
  );
}
