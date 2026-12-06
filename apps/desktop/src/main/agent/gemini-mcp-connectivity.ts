const probeTimeoutMs = 20_000;

export async function probeGeminiMcp(origin: string, request: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const signal = AbortSignal.timeout(probeTimeoutMs);
  try {
    const response = await request(origin + '/.well-known/oauth-protected-resource/mcp', {
      redirect: 'error', signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, message: `公网地址已响应（HTTP ${response.status}），但暂时无法读取 Gemini MCP 授权信息。` };
    }
    const metadata: unknown = await response.json();
    if (metadata && typeof metadata === 'object' && 'resource' in metadata && metadata.resource === origin + '/mcp')
      return { ok: true, message: '公网地址已连接到工作站。' };
    return { ok: false, message: '公网 HTTPS 已响应，但授权信息与当前 Gemini MCP 地址不一致。' };
  } catch (error) {
    if (signal.aborted)
      return { ok: false, message: '等待公网 HTTPS 响应超时（20 秒）。请稍后重试。' };
    if (error instanceof SyntaxError)
      return { ok: false, message: '公网 HTTPS 已响应，但返回的授权信息不是有效的 JSON。' };
    return { ok: false, message: '本机 HTTPS 请求未能完成。请检查网络、DNS 或 HTTPS 转发设置。' };
  }
}
