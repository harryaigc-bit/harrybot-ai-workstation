import type { ComfyVideoJobView } from '@hairuibo/ipc-contracts';
import type { ComfyEndpoint } from '@hairuibo/workflow-domain';
import { AgentError } from '../agent/contracts';

interface LocalVideoOperations {
  submit(input: Record<string, unknown>): Promise<ComfyVideoJobView>;
  status(jobId: string): ComfyVideoJobView;
  cancel(jobId: string): Promise<ComfyVideoJobView>;
}
let connected: LocalVideoOperations | undefined;

export function registerLocalVideoOperations(operations: LocalVideoOperations): () => void {
  connected = operations;
  return () => { if (connected === operations) connected = undefined; };
}

export function localVideoOperations(): LocalVideoOperations {
  if (!connected) throw new AgentError('LOCAL_VIDEO_UNAVAILABLE', '请先打开本机 ComfyUI 镜像。');
  return connected;
}

function localUrl(raw: string): URL {
  const url = new URL(raw);
  if (['localhost', '[::1]'].includes(url.hostname)) url.hostname = '127.0.0.1';
  return url;
}

export function assertDirectLocalVideo(endpoint: ComfyEndpoint | null, tunnelUrl: string | null): void {
  const url = endpoint ? localUrl(endpoint.baseUrl) : null;
  if (url?.protocol !== 'http:' || url.hostname !== '127.0.0.1' ||
      (tunnelUrl && localUrl(tunnelUrl).origin === url.origin))
    throw new AgentError('LOCAL_VIDEO_UNAVAILABLE', '请先在 ComfyUI 镜像连接本机服务，再提交本机视频。');
}
