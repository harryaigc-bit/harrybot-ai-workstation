import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { UserConfig } from 'vite';

it('externalizes the import-only pinned Core and keeps its dynamic import native in the CJS host', async () => {
  const configPath = resolve('vite.config.main.ts');
  const { default: config } = (await import(/* @vite-ignore */ configPath)) as {
    default: UserConfig;
  };
  expect(config.build?.rollupOptions?.external).toContain('@prompt-skills/h3-prompt-director');
  expect(config.build?.rollupOptions?.output).toMatchObject({ dynamicImportInCjs: true });
  const dependency = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
  };
  expect(dependency.dependencies['@prompt-skills/h3-prompt-director']).toBe(
    'file:../../vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz',
  );
  expect(dependency.dependencies['@hairuibo/prompt-workspace']).toBe('workspace:*');
});
