// ===========================
// Harrybot AI Workstation ESLint configuration
// ===========================

import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import prettier from 'eslint-plugin-prettier';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';

export default [
  // 全局忽略
  {
    ignores: [
      'node_modules/',
      '**/dist/',
      'out/',
      'build/',
      'release/',
      'coverage/',
      '**/*.js',
      '**/*.mjs',
      '**/*.cjs',
      'pnpm-lock.yaml',
      '**/*.d.ts',
      '**/vitest.config.ts',
      '**/playwright.config.ts',
      '**/vite.config.*.ts',
    ],
  },

  // 基础 JS 规则
  js.configs.recommended,

  // TypeScript 文件规则
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      prettier,
    },
    rules: {
      // TypeScript 严格规则
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/explicit-function-return-type': [
        'warn',
        {
          allowExpressions: true,
          allowTypedFunctionExpressions: true,
          allowHigherOrderFunctions: true,
        },
      ],
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'interface',
          format: ['PascalCase'],
        },
        {
          selector: 'typeAlias',
          format: ['PascalCase'],
        },
        {
          selector: 'enum',
          format: ['PascalCase'],
        },
        {
          selector: 'enumMember',
          format: ['UPPER_CASE'],
        },
        {
          selector: 'class',
          format: ['PascalCase'],
        },
        {
          selector: 'classMethod',
          format: ['camelCase'],
          leadingUnderscore: 'allow',
        },
        {
          // Leading underscore is the standard "private backing field for a same-named
          // public getter" convention (e.g. `private _sessionService` + `get sessionService()`).
          selector: 'classProperty',
          format: ['camelCase'],
          leadingUnderscore: 'allow',
        },
        {
          selector: 'variable',
          modifiers: ['const'],
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
        },
        {
          selector: 'variable',
          modifiers: ['const'],
          types: ['function'],
          format: ['camelCase', 'PascalCase'],
        },
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE'],
        },
        {
          selector: 'function',
          format: ['camelCase'],
        },
        {
          selector: 'parameter',
          format: ['camelCase'],
          leadingUnderscore: 'allow',
        },
        {
          selector: 'typeParameter',
          format: ['PascalCase'],
          prefix: ['T'],
        },
      ],

      // 通用规则
      // Use the TypeScript-aware unused-vars rule (the core rule cannot parse TS
      // constructs). A leading underscore marks an intentionally-unused parameter or
      // local (e.g. an interface-method stub parameter or a private-backing field),
      // matching the naming-convention allowance above.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          ignoreRestSiblings: true,
          caughtErrors: 'none',
        },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      'eqeqeq': ['error', 'always'],
      'curly': ['error', 'all'],
      'no-throw-literal': 'error',
      'no-return-await': 'error',

      // Prettier 集成
      'prettier/prettier': 'error',
    },
  },

  // Node.js 环境文件（server + desktop main/preload + database + logger + error-codes）
  {
    files: [
      'apps/server/**/*.ts',
      'apps/desktop/src/main/**/*.ts',
      'apps/desktop/src/preload/**/*.ts',
      'packages/database/**/*.ts',
      'packages/logger/**/*.ts',
      'packages/error-codes/**/*.ts',
      // project-core performs filesystem/zip/native project operations and runs
      // only in the Electron main process (never imported by the renderer); it
      // legitimately uses require()/crypto/Buffer/setTimeout.
      'packages/project-core/**/*.ts',
      'packages/facs-preflight/**/*.ts',
      'packages/facs-knowledge-core/**/*.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // Browser 环境文件（desktop renderer）
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      // React 组件使用 PascalCase
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'function',
          format: ['camelCase', 'PascalCase'],
        },
      ],
      // Renderer 中允许 React JSX (JSX transform handles React import)
      'no-undef': 'off',
    },
  },

  // 单元/集成测试环境（Vitest, Node.js）。测试替身、fixture、未定型查询结果天然是
  // any/unknown，断言里常用非空断言；这些“类型严格度”规则不适用于测试代码，故在
  // **仅测试文件** 内放宽。所有正确性/异步规则（no-floating-promises、
  // no-misused-promises、await-thenable、no-unused-vars、prefer-const、eqeqeq、curly、
  // no-throw-literal、no-debugger 等）仍然保持开启。
  {
    files: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/main/ipc/native-harness.ts', // shared vitest-only harness for native IPC suites
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unnecessary-condition': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/naming-convention': 'off',
      // 测试建表/迁移里大量“列已存在则忽略”的幂等 try/catch，空 catch 是有意的；
      // 仍保留对空函数/空代码块的检查。
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },

  // E2E 测试环境（Playwright: Node.js + browser globals）
  {
    files: ['apps/desktop/e2e/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      '@typescript-eslint/no-unnecessary-condition': 'off',
    },
  },

  // Prettier 兼容（关闭与 Prettier 冲突的规则）
  prettierConfig,
];
