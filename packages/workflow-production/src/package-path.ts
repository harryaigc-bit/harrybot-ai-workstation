import { lstatSync, realpathSync } from 'node:fs';
import { resolve, parse, join, relative, isAbsolute, sep } from 'node:path';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
export function safePackageDirectory(path: string, output = false): string {
  const absolute = resolve(path),
    root = parse(absolute).root;
  if (
    !isAbsolute(path) ||
    (output && absolute.split(/[\\/]/u).some((part) => part.toLowerCase() === 'desktop'))
  )
    unsafe();
  let current = root;
  for (const part of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) unsafe();
  }
  if (realpathSync(absolute).toLowerCase() !== absolute.toLowerCase()) unsafe();
  return absolute;
}
export function packageFilePath(root: string, path: string): string {
  if (
    !/^[A-Za-z0-9._/-]+$/u.test(path) ||
    path.split('/').some((part) => !part || part === '.' || part === '..') ||
    isAbsolute(path)
  )
    unsafe();
  const target = resolve(root, path),
    rel = relative(root, target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) unsafe();
  return target;
}
function unsafe(): never {
  throw new WorkflowContractError(
    'UNSAFE_OUTPUT',
    '导出目录或包内路径不安全，请选择普通本地目录。',
  );
}
