import { execFile } from 'node:child_process';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { OllamaHardware } from '../../shared/ollama-model-presets';

const execFileAsync = promisify(execFile);
const hardwareProbeOptions = { timeout: 1800, windowsHide: true, encoding: 'utf8' } as const;

let recent: { expires: number; result: Promise<OllamaHardware | undefined> } | undefined;

export function detectOllamaHardware(): Promise<OllamaHardware | undefined> {
  const now = Date.now();
  if (!recent || now >= recent.expires) recent = { expires: now + 30_000, result: probeHardware() };
  return recent.result;
}

async function probeHardware(): Promise<OllamaHardware | undefined> {
  const systemRamMiB = Math.floor(totalmem() / 1024 ** 2);
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync(
        '/usr/sbin/sysctl', ['-n', 'hw.optional.arm64'], hardwareProbeOptions
      );
      return stdout.trim() === '1'
        ? { gpuName: 'Apple Silicon', memoryMiB: systemRamMiB, systemRamMiB, unifiedMemory: true }
        : undefined;
    }
    const command = process.platform === 'win32'
      ? join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'nvidia-smi.exe')
      : 'nvidia-smi';
    const { stdout } = await execFileAsync(command, [
      '--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits',
    ], hardwareProbeOptions);
    return stdout.trim().split(/\r?\n/).flatMap((line) => {
      const [gpuName, total, free] = line.split(',').map((value) => value.trim());
      const memoryMiB = Number(total);
      const freeVramMiB = free ? Number(free) : NaN;
      if (!gpuName || !Number.isFinite(memoryMiB) || memoryMiB <= 0) return [];
      return [{
        gpuName, memoryMiB, systemRamMiB,
        ...(Number.isFinite(freeVramMiB) && { freeVramMiB }),
      }];
    }).sort((a, b) => b.memoryMiB - a.memoryMiB || (b.freeVramMiB ?? 0) - (a.freeVramMiB ?? 0))[0];
  } catch {
    return undefined;
  }
}
