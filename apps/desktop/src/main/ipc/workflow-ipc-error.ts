import { WorkflowContractError } from '@hairuibo/workflow-domain';
import { WORKFLOW_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { serializeIpcError } from '@hairuibo/ipc-contracts';
export function workflowIpcError(error: unknown): { code: string; message: string } {
  if (error instanceof WorkflowContractError)
    return serializeIpcError(
      new HairuiboError(WORKFLOW_ERROR_CODES.WORKFLOW_CONTRACT, error.message),
    );
  return serializeIpcError(
    new HairuiboError(
      WORKFLOW_ERROR_CODES.WORKFLOW_OPERATION_FAILED,
      '工作流操作未完成，请检查项目、文件和权限后重试。',
    ),
  );
}
