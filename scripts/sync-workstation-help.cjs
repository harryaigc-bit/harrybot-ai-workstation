const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const readmePath = path.join(root, 'README.md');
const manualPath = path.join(root, 'apps/desktop/src/shared/workstation-help.md');
const start = '<!-- workstation-help:start -->';
const end = '<!-- workstation-help:end -->';
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
const readme = read(readmePath);
const first = readme.indexOf(start);
const last = readme.indexOf(end);
if (first < 0 || last < first || first !== readme.lastIndexOf(start) || last !== readme.lastIndexOf(end)) {
  throw new Error('Expected one workstation-help block in README.md');
}

const manual = read(manualPath)
  .replace(/^# .+\n+/u, '')
  .replace(/^<!-- id: .* -->\n/gmu, '')
  .trim();
const next = readme.slice(0, first + start.length) + '\n\n' + manual + '\n\n' + readme.slice(last);
if (process.argv.includes('--check')) {
  if (next !== readme) {
    console.error('Run node scripts/sync-workstation-help.cjs to sync README.md.');
    process.exitCode = 1;
  }
} else if (next !== readme) {
  fs.writeFileSync(readmePath, next);
}
