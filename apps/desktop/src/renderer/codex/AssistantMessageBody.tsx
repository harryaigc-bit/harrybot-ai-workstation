import { Fragment, useEffect, useState } from 'react';
import {
  humanizeTechnicalText,
  parseAssistantBlocks,
  parseInlineTokens,
  summarizeAutoComposedPrompt,
  type MessageBlock,
} from './assistant-message-format';

function renderInline(text: string) {
  const lines = text.replace(/<br\s*\/?\s*>/giu, '\n').split('\n');
  return lines.map((line, lineIndex) => (
    <Fragment key={lineIndex}>
      {lineIndex > 0 && <br />}
      {parseInlineTokens(line).map((token, idx) => {
        if (token.kind === 'bold') return <strong key={idx}>{token.text}</strong>;
        if (token.kind === 'italic') return <em key={idx}>{token.text}</em>;
        if (token.kind === 'tag') {
          return (
            <span className="hrb-msg-tag" key={idx}>
              {token.text}
            </span>
          );
        }
        if (token.kind === 'link') {
          return (
            <a key={idx} href={token.href} target="_blank" rel="noreferrer">
              {token.label}
            </a>
          );
        }
        return <Fragment key={idx}>{token.text}</Fragment>;
      })}
    </Fragment>
  ));
}

function codeLanguageLabel(lang: string): string {
  const trimmed = lang.trim().toLowerCase();
  if (!trimmed) return '代码/数据';
  if (trimmed === 'json') return 'JSON 数据';
  if (trimmed === 'sql') return '数据库语句';
  if (trimmed === 'sh' || trimmed === 'bash' || trimmed === 'powershell' || trimmed === 'ps1')
    return '终端命令';
  return trimmed.toUpperCase();
}

function renderBlock(block: MessageBlock, key: number) {
  switch (block.kind) {
    case 'hr':
      return <hr className="hrb-msg-hr" key={key} />;
    case 'heading': {
      const Tag = block.level <= 2 ? 'h3' : 'h4';
      return (
        <Tag className="hrb-msg-h" key={key}>
          {renderInline(block.text)}
        </Tag>
      );
    }
    case 'quote':
      return (
        <blockquote className="hrb-msg-quote" key={key}>
          {renderInline(block.text)}
        </blockquote>
      );
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag className="hrb-msg-list" key={key}>
          {block.items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ListTag>
      );
    }
    case 'table':
      return (
        <div className="hrb-msg-table-wrap" key={key}>
          <table className="hrb-msg-table">
            <thead>
              <tr>
                {block.headers.map((header, idx) => (
                  <th key={idx}>{renderInline(header)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {row.map((cell, cellIdx) => (
                    <td key={cellIdx}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'code': {
      const lineCount = block.content ? block.content.split('\n').length : 0;
      return (
        <details className="hrb-msg-code-fold" key={key}>
          <summary>
            已折叠技术内容（{codeLanguageLabel(block.lang)} · {lineCount} 行）· 点击展开
          </summary>
          <pre>
            <code>{block.content}</code>
          </pre>
        </details>
      );
    }
    case 'paragraph':
      return (
        <p className="hrb-msg-p" key={key}>
          {renderInline(block.text)}
        </p>
      );
  }
}

export function HelpMarkdown({ text }: { readonly text: string }): React.ReactElement {
  return <div className="hrb-msg-body">{parseAssistantBlocks(text).map(renderBlock)}</div>;
}

export function AssistantMessageBody({
  role,
  text,
}: {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}): React.ReactElement {
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (role === 'user') {
    const composed = summarizeAutoComposedPrompt(text);
    if (!composed) {
      return <div className="hrb-msg-plain">{text}</div>;
    }
    return (
      <div className="hrb-msg-body">
        <div className="hrb-user-summary">{composed.summary}</div>
        <details className="hrb-msg-tech-fold">
          <summary>查看附带任务参数</summary>
          <pre>{composed.details}</pre>
        </details>
      </div>
    );
  }

  const rawBlocks = parseAssistantBlocks(text);
  const hasCodeBlocks = rawBlocks.some((block) => block.kind === 'code');
  let hadTechnicalArtifacts = hasCodeBlocks;

  const displayBlocks: MessageBlock[] = rawBlocks.map((block) => {
    if (block.kind === 'code' || block.kind === 'hr') return block;
    if (block.kind === 'list') {
      const items = block.items.map((item) => {
        const res = humanizeTechnicalText(item);
        if (res.hadTechnicalArtifacts) hadTechnicalArtifacts = true;
        return res.clean;
      });
      return { ...block, items };
    }
    if (block.kind === 'table') {
      const headers = block.headers.map((header) => {
        const res = humanizeTechnicalText(header);
        if (res.hadTechnicalArtifacts) hadTechnicalArtifacts = true;
        return res.clean;
      });
      const rows = block.rows.map((row) =>
        row.map((cell) => {
          const res = humanizeTechnicalText(cell);
          if (res.hadTechnicalArtifacts) hadTechnicalArtifacts = true;
          return res.clean;
        }),
      );
      return { ...block, headers, rows };
    }
    const res = humanizeTechnicalText(block.text);
    if (res.hadTechnicalArtifacts) hadTechnicalArtifacts = true;
    return { ...block, text: res.clean };
  });

  const cleanText = humanizeTechnicalText(text).clean;
  const copy = (): void => {
    const value = showRaw ? text : cleanText;
    void navigator.clipboard?.writeText?.(value).then(
      () => setCopied(true),
      () => undefined,
    );
  };

  return (
    <div className="hrb-msg-body">
      {showRaw ? (
        <div className="hrb-msg-plain">{text}</div>
      ) : (
        <div className="hrb-msg-prose">
          {displayBlocks.map((block, index) => renderBlock(block, index))}
        </div>
      )}
      {text.trim().length > 0 && (
        <div className="hrb-msg-actions">
          <button type="button" className="hrb-msg-act-btn" onClick={copy}>
            {copied ? '已复制' : '复制内容'}
          </button>
          {hadTechnicalArtifacts && (
            <button
              type="button"
              className="hrb-msg-act-btn"
              onClick={() => setShowRaw((prev) => !prev)}
            >
              {showRaw ? '简洁视图' : '查看原样'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
