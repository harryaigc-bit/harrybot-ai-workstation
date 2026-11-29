import type { CodexPageContext } from '../../shared/codex';

let characterPage: CodexPageContext | null = null;
let writingPage: CodexPageContext | null = null;
let portfolioPage: CodexPageContext | null = null;
let workflowPage: CodexPageContext | null = null;
let flushWriting: (() => Promise<void>) | null = null;
export function publishWritingPage(value: CodexPageContext): void {
  writingPage = {
    ...value,
    ...(writingPage?.projectId === value.projectId &&
    writingPage.storyId === value.storyId &&
    writingPage.documentId
      ? { documentId: writingPage.documentId }
      : {}),
  };
}
export function publishScriptDocument(
  projectId: string,
  storyId: string,
  documentId: string | null,
): void {
  if (writingPage?.projectId === projectId && writingPage.storyId === storyId)
    writingPage = { ...writingPage, documentId: documentId ?? undefined };
}
export function registerWritingFlush(flush: () => Promise<void>): () => void {
  flushWriting = flush;
  return () => {
    if (flushWriting === flush) flushWriting = null;
  };
}
export async function flushAssistantWriting(): Promise<void> {
  await flushWriting?.();
}
export function publishCharacterPage(value: CodexPageContext): void {
  characterPage = value;
}
export function publishPortfolioPage(value: CodexPageContext): void {
  portfolioPage = value;
}
export function publishWorkflowPage(projectId: string, storyId: string | undefined): void {
  workflowPage = { module: 'workflow', projectId, storyId };
}
export function readAssistantPage(module: string, projectId: string): CodexPageContext {
  if (module === 'characters' && characterPage?.projectId === projectId)
    return { ...characterPage };
  if (module === 'writing' && writingPage?.projectId === projectId) return { ...writingPage };
  if (module === 'portfolio' && portfolioPage?.projectId === projectId)
    return { ...portfolioPage };
  if (module === 'workflow' && workflowPage?.projectId === projectId) return { ...workflowPage };
  return { module, projectId };
}
