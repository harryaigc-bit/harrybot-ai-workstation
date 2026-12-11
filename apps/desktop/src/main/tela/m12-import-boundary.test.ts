import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

describe('M12 ComfyUI import boundary', () => {
  it('keeps process and filesystem modules outside the ComfyUI main directory', () => {
    const root = new URL('../comfyui/', import.meta.url);
    const violations: string[] = [];
    // These two package-import readers already use async file I/O in v0.1.140.
    const baselineImports = new Set([
      'comfy-import-service.ts -> node:fs/promises',
      'comfy-package.ts -> node:fs/promises',
    ]);
    const isForbidden = (specifier: string): boolean =>
      /^(?:node:)?(?:fs(?:\/promises)?|child_process)$/u.test(specifier);
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) {
        continue;
      }
      const source = ts.createSourceFile(
        file,
        readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      const visit = (node: ts.Node): void => {
        let specifier: ts.Expression | undefined;
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          specifier = node.moduleSpecifier;
        } else if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        ) {
          specifier = node.arguments[0];
        }
        if (specifier && ts.isStringLiteralLike(specifier) && isForbidden(specifier.text)) {
          const binding = file + ' -> ' + specifier.text;
          if (!baselineImports.delete(binding)) {
            violations.push(binding);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(violations).toEqual([]);
  });
});
