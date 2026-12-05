const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const cli = join(__dirname, '..', 'dist', 'main', 'gemini-exchange-cli.cjs');
if (!existsSync(cli)) {
  console.error('请先运行 pnpm --filter @hairuibo/desktop build:main 构建导入工具。');
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
}
