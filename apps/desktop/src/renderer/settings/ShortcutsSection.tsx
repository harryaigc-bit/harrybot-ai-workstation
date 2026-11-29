/**
 * 快捷键: the Writing Desk script editor's shortcuts. The eight element-switch shortcuts can be
 * changed (captured with Ctrl/Alt combinations, validated); the edit actions are fixed behaviour. The
 * same store drives the editor, so both places always agree.
 */
import { useState, useSyncExternalStore } from 'react';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { Dialog } from '../shell/Dialog';
import {
  SCRIPT_EDIT_SHORTCUTS,
  SCRIPT_ELEMENT_SHORTCUTS,
  comboLabels,
  comboOf,
  scriptShortcuts,
} from '../shared/script-shortcuts';
import { SettingsSectionHeader } from './SettingsPrimitives';

function Keys({ combo }: { readonly combo: string }): React.ReactElement {
  return (
    <span className="kb">
      {comboLabels(combo).map((part) => (
        <kbd key={part}>{part}</kbd>
      ))}
    </span>
  );
}

export function ShortcutsSection(): React.ReactElement {
  const assignments = useSyncExternalStore(scriptShortcuts.subscribe, scriptShortcuts.assignments);
  const { toast } = useFeedback();
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const anyCustom = SCRIPT_ELEMENT_SHORTCUTS.some((item) => scriptShortcuts.isCustom(item.id));

  const capture = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (!editing) return;
    const native = event.nativeEvent;
    if (native.isComposing || native.keyCode === 229) return; // Windows IME composition
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setEditing(null);
      setMessage('');
      return;
    }
    const combo = comboOf(native);
    if (!combo) return; // only modifiers so far: keep waiting
    const verdict = scriptShortcuts.set(editing, combo);
    if (verdict.ok) {
      setEditing(null);
      setMessage('');
    } else {
      setMessage(verdict.message);
    }
  };

  return (
    <section className="sec" id="s-keys" data-od-id="set-shortcuts">
      <SettingsSectionHeader
        icon="edit"
        title="快捷键"
        lead="写作台剧本编辑器的快捷键。“剧本元素切换”支持点击卡片或按钮自定义并立即生效；“剧本编辑操作”为固定行为。"
      />
      <div className="set-sc-bar">
        <span className="set-sc-sublabel">剧本元素切换（8 项可自定义）</span>
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={!anyCustom}
          onClick={() => setConfirmingReset(true)}
        >
          恢复默认快捷键
        </button>
      </div>
      <div className="group">
        <div className="set-sc-grid">
          {SCRIPT_ELEMENT_SHORTCUTS.map((item) => {
            const custom = scriptShortcuts.isCustom(item.id);
            const isEditing = editing === item.id;
            if (isEditing) {
              return (
                <div
                  className="set-sc-cell is-editing"
                  key={item.id}
                  data-od-id={`key-row-${item.id}`}
                >
                  <div className="set-sc-cell-main">
                    <b className="set-sc-cell-name">{item.name}</b>
                    <div className="set-sc-cell-acts">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        aria-label="请按下新的快捷键"
                        autoFocus
                        onKeyDown={capture}
                      >
                        请按下新的快捷键
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        onClick={() => {
                          setEditing(null);
                          setMessage('');
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                  <div
                    className="set-sc-cell-meta"
                    role="status"
                    style={message ? { color: 'var(--danger)' } : undefined}
                  >
                    {message || '按 Esc 或点“取消”放弃修改'}
                  </div>
                </div>
              );
            }
            return (
              <div
                className={`set-sc-cell${custom ? ' is-custom' : ''}`}
                key={item.id}
                data-od-id={`key-row-${item.id}`}
              >
                <div className="set-sc-cell-main">
                  <span
                    className="set-sc-cell-name"
                    onClick={() => {
                      setEditing(item.id);
                      setMessage('');
                    }}
                  >
                    {item.name}
                  </span>
                  <div className="set-sc-cell-acts">
                    <Keys combo={assignments[item.id] ?? item.defaultCombo} />
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => {
                        setEditing(item.id);
                        setMessage('');
                      }}
                    >
                      修改
                    </button>
                    {custom && (
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        onClick={() => scriptShortcuts.reset(item.id)}
                      >
                        恢复默认
                      </button>
                    )}
                  </div>
                </div>
                {custom && (
                  <div className="set-sc-cell-meta">
                    已自定义 · 默认 {comboLabels(item.defaultCombo).join('+')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <details className="set-disclosure set-sc-fixed" open>
        <summary>
          <span className="set-disclosure-chev" aria-hidden="true">
            <Icon name="chevR" size={14} />
          </span>
          <span>剧本编辑操作（{SCRIPT_EDIT_SHORTCUTS.length} 项固定行为）</span>
        </summary>
        <div className="set-sc-fixed-grid">
          {SCRIPT_EDIT_SHORTCUTS.map((item) => (
            <div className="set-sc-fixed-row" key={item.id}>
              <span>{item.name}</span>
              <Keys combo={item.combo} />
            </div>
          ))}
        </div>
      </details>

      {confirmingReset && (
        <Dialog
          title="恢复默认快捷键？"
          lead="8 个剧本元素切换快捷键会全部恢复为 Alt+1 … Alt+8。"
          onClose={() => setConfirmingReset(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmingReset(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  scriptShortcuts.resetAll();
                  setEditing(null);
                  setMessage('');
                  setConfirmingReset(false);
                  toast('已恢复默认快捷键');
                }}
              >
                恢复默认
              </button>
            </>
          }
        >
          <span />
        </Dialog>
      )}
    </section>
  );
}
