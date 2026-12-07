import { CreateWorkDialog, type CreateWorkDialogProps } from './CreateWorkDialog';

export type AiWritingDialogProps = CreateWorkDialogProps;

export function AiWritingDialog(props: AiWritingDialogProps): React.ReactElement {
  return <CreateWorkDialog initialMode="ai" {...props} />;
}
