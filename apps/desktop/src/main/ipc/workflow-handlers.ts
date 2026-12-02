import { checkWorkspaceSender } from './legacy-ipc-boundary';
import { ipcMain, dialog, shell, app } from 'electron';
import { WORKFLOW_CHANNELS } from '@hairuibo/ipc-contracts';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import { WorkflowMainService } from './workflow-main-service';
import { validateWorkflowRequest, workflowSessionGuard } from './workflow-boundary';
import { getSharedProjectSession } from './project-session-access';
import { registerProjectCloseHook } from './project-close-hooks';
import { workflowIpcError } from './workflow-ipc-error';
export function registerWorkflowHandlers(): () => void {
  let service: WorkflowMainService | null = null,
    sessionId: string | null = null;
  const dispose = (): void => {
    service?.dispose();
    service = null;
    sessionId = null;
  };
  const removeHook = registerProjectCloseHook(dispose);
  for (const channel of Object.values(WORKFLOW_CHANNELS))
    ipcMain.handle(channel, async (event, input: unknown) => {
      try {
        checkWorkspaceSender(event);
        const request: unknown = globalThis.structuredClone(input);
        validateWorkflowRequest(channel, request);
        const owner = getSharedProjectSession(),
          current = (): ReturnType<typeof owner.getCurrentContext> => owner.getCurrentContext();
        const guard = workflowSessionGuard(current, request, false);
        const context = current();
        if (!context)
          throw new WorkflowContractError('WORKFLOW_STALE_SESSION', '当前没有打开的项目。');
        if (sessionId !== context.sessionId) {
          dispose();
          sessionId = context.sessionId;
          service = new WorkflowMainService({
            db: owner.getDb(),
            projectRoot: context.projectRoot,
            current,
            chooseFile: async () => {
              const result = await dialog.showOpenDialog({
                title: '导入外部工作流',
                properties: ['openFile'],
                filters: [{ name: '工作流 JSON', extensions: ['json'] }],
              });
              return result.canceled ? null : (result.filePaths[0] ?? null);
            },
            chooseDirectory: async () => {
              const result = await dialog.showOpenDialog({
                title: '选择工作流导出目录',
                defaultPath: app.getPath('documents'),
                properties: ['openDirectory'],
              });
              return result.canceled ? null : (result.filePaths[0] ?? null);
            },
            openPath: (path) => shell.openPath(path),
          });
        }
        guard();
        if (!service) throw new WorkflowContractError('WORKFLOW_STALE_SESSION', '项目会话已变化。');
        return { ok: true, value: await service.run(channel, request) };
      } catch (error) {
        return { ok: false, error: workflowIpcError(error) };
      }
    });
  return () => {
    dispose();
    removeHook();
    for (const channel of Object.values(WORKFLOW_CHANNELS)) ipcMain.removeHandler(channel);
  };
}
