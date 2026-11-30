/**
 * Gives the packaged Windows executable the application's own identity: the approved H emblem as its icon
 * (the icon shown by Explorer, the taskbar, Alt+Tab and every shortcut to it) and its own version strings
 * instead of Electron's. Pure resource editing of the packaged copy (the Electron runtime in node_modules is
 * never touched).
 *
 *   node apps/desktop/scripts/brand-exe.mjs <Hairuibo.exe> <icon.ico> [version]
 *
 * Note: editing the resources invalidates the Authenticode signature the Electron binary carries; a release
 * build signs the branded executable afterwards (there is no installer / signing step in this repository yet).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as ResEdit from 'resedit';

const [exePath, icoPath, version = '0.1.0'] = process.argv.slice(2);
if (!exePath || !icoPath) {
  console.error('usage: brand-exe.mjs <exe> <ico> [version]');
  process.exit(2);
}

const executable = ResEdit.NtExecutable.from(readFileSync(exePath));
const resources = ResEdit.NtExecutableResource.from(executable);

// 1. the icon: replace every icon group the executable has (Electron's own), or add one
const icon = ResEdit.Data.IconFile.from(readFileSync(icoPath));
const frames = icon.icons.map((item) => item.data);
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
const targets = groups.length > 0 ? groups.map((group) => [group.id, group.lang]) : [[1, 1033]];
for (const [id, lang] of targets)
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, id, lang, frames);

// 2. the version strings (Task Manager, file properties): the workstation, not Electron
const [info] = ResEdit.Resource.VersionInfo.fromEntries(resources.entries);
if (info) {
  const [major = 0, minor = 0, patch = 0] = version
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  info.setFileVersion(major, minor, patch, 0, 1033);
  info.setProductVersion(major, minor, patch, 0, 1033);
  info.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      FileDescription: 'Hairuibot AI Workstation',
      ProductName: 'Hairuibot AI Workstation',
      CompanyName: 'Hairuibo',
      InternalName: 'Hairuibo',
      OriginalFilename: 'Hairuibo.exe',
      LegalCopyright: 'Hairuibo',
    },
  );
  info.outputToResourceEntries(resources.entries);
}

resources.outputResource(executable);
writeFileSync(exePath, Buffer.from(executable.generate()));
console.log(`branded ${exePath}: ${frames.length} icon frames, version ${version}`);
