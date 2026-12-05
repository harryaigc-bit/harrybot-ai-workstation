import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import type { CodexMessage } from '../../../shared/codex';
import { downloadTextFile } from '../../codex/conversation-export';
import { Dialog } from '../../shell/Dialog';
import { describeIpcError } from '../../shell/ipc-error';
import {
  buildCreativePackMarkdown,
  collectOutlineSceneRefs,
  describeOutlineSummary,
  parseCreativeImport,
  type CreativePackMode,
  type CreativePackSnapshot,
} from './creative-pack-format';
import {
  applyCreativePackImport,
  loadWorkCreativeSnapshot,
  type CreativePackImportSummary,
} from './creative-pack-service';
import './exchange-dialog.css';

export interface CreativePackDialogProps {
  readonly projectId: string;
  readonly work?: WorkDto | null;
  readonly readOnly: boolean;
  readonly initialTab: 'export' | 'import';
  readonly conversationMessages?: readonly CodexMessage[];
  readonly onBeforeImport?: () => Promise<void>;
  readonly onImported?: (summary: CreativePackImportSummary) => void;
  readonly onNotice?: (message: string) => void;
  readonly onClose: () => void;
}

const GEMINI_WEB_URL = 'https://gemini.google.com/app';

export function CreativePackDialog({
  projectId,
  work: fixedWork,
  readOnly,
  initialTab,
  conversationMessages,
  onBeforeImport,
  onImported,
  onNotice,
  onClose,
}: CreativePackDialogProps): React.ReactElement {
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);
  const [works, setWorks] = useState<readonly WorkDto[]>(fixedWork ? [fixedWork] : []);
  const [selectedStoryId, setSelectedStoryId] = useState<string>(fixedWork?.storyId ?? '');
  const [snapshot, setSnapshot] = useState<CreativePackSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Export options
  const [mode, setMode] = useState<CreativePackMode>('screenplay');
  const [includeIntro, setIncludeIntro] = useState(true);
  const [includeWorld, setIncludeWorld] = useState(true);
  const [includeCharacters, setIncludeCharacters] = useState(true);
  const [includeOutline, setIncludeOutline] = useState(true);
  const [includeScript, setIncludeScript] = useState(true);
  const [includeConversation, setIncludeConversation] = useState(
    Boolean(conversationMessages && conversationMessages.some((m) => m.role !== 'activity')),
  );
  const [customTask, setCustomTask] = useState(
    '请根据以上背景设定和大纲，继续撰写接下来 2~3 场可直接拍摄的剧本正文。',
  );
  const [showPreview, setShowPreview] = useState(false);

  // Import state
  const [importText, setImportText] = useState('');
  const [screenplayMode, setScreenplayMode] = useState<'append' | 'replace'>('append');
  const [applyWork, setApplyWork] = useState(true);
  const [applyWorld, setApplyWorld] = useState(true);
  const [applyCharacters, setApplyCharacters] = useState(true);
  const [applyOutline, setApplyOutline] = useState(true);
  const [applyScreenplay, setApplyScreenplay] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (fixedWork) {
      setWorks([fixedWork]);
      setSelectedStoryId(fixedWork.storyId);
      return;
    }
    let live = true;
    window.hairuiboAPI
      .listWorks({ projectId })
      .then((res) => {
        if (!live) return;
        setWorks(res.records);
        if (res.records.length > 0) {
          setSelectedStoryId((current) =>
            res.records.some((w) => w.storyId === current) ? current : res.records[0]!.storyId,
          );
        } else {
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (live) {
          setError(describeIpcError(err));
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [projectId, fixedWork]);

  const activeWork = useMemo(
    () => fixedWork ?? works.find((w) => w.storyId === selectedStoryId) ?? null,
    [fixedWork, works, selectedStoryId],
  );

  useEffect(() => {
    if (!activeWork) return;
    let live = true;
    setLoading(true);
    setError(null);
    loadWorkCreativeSnapshot(projectId, activeWork, conversationMessages)
      .then((loaded) => {
        if (live) {
          setSnapshot(loaded);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (live) {
          setError(describeIpcError(err));
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [projectId, activeWork, conversationMessages]);

  const exportMarkdown = useMemo(() => {
    if (!snapshot) return '';
    return buildCreativePackMarkdown(snapshot, {
      mode,
      includeIntro,
      includeWorld,
      includeCharacters,
      includeOutline,
      includeScript,
      includeConversation,
      customTask,
    });
  }, [
    snapshot,
    mode,
    includeIntro,
    includeWorld,
    includeCharacters,
    includeOutline,
    includeScript,
    includeConversation,
    customTask,
  ]);

  const outlineScenes = useMemo(
    () => (snapshot ? collectOutlineSceneRefs(snapshot.outline) : []),
    [snapshot],
  );

  const parsedImport = useMemo(
    () => (importText.trim() ? parseCreativeImport(importText, outlineScenes) : null),
    [importText, outlineScenes],
  );

  const copyPack = async (): Promise<void> => {
    if (!exportMarkdown) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(exportMarkdown);
      setStatusNote(`已复制创作包到剪贴板（${exportMarkdown.length} 字），可直接粘贴给网页版 Gemini。`);
      onNotice?.('已复制创作包到剪贴板');
    } catch {
      setError('复制到剪贴板失败，请改用「导出 .md 文件」。');
    }
  };

  const downloadPack = (): void => {
    if (!exportMarkdown || !activeWork) return;
    downloadTextFile(`${activeWork.title}-Gemini创作包.md`, exportMarkdown);
    setStatusNote('已导出 Markdown 创作包文件，可直接拖入网页版 Gemini。');
    onNotice?.('已导出创作包文件');
  };

  const openWebGemini = (): void => {
    window.open(GEMINI_WEB_URL, '_blank', 'noopener,noreferrer');
  };

  const readClipboard = async (): Promise<void> => {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError('剪贴板里暂时没有文本内容。');
        return;
      }
      setImportText(text);
      setStatusNote(`已从剪贴板读取 ${text.length} 字，下方可确认识别结果。`);
    } catch {
      setError('无法读取剪贴板，请直接在下方输入框 Ctrl+V 粘贴，或选择文件导入。');
    }
  };

  const handleFilePick = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('文件超过 5 MB 上限，请拆分后再导入。');
      return;
    }
    try {
      const text = await file.text();
      setImportText(text);
      setStatusNote(`已载入文件「${file.name}」（${text.length} 字）。`);
    } catch (failure) {
      setError(describeIpcError(failure));
    }
  };

  const runImport = async (): Promise<void> => {
    if (!activeWork || !parsedImport || readOnly || busy) return;
    setBusy(true);
    setError(null);
    setStatusNote(null);
    try {
      await onBeforeImport?.();
      const summary = await applyCreativePackImport({
        projectId,
        work: activeWork,
        parsed: parsedImport,
        options: {
          applyWork,
          applyWorld,
          applyCharacters,
          applyOutline,
          applyScreenplay,
          screenplayMode,
        },
      });
      const parts: string[] = [];
      if (summary.updatedWorkIntro) parts.push('作品简介');
      if (summary.createdWorldEntries > 0) parts.push(`世界观 ${summary.createdWorldEntries} 条`);
      if (summary.createdCharacters > 0) parts.push(`新建角色 ${summary.createdCharacters} 名`);
      if (summary.addedCastMembers > 0) parts.push(`加入片单角色 ${summary.addedCastMembers} 名`);
      if (summary.createdActs > 0 || summary.createdScenes > 0) {
        parts.push(`大纲 ${summary.createdActs} 幕 ${summary.createdScenes} 场`);
      }
      if (summary.importedBlocks > 0) parts.push(`剧本 ${summary.importedBlocks} 段`);
      const summaryText =
        parts.length > 0 ? `导入完成：${parts.join('、')}。` : '内容均已存在或无需写入。';
      onNotice?.(summaryText);
      onImported?.(summary);
      onClose();
    } catch (err: unknown) {
      setError(describeIpcError(err));
    } finally {
      setBusy(false);
    }
  };

  const canImport = Boolean(
    !readOnly &&
      !busy &&
      activeWork &&
      parsedImport &&
      (parsedImport.kind === 'screenplay'
        ? parsedImport.blocks.length > 0
        : (applyWork && Boolean(parsedImport.pack.work)) ||
          (applyWorld && Boolean(parsedImport.pack.world?.length)) ||
          (applyCharacters && Boolean(parsedImport.pack.characters?.length)) ||
          (applyOutline && Boolean(parsedImport.pack.outline?.length)) ||
          (applyScreenplay && parsedImport.screenplayBlocks.length > 0)),
  );

  return (
    <Dialog
      title="网页版 Gemini 创作包（零 CLI 额度协作）"
      lead="把作品设定、大纲与当前对话打包发给网页版 Gemini 撰写，再将写好的剧本或整套创作包一键导回工作站。"
      wide
      busy={busy}
      dataOdId="creative-pack-dialog"
      onClose={onClose}
      footer={
        tab === 'export' ? (
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              关闭
            </button>
            <button type="button" className="btn btn-secondary" onClick={openWebGemini}>
              打开网页版 Gemini ↗
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loading || !exportMarkdown}
              onClick={downloadPack}
            >
              导出 .md 文件
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading || !exportMarkdown}
              onClick={() => void copyPack()}
            >
              一键复制创作包
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canImport}
              onClick={() => void runImport()}
            >
              {busy ? '正在写入…' : '确认导入到写作台'}
            </button>
          </>
        )
      }
    >
      <div className="cpk-stack">
        <div className="cpk-toolbar">
          <div className="cpk-tabs">
            <button
              type="button"
              className={`btn sm ${tab === 'export' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab('export')}
            >
              导出创作包（发给网页 Gemini）
            </button>
            <button
              type="button"
              className={`btn sm ${tab === 'import' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab('import')}
            >
              导入剧本 / 创作包
            </button>
          </div>
          {!fixedWork && works.length > 0 && (
            <label className="cpk-row" style={{ fontSize: 12.5 }}>
              <span className="muted">目标作品：</span>
              <select
                className="select"
                value={selectedStoryId}
                disabled={busy}
                onChange={(e) => setSelectedStoryId(e.target.value)}
              >
                {works.map((w) => (
                  <option key={w.storyId} value={w.storyId}>
                    {w.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {!activeWork && !loading && (
          <div className="pstate">
            当前项目还没有作品。请先在「写作台」新建一部作品，再导出或导入创作包。
          </div>
        )}

        {error && (
          <div className="pstate bad" role="alert">
            {error}
          </div>
        )}
        {statusNote && (
          <div className="pstate ok" role="status">
            {statusNote}
          </div>
        )}
        {tab === 'import' && readOnly && (
          <div className="exchange-banner warn" role="status">
            当前项目以只读方式打开，仅可预览解析结果，无法导入写入。
          </div>
        )}

        {tab === 'export' && activeWork && (
          <div className="cpk-stack">
            {snapshot && (
              <div className="muted" style={{ fontSize: 12.5 }}>
                已读取《{activeWork.title}》：{describeOutlineSummary(
                  snapshot.story,
                  snapshot.profile,
                  snapshot.worldEntries,
                  snapshot.characters,
                  snapshot.outline,
                  snapshot.scriptBlocks,
                )}
              </div>
            )}

            <div className="cpk-section">
              <div className="cpk-row">
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>期待 Gemini 回传：</span>
                <button
                  type="button"
                  className={`btn sm ${mode === 'screenplay' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setMode('screenplay')}
                >
                  纯剧本正文（推荐，带场景自动匹配）
                </button>
                <button
                  type="button"
                  className={`btn sm ${mode === 'full_pack' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setMode('full_pack')}
                >
                  结构化整套创作包（简介+世界观+角色+大纲+剧本）
                </button>
              </div>

              <div className="cpk-checks">
                <label className="cpk-check">
                  <input type="checkbox" checked={includeIntro} onChange={(e) => setIncludeIntro(e.target.checked)} />
                  作品简介
                </label>
                <label className="cpk-check">
                  <input type="checkbox" checked={includeWorld} onChange={(e) => setIncludeWorld(e.target.checked)} />
                  世界观设定
                </label>
                <label className="cpk-check">
                  <input type="checkbox" checked={includeCharacters} onChange={(e) => setIncludeCharacters(e.target.checked)} />
                  角色档案
                </label>
                <label className="cpk-check">
                  <input type="checkbox" checked={includeOutline} onChange={(e) => setIncludeOutline(e.target.checked)} />
                  分幕分场大纲
                </label>
                <label className="cpk-check">
                  <input type="checkbox" checked={includeScript} onChange={(e) => setIncludeScript(e.target.checked)} />
                  已有剧本末尾参考
                </label>
                <label className="cpk-check">
                  <input
                    type="checkbox"
                    disabled={!conversationMessages?.some((m) => m.role !== 'activity')}
                    checked={includeConversation}
                    onChange={(e) => setIncludeConversation(e.target.checked)}
                  />
                  当前助手对话需求
                </label>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                本次给网页版 Gemini 的具体创作要求
              </label>
              <textarea
                className="textarea"
                rows={3}
                value={customTask}
                placeholder="例如：请按第1幕大纲，详细写出第1~4场的电影剧本正文，突出人物心理压迫感与眼神细节…"
                onChange={(e) => setCustomTask(e.target.value)}
              />
            </div>

            <div>
              <button
                type="button"
                className="btn btn-ghost sm"
                onClick={() => setShowPreview((v) => !v)}
              >
                {showPreview ? '收起创作包预览 ▴' : `查看创作包全文（约 ${exportMarkdown.length} 字）▾`}
              </button>
              {showPreview && (
                <pre className="cpk-preview-pre">
                  {loading ? '正在整理作品上下文…' : exportMarkdown}
                </pre>
              )}
            </div>
          </div>
        )}

        {tab === 'import' && activeWork && (
          <div className="cpk-stack">
            <div className="cpk-row">
              <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => void readClipboard()}>
                从剪贴板读取
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                选择文件 (.md / .txt / .fountain / .json)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,.txt,.fountain,.json,text/plain,text/markdown,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleFilePick(file);
                }}
              />
              {importText && (
                <button
                  type="button"
                  className="btn btn-ghost sm"
                  disabled={busy}
                  onClick={() => setImportText('')}
                >
                  清空
                </button>
              )}
            </div>

            <textarea
              className="textarea"
              rows={8}
              value={importText}
              disabled={busy}
              placeholder={'将网页版 Gemini 生成的 ```screenplay 剧本回复、普通中文剧本，或 ```json 创作包直接粘贴到这里…'}
              onChange={(e) => setImportText(e.target.value)}
            />

            {parsedImport && (
              <div className="cpk-section">
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {parsedImport.kind === 'full_pack'
                    ? '识别为：完整创作包（JSON）'
                    : parsedImport.sourceFormat === 'hairuibo-json'
                      ? '识别为：工作站剧本 JSON'
                      : '识别为：中文/Fountain 剧本文本'}
                </div>

                {parsedImport.kind === 'screenplay' ? (
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    共解析 <b>{parsedImport.blocks.length}</b> 个剧本段落，含 <b>{parsedImport.sceneCount}</b> 个场次标题
                    {outlineScenes.length > 0 && (
                      <>
                        （已自动匹配大纲 <b>{parsedImport.matchedSceneCount}</b> 场）
                      </>
                    )}
                    。
                  </div>
                ) : (
                  <div className="cpk-checks">
                    {parsedImport.pack.work && (
                      <label className="cpk-check">
                        <input type="checkbox" checked={applyWork} onChange={(e) => setApplyWork(e.target.checked)} />
                        作品简介与定位
                      </label>
                    )}
                    {Boolean(parsedImport.pack.world?.length) && (
                      <label className="cpk-check">
                        <input type="checkbox" checked={applyWorld} onChange={(e) => setApplyWorld(e.target.checked)} />
                        世界观（{parsedImport.pack.world?.length} 条）
                      </label>
                    )}
                    {Boolean(parsedImport.pack.characters?.length) && (
                      <label className="cpk-check">
                        <input type="checkbox" checked={applyCharacters} onChange={(e) => setApplyCharacters(e.target.checked)} />
                        角色档案（{parsedImport.pack.characters?.length} 名）
                      </label>
                    )}
                    {Boolean(parsedImport.pack.outline?.length) && (
                      <label className="cpk-check">
                        <input type="checkbox" checked={applyOutline} onChange={(e) => setApplyOutline(e.target.checked)} />
                        大纲（{parsedImport.pack.outline?.length} 幕）
                      </label>
                    )}
                    {parsedImport.screenplayBlocks.length > 0 && (
                      <label className="cpk-check">
                        <input type="checkbox" checked={applyScreenplay} onChange={(e) => setApplyScreenplay(e.target.checked)} />
                        剧本正文（{parsedImport.screenplayBlocks.length} 段）
                      </label>
                    )}
                  </div>
                )}

                {((parsedImport.kind === 'screenplay' && parsedImport.blocks.length > 0) ||
                  (parsedImport.kind === 'full_pack' && applyScreenplay && parsedImport.screenplayBlocks.length > 0)) && (
                  <div className="cpk-checks">
                    <label className="cpk-check">
                      <input
                        type="radio"
                        name="screenplay-import-mode"
                        checked={screenplayMode === 'append'}
                        onChange={() => setScreenplayMode('append')}
                      />
                      追加到当前剧本末尾（保留已有正文，并自动保存版本备份）
                    </label>
                    <label className="cpk-check">
                      <input
                        type="radio"
                        name="screenplay-import-mode"
                        checked={screenplayMode === 'replace'}
                        onChange={() => setScreenplayMode('replace')}
                      />
                      整篇替换（替换前自动存历史版本，可随时回退）
                    </label>
                  </div>
                )}

                {parsedImport.warnings.map((w, idx) => (
                  <div key={idx} className="muted" style={{ fontSize: 12 }}>
                    提示：{w}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
