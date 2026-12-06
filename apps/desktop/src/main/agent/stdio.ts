/** Windows Electron GUI processes close stdin. Use the bundled Node runtime for
 * this launcher; the regular application remains the sole database/vault owner. */
import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { connectLocalAgent } from './local-pipe-client';
/** No database access and no window in this child; stdout belongs exclusively to MCP. */
async function runAgentStdio(): Promise<void> {
  process.stdin.once('end', () => process.exit(0));
  const token = process.env['HAIRUIBO_AGENT_TOKEN'];
  const profile = process.env['HAIRUIBO_AGENT_USER_DATA'];
  const application = process.argv[2];
  delete process.env['HAIRUIBO_AGENT_TOKEN'];
  if (
    !token ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    !profile ||
    !isAbsolute(profile) ||
    !application ||
    !isAbsolute(application)
  )
    throw new Error('config');
  let socket: Awaited<ReturnType<typeof connectLocalAgent>> | null = null;
  try {
    socket = await connectLocalAgent(profile, token);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error ? String(error.code) : 'HANDSHAKE';
    if (!['ENOENT', 'ECONNREFUSED'].includes(code)) throw new Error('auth', { cause: error });
  }
  if (!socket && process.env['HAIRUIBO_AGENT_NO_AUTOSTART'] !== '1') {
    const env = { ...process.env };
    delete env['ELECTRON_RUN_AS_NODE'];
    delete env['NODE_OPTIONS'];
    const packaged = /\.exe$/i.test(application) || application === process.execPath;
    const child = spawn(packaged ? application : process.execPath, packaged ? [] : [application], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env,
    });
    child.on('error', () => undefined);
    child.unref();
    const deadline = Date.now() + 30000;
    while (!socket && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        socket = await connectLocalAgent(profile, token);
      } catch {
        /* bounded startup wait */
      }
    }
  }
  if (!socket) throw new Error('unavailable');
  socket.on('error', () => process.exit(1));
  socket.on('end', () => process.exit(0));
  // The parent owns the lifetime of this bridge.
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
  socket.resume();
}
void runAgentStdio().catch(() => {
  process.stderr.write(
    'Hairuibo MCP unavailable: check the build, profile path and HAIRUIBO_AGENT_TOKEN.\n',
  );
  process.exit(1);
});
