import AdmZip from 'adm-zip';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { binding, doubaoHome, protect, tokenPath, type Binding } from './doubao-local';
import { AgentError } from './contracts';
import type { AgentSettings } from './settings';
import { AGENT_TOOLS, READONLY_AGENT_TOOLS } from '../../shared/agent';

import { doubaoSkill as skill } from '../../shared/doubao';

export function pluginBytes(): Buffer {
  const zip = new AdmZip();
  const manifest = {
    name: 'harrybot-film',
    description: '在本机使用 Harrybot 工作站创作影片',
    extensions: {
      'com.doubao': { displayName: { zh: 'Harrybot 影片工作站' }, pluginVisiblePlatforms: ['pc'] },
    },
  };
  zip.addFile('plugin.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  zip.addFile('skills/harrybot-film/SKILL.md', Buffer.from(skill));
  return zip.toBuffer();
}
export function currentDoubao(profile: string): Binding | undefined {
  try {
    const current = binding.parse(
      JSON.parse(readFileSync(join(doubaoHome(), 'runtime.json'), 'utf8')),
    );
    if (current.profile === profile) return current;
  } catch {
    /* No local pairing. */
  }
  return undefined;
}
export async function clearDoubao(profile: string, id: string): Promise<void> {
  const current = currentDoubao(profile);
  if (current?.id !== id) return;
  await rm(tokenPath(current), { force: true });
  await rm(join(doubaoHome(), 'runtime.json'), { force: true });
}
// Only the current installation can run its bundled self-test. runtime.json is
// a locator for the external plugin, never a source of commands for the app.
const bundledCli = join(__dirname, 'doubao-cli.cjs');
export function matchesInstallation(target: Binding): boolean {
  return target.exe === process.execPath && target.cli === bundledCli;
}
async function probe(target: Binding): Promise<void> {
  if (!matchesInstallation(target)) throw new Error('应用位置已变化，请重新授权。');
  const { stdout } = await promisify(execFile)(process.execPath, [bundledCli, 'tools'], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      HAIRUIBO_DOUBAO_PROBE: JSON.stringify(target),
    },
    windowsHide: true,
    timeout: 20000,
    encoding: 'utf8',
  });
  const tools: unknown = JSON.parse(stdout);
  if (!Array.isArray(tools) || !tools.includes('agent_context')) throw new Error('tools');
}
export async function prepareDoubao(
  settings: AgentSettings,
  profile: string,
  projectId: string,
  mode: 'readonly' | 'full' | 'test',
): Promise<string> {
  if (process.platform !== 'win32')
    throw new AgentError('DOUBAO_WINDOWS', '本机插件当前支持 Windows 电脑版。');
  const home = doubaoHome();
  const path = join(home, 'runtime.json');
  const zip = join(home, 'Harrybot-Doubao.zip');
  await mkdir(home, { recursive: true });
  await writeFile(zip, pluginBytes());
  const previous = currentDoubao(profile);
  if (mode === 'test') {
    if (
      !previous ||
      !settings.view().clients.some((c) => c.id === previous.id && c.projectId === projectId)
    )
      throw new AgentError('DOUBAO_PROJECT', '请先为当前项目授权。');
    try {
      await probe(previous);
    } catch {
      throw new AgentError('DOUBAO_TEST', '本机连接失败，请重新授权并保持工作站打开。');
    }
    return zip;
  }
  const cli = bundledCli;
  if (!existsSync(cli)) throw new AgentError('DOUBAO_CLI', '未找到本机桥接程序，请更新工作站。');
  const token = settings.issue(
    '豆包电脑版 · ' + (mode === 'readonly' ? '只读' : '创作'),
    mode === 'full' ? [...AGENT_TOOLS] : [...READONLY_AGENT_TOOLS],
    projectId,
  );
  const id = settings.view().clients.at(-1)?.id;
  if (!id) throw new AgentError('DOUBAO_CLIENT', '本机授权未创建。');
  const next = { id, cli, exe: process.execPath, profile };
  const temporary = path + '.' + randomUUID();

  try {
    await mkdir(dirname(tokenPath(next)), { recursive: true });
    await writeFile(tokenPath(next), await protect(token, true), { flag: 'wx', mode: 0o600 });
    await writeFile(temporary, JSON.stringify(next), { flag: 'wx' });
    // Leave the last working binding intact until the new credential passes.
    await probe(next);
    if (!settings.view().clients.some((c) => c.id === id && c.projectId === projectId))
      throw new Error('授权已撤销。');
    await rename(temporary, path);
    if (
      previous &&
      settings
        .view()
        .clients.some((c) => c.id === previous.id && c.name.startsWith('豆包电脑版 · '))
    ) {
      try {
        settings.revoke(previous.id);
      } catch {
        await writeFile(path, JSON.stringify(previous));
        throw new Error('无法撤销旧授权。');
      }
      await rm(tokenPath(previous), { force: true }).catch(() => undefined);
    }
    return zip;
  } catch {
    settings.revoke(id);
    await rm(tokenPath(next), { force: true }).catch(() => undefined);
    await rm(temporary, { force: true }).catch(() => undefined);

    throw new AgentError(
      'DOUBAO_LOCAL',
      '本机自检失败，已撤销新授权。请检查 Windows 用户密钥保护和工作站安装。',
    );
  }
}
