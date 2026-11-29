/** Dialogs of the 剧本 tab: the shortcut list and the version history. */
import { useEffect, useState } from 'react';
import type { ScriptBlockDto, ScriptVersionSummaryDto } from '@hairuibo/ipc-contracts';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog, TextPromptDialog } from '../../shell/DialogKit';
import { describeIpcError } from '../../shell/ipc-error';
import {
  SCRIPT_EDIT_SHORTCUTS,
  SCRIPT_ELEMENT_SHORTCUTS,
  comboLabels,
  scriptShortcuts,
} from '../../shared/script-shortcuts';

function Keys({ combo }: { readonly combo: string }): React.ReactElement {
  const labels = comboLabels(combo);
  return (
    <span style={{ display: 'inline-flex', gap: 4, whiteSpace: 'nowrap' }}>
      {labels.map((label, index) => (
        <span key={`${label}-${index}`} style={{ display: 'inline-flex', gap: 4 }}>
          {index > 0 && <span className="muted">+</span>}
          <kbd>{label}</kbd>
        </span>
      ))}
    </span>
  );
}

export function ShortcutsDialog({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  const assigned = scriptShortcuts.assignments();
  return (
    <Dialog
      title="剧本快捷键"
      lead="“剧本元素切换”可以在总设置里修改；“剧本编辑操作”为固定行为。"
      dataOdId="script-keys"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          关闭
        </button>
      }
    >
      <h4 className="h-sect" style={{ margin: '0 0 2px' }}>
        剧本元素切换
      </h4>
      {SCRIPT_ELEMENT_SHORTCUTS.map((item) => (
        <div className="rowline" key={item.id}>
          <div>
            {item.name}
            {scriptShortcuts.isCustom(item.id) && (
              <span className="tag" style={{ marginLeft: 6 }}>
                已自定义
              </span>
            )}
          </div>
          <Keys combo={assigned[item.id] ?? item.defaultCombo} />
        </div>
      ))}
      <h4 className="h-sect" style={{ margin: '14px 0 2px' }}>
        剧本编辑操作
      </h4>
      {SCRIPT_EDIT_SHORTCUTS.map((item) => (
        <div className="rowline" key={item.id}>
          <div>{item.name}</div>
          <Keys combo={item.combo} />
        </div>
      ))}
    </Dialog>
  );
}

const REASONS: Readonly<Record<string, string>> = {
  MANUAL: '手动保存',
  AUTOSAVE_CHECKPOINT: '自动保存',
  BEFORE_RESTORE: '恢复前自动保存',
  BEFORE_AI_EDIT: '修改前自动保存',
};

const timeText = (iso: string): string => {
  const date = new Date(iso);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

export interface VersionsDialogProps {
  readonly projectId: string;
  readonly documentId: string | null;
  readonly readOnly: boolean;
  /** Writes every pending edit to the engine first. */
  readonly flush: () => Promise<void>;
  readonly onRestored: (blocks: readonly ScriptBlockDto[]) => void;
  readonly toast: (message: string) => void;
  readonly onClose: () => void;
}

export function VersionsDialog(props: VersionsDialogProps): React.ReactElement {
  const { projectId, documentId, readOnly, flush, onRestored, toast, onClose } = props;
  const [versions, setVersions] = useState<readonly ScriptVersionSummaryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<
    | { readonly kind: 'save' }
    | { readonly kind: 'restore'; readonly version: ScriptVersionSummaryDto }
    | null
  >(null);

  const load = (): void => {
    if (!documentId) {
      setVersions([]);
      return;
    }
    window.hairuiboAPI
      .listScriptVersions({ projectId, documentId })
      .then((response) => {
        setVersions(response.records);
        setError(null);
      })
      .catch((reason: unknown) => setError(describeIpcError(reason)));
  };
  useEffect(load, [documentId, projectId]);

  return (
    <>
      <Dialog
        title="版本历史"
        lead="保存当前内容为一个版本，或恢复到历史版本。恢复前，当前内容会先自动存为一个新版本。"
        wide
        dataOdId="script-versions"
        onClose={onClose}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={readOnly || !documentId}
              onClick={() => setStep({ kind: 'save' })}
            >
              保存当前版本
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              关闭
            </button>
          </>
        }
      >
        {error && (
          <div className="pstate bad" role="alert">
            <b>无法读取版本</b>
            {error}
          </div>
        )}
        {!error && versions === null && <p className="muted">正在读取版本…</p>}
        {versions?.length === 0 && (
          <p className="muted" style={{ fontSize: 13 }}>
            还没有历史版本。点击“保存当前版本”可以为现在的内容留一个版本。
          </p>
        )}
        {versions?.map((version) => (
          <div className="card line" style={{ padding: '14px 16px' }} key={version.id}>
            <div className="row-flex">
              <div className="grow">
                <b>{version.label ?? `版本 ${version.versionNumber}`}</b>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {timeText(version.createdAt)} · {REASONS[version.reason] ?? version.reason} ·{' '}
                  {version.blockCount} 段
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-version={version.id}
                disabled={readOnly}
                onClick={() => setStep({ kind: 'restore', version })}
              >
                恢复
              </button>
            </div>
          </div>
        ))}
      </Dialog>
      {step?.kind === 'save' && (
        <TextPromptDialog
          title="保存当前版本"
          label="版本名称（可不填）"
          okLabel="保存"
          maxLength={80}
          validate={() => null}
          onSubmit={async (label) => {
            await flush();
            if (!documentId) return;
            await window.hairuiboAPI.createScriptCheckpoint({
              projectId,
              documentId,
              ...(label ? { label } : {}),
            });
            toast('已保存为新版本');
            load();
          }}
          onClose={() => setStep(null)}
        />
      )}
      {step?.kind === 'restore' && (
        <ConfirmDialog
          title="恢复到此版本？"
          body={`当前内容会先自动存为一个新版本，再恢复到“${step.version.label ?? `版本 ${step.version.versionNumber}`}”（${timeText(step.version.createdAt)}）。`}
          okLabel="恢复"
          onConfirm={async () => {
            if (!documentId) return;
            await flush();
            const restored = await window.hairuiboAPI.restoreScriptVersion({
              projectId,
              documentId,
              versionId: step.version.id,
            });
            onRestored(restored.blocks);
            toast('已恢复到该版本');
            onClose();
          }}
          onClose={() => setStep(null)}
        />
      )}
    </>
  );
}
