import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { readHandshakeLine } from './local-pipe-client';

// Node cannot supply SECURITY_ATTRIBUTES to CreateNamedPipe. Create every public
// instance with an explicit DACL in a hidden Windows helper instead. Its loopback
// bridge must prove a fresh secret sent over stdin before entering the agent.
const PIPE_HOST = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;
#pragma warning disable 4014 // Accept loop owns concurrent bridges until process shutdown.
public static class UserPipeHost {
 [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes { public int Length; public IntPtr Descriptor; public int Inherit; }
 [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, uint revision, out IntPtr descriptor, out uint size);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafePipeHandle CreateNamedPipe(string name, uint openMode, uint pipeMode, uint instances, uint output, uint input, uint timeout, ref SecurityAttributes security);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
 static NamedPipeServerStream Create(string name, bool first) {
  var sid = WindowsIdentity.GetCurrent().User;
  IntPtr descriptor; uint size;
  if (!ConvertStringSecurityDescriptorToSecurityDescriptor("D:P(A;;GA;;;" + sid.Value + ")", 1, out descriptor, out size)) throw new System.ComponentModel.Win32Exception();
  try {
   var security = new SecurityAttributes { Length = Marshal.SizeOf(typeof(SecurityAttributes)), Descriptor = descriptor };
   // Duplex, overlapped, first-instance ownership; reject remote clients.
   var handle = CreateNamedPipe(name, 3u | 0x40000000u | (first ? 0x80000u : 0u), 8, 13, 65536, 65536, 0, ref security);
   if (handle.IsInvalid) { handle.Dispose(); throw new System.ComponentModel.Win32Exception(); }
   var pipe = new NamedPipeServerStream(PipeDirection.InOut, true, false, handle);
   var rules = pipe.GetAccessControl().GetAccessRules(true, true, typeof(SecurityIdentifier));
   if (rules.Count != 1 || !rules[0].IdentityReference.Equals(sid) || ((PipeAccessRule)rules[0]).AccessControlType != AccessControlType.Allow) {
    pipe.Dispose(); throw new Exception("Unexpected named pipe ACL");
   }
   return pipe;
  } finally { LocalFree(descriptor); }
 }
 static async Task Bridge(NamedPipeServerStream pipe, int port, string secret, SemaphoreSlim slots) {
  using (pipe) using (var client = new TcpClient(AddressFamily.InterNetwork)) {
   try {
    await client.ConnectAsync(IPAddress.Loopback, port);
    var network = client.GetStream(); var proof = Encoding.ASCII.GetBytes(secret + "\n");
    await network.WriteAsync(proof, 0, proof.Length);
    var toServer = Task.Run(async () => {
     try { await pipe.CopyToAsync(network, 65536); client.Client.Shutdown(SocketShutdown.Send); } catch { }
    });
    var toClient = Task.Run(async () => {
     try { await network.CopyToAsync(pipe, 65536); await pipe.FlushAsync(); } catch { }
     finally { try { pipe.Dispose(); } catch { } }
    });
    await Task.WhenAll(toServer, toClient);
   } catch (System.IO.IOException) { } catch (SocketException) { } catch (ObjectDisposedException) { }
   finally { slots.Release(); }
  }
 }
 public static async Task Run(string name, int port, string secret) {
  // Parent death/normal shutdown closes stdin, including while accept is pending.
  Task.Run(() => { Console.In.ReadToEnd(); Environment.Exit(0); });
  var slots = new SemaphoreSlim(12); bool first = true;
  while (true) {
   await slots.WaitAsync();
   var pipe = Create(name, first);
   if (first) { Console.WriteLine("READY"); Console.Out.Flush(); first = false; }
   await pipe.WaitForConnectionAsync();
   Bridge(pipe, port, secret, slots);
  }
 }
}
'@
$config = [Console]::ReadLine() | ConvertFrom-Json
[UserPipeHost]::Run($config.path, $config.port, $config.secret).GetAwaiter().GetResult()
`;

export async function startWindowsUserPipe(
  path: string,
  onConnection: (socket: Socket) => void,
): Promise<() => Promise<void>> {
  const secret = randomBytes(32).toString('hex');
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    if (sockets.size >= 12) { socket.destroy(); return; }
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setTimeout(2_000, () => socket.destroy());
    void readHandshakeLine(socket).then((proof) => {
      if (proof.length !== secret.length || !timingSafeEqual(Buffer.from(proof), Buffer.from(secret))) {
        socket.destroy(); return;
      }
      socket.setTimeout(0);
      onConnection(socket);
    }).catch(() => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local pipe bridge address unavailable');
  const powershell = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(powershell, [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PIPE_HOST, 'utf16le').toString('base64'),
  ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const helperClosed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= (async () => {
    child.stdin.destroy();
    child.kill();
    for (const socket of sockets) socket.destroy();
    await Promise.all([helperClosed, new Promise<void>((resolve) => server.close(() => resolve()))]);
  })();
  child.once('exit', () => { void close(); });
  child.stdin.on('error', () => { void close(); });
  try {
    await new Promise<void>((resolve, reject) => {
      let output = '', errorOutput = '';
      const timer = setTimeout(() => finish(new Error('Windows pipe helper startup timed out')), 15_000);
      const finish = (error?: Error): void => {
        clearTimeout(timer);
        child.off('error', onError); child.off('exit', onExit); child.stdout.off('data', onData);
        if (error) reject(error); else resolve();
      };
      const onError = (error: Error): void => finish(error);
      const onExit = (): void => finish(new Error(`Windows pipe helper exited: ${errorOutput}`));
      const onData = (chunk: Buffer): void => {
        output = (output + chunk.toString()).slice(-1024);
        if (output.split(/\r?\n/).includes('READY')) finish();
      };
      child.stderr.on('data', (chunk: Buffer) => { errorOutput = (errorOutput + chunk.toString()).slice(-4096); });
      child.once('error', onError); child.once('exit', onExit); child.stdout.on('data', onData);
      child.stdin.write(JSON.stringify({ path, port: address.port, secret }) + '\n');
    });
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}
