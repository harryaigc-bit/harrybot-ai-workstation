import { it, expect } from 'vitest';
import AdmZip from 'adm-zip';
import { pluginBytes, matchesInstallation } from './doubao-plugin';
import { commandSchema } from './contracts';
import { protect } from './doubao-local';

it('does not run a self-test command from a moved or different installation', () => {
  const target = {
    profile: 'test',
    id: 'unit',
    cli: 'previous-installation/doubao-cli.cjs',
    exe: process.execPath,
  };
  expect(matchesInstallation(target)).toBe(false);
  expect(matchesInstallation({ ...target, exe: 'different-app.exe' })).toBe(false);
});
it('packages a portable personal plugin with no local credentials or paths', () => {
  const zip = new AdmZip(pluginBytes());
  expect(
    zip
      .getEntries()
      .map((e) => e.entryName)
      .sort(),
  ).toEqual(['plugin.json', 'skills/harrybot-film/SKILL.md']);
  const manifest = JSON.parse(zip.readAsText('plugin.json'));
  const skill = zip.readAsText('skills/harrybot-film/SKILL.md');
  expect(skill).toContain('name: ' + manifest.name);
  expect(skill).toContain('display_description:');
  expect(skill).toContain('agent_context');
  expect(skill).not.toMatch(/HAIRUIBO_AGENT_TOKEN|[a-z]:\\|\.dpapi|BEGIN PRIVATE KEY/i);
});
it('rejects custom command lines and tool scopes on the local pairing endpoint', () => {
  const req = {
    action: 'doubao',
    mode: 'readonly',
    projectId: '63b960a8-9407-4339-b43e-1c248c8a9ab4',
  };
  expect(commandSchema.safeParse(req).success).toBe(true);
  expect(commandSchema.safeParse({ ...req, exe: 'unknown' }).success).toBe(false);
  expect(commandSchema.safeParse({ ...req, mode: 'arbitrary' }).success).toBe(false);
});
it.runIf(process.platform === 'win32')(
  'round trips a test value with current-user DPAPI',
  async () => {
    const value = 'test-only';
    const ciphertext = await protect(value, true);
    expect(ciphertext).not.toContain(value);
    expect(await protect(ciphertext, false)).toBe(value);
  },
  20000,
);
