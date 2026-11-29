import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { CodexProcess, findCodexCommand } from './codex-rpc';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { tmpdir } from 'node:os';
describe('Codex subprocess protocol', () => {
  it('prefers an installed native runtime over an older npm shim earlier in PATH', () => {
    const root = mkdtempSync(join(tmpdir(), 'hrb-codex-selection-'));
    try {
      const npm = join(root, 'npm');
      const native = join(root, 'native');
      mkdirSync(join(npm, 'node_modules/@openai/codex/bin'), { recursive: true });
      mkdirSync(native);
      writeFileSync(join(npm, 'node_modules/@openai/codex/bin/codex.js'), '');
      const executable = join(native, process.platform === 'win32' ? 'codex.exe' : 'codex');
      writeFileSync(executable, '');
      expect(findCodexCommand('electron', { PATH: [npm, native].join(delimiter) }).command).toBe(
        executable,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.runIf(process.platform === 'win32')(
    'prefers the newest Codex Desktop managed executable over an npm shim when PATH has no native exe',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'hrb-codex-desktop-'));
      try {
        const npm = join(root, 'npm');
        const localAppData = join(root, 'LocalAppData');
        const olderDir = join(localAppData, 'OpenAI', 'Codex', 'bin', 'older-hash');
        const newerDir = join(localAppData, 'OpenAI', 'Codex', 'bin', 'newer-hash');
        mkdirSync(join(npm, 'node_modules/@openai/codex/bin'), { recursive: true });
        mkdirSync(olderDir, { recursive: true });
        mkdirSync(newerDir, { recursive: true });
        writeFileSync(join(npm, 'node_modules/@openai/codex/bin/codex.js'), '');
        const olderExe = join(olderDir, 'codex.exe');
        const newerExe = join(newerDir, 'codex.exe');
        writeFileSync(olderExe, '');
        writeFileSync(newerExe, '');
        utimesSync(olderExe, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
        utimesSync(newerExe, new Date(1_700_001_000_000), new Date(1_700_001_000_000));
        const resolved = findCodexCommand('electron', {
          PATH: npm,
          LOCALAPPDATA: localAppData,
        });
        expect(resolved.command).toBe(newerExe);
        expect(resolved.args).toEqual([]);
        expect(resolved.env['ELECTRON_RUN_AS_NODE']).toBeUndefined();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
  it('handles split JSON lines, server requests and sanitizes provider errors', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `
      const rl=require('readline').createInterface({input:process.stdin});
      rl.on('line',line=>{const m=JSON.parse(line);if(!m.method)return;
        const reply=m.method==='bad'?{id:m.id,error:{message:'private-provider-body'}}:m.method==='turn/interrupt'?{id:m.id,error:{code:-32600,message:'No active turn to interrupt.'}}:{id:m.id,result:{ok:true}};
        const out=JSON.stringify(reply)+'\\n';process.stdout.write(out.slice(0,4));setTimeout(()=>process.stdout.write(out.slice(4)),5);
      });`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    const rpc = new CodexProcess(child);
    try {
      expect(await rpc.call('test', {})).toEqual({ ok: true });
      await expect(rpc.call('bad', {})).rejects.toMatchObject({ code: 'CODEX_RPC_FAILED' });
      await expect(rpc.call('bad', {})).rejects.not.toThrow('private-provider-body');
      await expect(rpc.call('turn/interrupt', {})).rejects.toMatchObject({
        code: 'CODEX_TURN_NOT_ACTIVE',
      });
    } finally {
      rpc.close();
    }
  });
  it('rejects pending requests when the subprocess exits', async () => {
    const child = spawn(
      process.execPath,
      ['-e', 'process.stdin.resume();setTimeout(()=>process.exit(0),30)'],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    const rpc = new CodexProcess(child);
    await expect(rpc.call('pending', {})).rejects.toMatchObject({ code: 'CODEX_DISCONNECTED' });
    rpc.close();
  });
});
