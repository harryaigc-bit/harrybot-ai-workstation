import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { startLocalAgent, agentPipePath } from './local-pipe';
const run = promisify(execFile);
const inspectScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
public class PipeAccessProbe {
 [StructLayout(LayoutKind.Sequential)] public struct SidAndAttributes { public IntPtr Sid; public uint Attributes; }
 [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 [DllImport("advapi32.dll", SetLastError=true)] static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint count, ref SidAndAttributes disable, uint pcount, IntPtr privileges, uint rcount, IntPtr restricted, out IntPtr result);
 [DllImport("advapi32.dll", SetLastError=true)] static extern bool ImpersonateLoggedOnUser(IntPtr token);
 [DllImport("advapi32.dll", SetLastError=true)] static extern bool RevertToSelf();
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr sa, uint creation, uint flags, IntPtr template);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 public static int OpenWithoutUserSid(string path) {
  IntPtr original = IntPtr.Zero, restricted = IntPtr.Zero, sidMemory = IntPtr.Zero;
  var bytes = new byte[WindowsIdentity.GetCurrent().User.BinaryLength]; WindowsIdentity.GetCurrent().User.GetBinaryForm(bytes, 0);
  try {
   if (!OpenProcessToken(GetCurrentProcess(), 0xA, out original)) throw new Exception("OpenProcessToken " + Marshal.GetLastWin32Error());
   sidMemory = Marshal.AllocHGlobal(bytes.Length); Marshal.Copy(bytes, 0, sidMemory, bytes.Length);
   var disable = new SidAndAttributes { Sid = sidMemory };
   if (!CreateRestrictedToken(original, 1, 1, ref disable, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted)) throw new Exception("CreateRestrictedToken " + Marshal.GetLastWin32Error());
   if (!ImpersonateLoggedOnUser(restricted)) throw new Exception("Impersonate " + Marshal.GetLastWin32Error());
   try {
    var file = CreateFile(path, 0x80000000, 0, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    if (file == new IntPtr(-1)) return Marshal.GetLastWin32Error();
    CloseHandle(file); return 0;
   } finally { RevertToSelf(); }
  } finally { if (original != IntPtr.Zero) CloseHandle(original); if (restricted != IntPtr.Zero) CloseHandle(restricted); if (sidMemory != IntPtr.Zero) Marshal.FreeHGlobal(sidMemory); }
 }
}
'@
$pipe = [System.IO.Pipes.NamedPipeClientStream]::new('.', $env:TEST_PIPE.Substring(9), [System.IO.Pipes.PipeDirection]::InOut)
$pipe.Connect(5000)
$acl = $pipe.GetAccessControl()
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$rules = @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value })
$pipe.Dispose()
$denied = [PipeAccessProbe]::OpenWithoutUserSid($env:TEST_PIPE)
@{ sid = $sid; rules = $rules; restrictedError = $denied } | ConvertTo-Json -Compress
`;
it.skipIf(process.platform !== 'win32')('restricts the first three pipe instances to the current SID and denies a token without it', async () => {
 const profile = 'acl-test-' + randomUUID();
 const close = await startLocalAgent(profile, () => null, async () => ({}));
 try {
  for (let instance = 0; instance < 3; instance++) {
   const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(inspectScript, 'utf16le').toString('base64')], { windowsHide: true, timeout: 15000, env: { ...process.env, TEST_PIPE: agentPipePath(profile) } });
   const data = JSON.parse(result.stdout.trim()) as { sid: string; rules: string[]; restrictedError: number };
   expect(data.rules).toEqual([data.sid]);
   expect(data.restrictedError).toBe(5);
   await new Promise<void>((resolve, reject) => {
    const socket = createConnection(agentPipePath(profile));
    socket.once('error', reject); socket.once('data', data => { expect(data.toString()).toMatch(/^[a-f0-9]{64}\n$/); socket.destroy(); resolve(); });
   });
  }
 } finally { await close(); }
}, 60000);
