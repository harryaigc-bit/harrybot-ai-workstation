/** Toolbar, find / replace bar and status bar of the 剧本 tab. */
import { useSyncExternalStore } from 'react';
import { Icon } from '../../shell/Icon';
import { comboText, scriptShortcuts } from '../../shared/script-shortcuts';
import { KIND_LABELS, KIND_ORDER, isBlockKind } from './script-kinds';
import type { BlockKind } from './script-kinds';

/** The element shortcuts as they are right now (总设置 can change them while the editor is open). */
function useShortcuts(): Readonly<Record<string, string>> {
  return useSyncExternalStore(scriptShortcuts.subscribe, scriptShortcuts.assignments);
}

export interface ScriptToolbarProps {
  readonly kind: BlockKind | null;
  readonly readOnly: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly findOpen: boolean;
  readonly commentsOpen: boolean;
  readonly onKind: (kind: BlockKind) => void;
  readonly onShortcuts: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onFind: () => void;
  readonly onComments: () => void;
  readonly onVersions: () => void;
  readonly onImportScript?: () => void;
  readonly onCreativePack?: () => void;
  readonly onExportSubmission?: () => void;
  readonly exportDisabled?: boolean;
}

export function ScriptToolbar(props: ScriptToolbarProps): React.ReactElement {
  const shortcuts = useShortcuts();
  return (
    <div className="tb" data-od-id="script-toolbar">
      <div className="select-wrap">
        <select
          className="select"
          id="ty"
          aria-label="元素类型"
          value={props.kind ?? 'action'}
          disabled={props.readOnly}
          onChange={(event) => {
            if (isBlockKind(event.target.value)) props.onKind(event.target.value);
          }}
        >
          {KIND_ORDER.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]} — {comboText(shortcuts[kind] ?? '')}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="btn btn-ghost sm"
        id="b-keys"
        data-od-id="script-shortcuts"
        aria-label="查看剧本快捷键"
        onClick={props.onShortcuts}
      >
        快捷键
      </button>
      <span className="sep" />
      <button
        type="button"
        className="icon-btn"
        data-cmd="undo"
        title="撤销 Ctrl+Z"
        aria-label="撤销"
        disabled={props.readOnly || !props.canUndo}
        onClick={props.onUndo}
      >
        <Icon name="undo" size={17} />
      </button>
      <button
        type="button"
        className="icon-btn"
        data-cmd="redo"
        title="重做 Ctrl+Y"
        aria-label="重做"
        disabled={props.readOnly || !props.canRedo}
        onClick={props.onRedo}
      >
        <Icon name="redo" size={17} />
      </button>
      <span className="sep" />
      <button
        type="button"
        className={`icon-btn${props.findOpen ? ' on' : ''}`}
        id="b-find"
        title="搜索 / 替换 Ctrl+F"
        aria-label="搜索与替换"
        onClick={props.onFind}
      >
        <Icon name="search" size={17} />
      </button>
      <button
        type="button"
        className={`icon-btn${props.commentsOpen ? ' on' : ''}`}
        id="b-cmt"
        title="评论 / 备注"
        aria-label="评论与备注"
        onClick={props.onComments}
      >
        <Icon name="comment" size={17} />
      </button>
      <button
        type="button"
        className="icon-btn"
        data-open="dlg-ver"
        title="版本"
        aria-label="版本历史"
        onClick={props.onVersions}
      >
        <Icon name="history" size={17} />
      </button>
      {props.onImportScript && (
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="script-import"
          disabled={props.readOnly}
          onClick={props.onImportScript}
        >
          导入剧本
        </button>
      )}
      {props.onCreativePack && (
        <button
          type="button"
          className="btn btn-ghost sm"
          data-od-id="script-creative-pack"
          onClick={props.onCreativePack}
        >
          创作包
        </button>
      )}
      {props.onExportSubmission && (
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="script-export-douyin"
          disabled={props.exportDisabled}
          onClick={props.onExportSubmission}
        >
          导出抖音送审稿
        </button>
      )}
      <span className="grow" />
      <span className="muted" style={{ fontSize: 12.5 }}>
        Enter 新建 · <kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> 切换元素类型
      </span>
    </div>
  );
}

export interface FindBarProps {
  readonly query: string;
  readonly replacement: string;
  readonly count: number;
  readonly readOnly: boolean;
  readonly allScripts: boolean;
  readonly allScriptsAvailable: boolean;
  readonly onScopeChange: (value: boolean) => void;
  readonly inputRef: React.RefObject<HTMLInputElement>;
  readonly onQuery: (value: string) => void;
  readonly onReplacement: (value: string) => void;
  readonly onReplaceAll: () => void;
  readonly onClose: () => void;
}

export function FindBar(props: FindBarProps): React.ReactElement {
  return (
    <div className="findbar" id="find" data-od-id="script-find">
      <input
        className="input"
        id="fq"
        placeholder="搜索"
        aria-label="搜索"
        ref={props.inputRef}
        value={props.query}
        onChange={(event) => props.onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') props.onClose();
        }}
      />
      <input
        className="input"
        id="fr"
        placeholder="替换为"
        aria-label="替换为"
        value={props.replacement}
        onChange={(event) => props.onReplacement(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') props.onClose();
        }}
      />
      <label>
        <input
          type="checkbox"
          checked={props.allScripts}
          onChange={(event) => props.onScopeChange(event.target.checked)}
        />
        所有剧本
      </label>
      <span className="muted" id="fc" style={{ fontSize: 12.5, minWidth: 56 }}>
        {props.query && !props.allScripts ? `${props.count} 处` : ''}
      </span>
      <button
        type="button"
        className="btn btn-secondary sm"
        id="fgo"
        disabled={props.readOnly || props.query === '' ||
          (props.allScripts ? !props.allScriptsAvailable || !props.query.trim() : props.count === 0)}
        onClick={props.onReplaceAll}
      >
        全部替换
      </button>
      <button
        type="button"
        className="icon-btn"
        id="fx"
        aria-label="关闭搜索"
        onClick={props.onClose}
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

/** 字数 and the estimated running time, from the script text (250 characters per minute). */
export function ScriptStatus({ characters }: { readonly characters: number }): React.ReactElement {
  const seconds = Math.round((characters / 250) * 60);
  return (
    <div className="u3-bottom" data-od-id="script-status">
      <span id="wc">字数 {characters}</span>
      <span id="dur">
        预计片长 约 {Math.floor(seconds / 60)} 分 {String(seconds % 60).padStart(2, '0')} 秒
      </span>
      <span className="grow" />
      <span>结构化剧本 · 每个段落单独保存</span>
    </div>
  );
}
