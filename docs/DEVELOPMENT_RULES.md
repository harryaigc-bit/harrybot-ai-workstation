# 哈睿波特 AI 工作站 — 开发规约

> 本文档为项目开发规约基线，所有贡献者必须遵守。
> 违反规约的 PR 将被打回修改。

---

## 1. 代码命名

### 1.1 通用规则

| 类型     | 风格                          | 示例                                                         |
| -------- | ----------------------------- | ------------------------------------------------------------ |
| 文件名   | kebab-case                    | `character-service.ts`                                       |
| 目录名   | kebab-case                    | `character-service/`                                         |
| 类名     | PascalCase                    | `CharacterService`                                           |
| 接口名   | PascalCase                    | `ICharacterRepository`（禁止 I 前缀）→ `CharacterRepository` |
| 类型别名 | PascalCase                    | `CharacterId`                                                |
| 枚举名   | PascalCase                    | `AiProviderType`                                             |
| 枚举成员 | UPPER_CASE                    | `OPENAI`                                                     |
| 函数名   | camelCase                     | `createCharacter()`                                          |
| 方法名   | camelCase                     | `findById()`                                                 |
| 变量名   | camelCase                     | `characterList`                                              |
| 常量名   | UPPER_CASE                    | `MAX_RETRY_COUNT`                                            |
| 布尔变量 | camelCase + is/has/can/should | `isActive`, `hasPermission`                                  |
| 类型参数 | PascalCase + T 前缀           | `TEntity`, `TResult`                                         |
| 事件名   | camelCase                     | `onCharacterCreated`                                         |
| 私有成员 | camelCase（禁止 _ 前缀）      | `internalState`                                              |

### 1.2 Domain 命名

MASTER 锁定的完整 Domain 名称（共 18 个）：

| Domain | 英文标识    | IPC 前缀                |
| ------ | ----------- | ----------------------- |
| 项目   | Project     | `hairuibo:project:`     |
| 故事   | Story       | `hairuibo:story:`       |
| 剧本   | Screenplay  | `hairuibo:screenplay:`  |
| 角色   | Character   | `hairuibo:character:`   |
| 资产   | Asset       | `hairuibo:asset:`       |
| 场景   | Location    | `hairuibo:location:`    |
| 场面   | Scene       | `hairuibo:scene:`       |
| 镜头   | Shot        | `hairuibo:shot:`        |
| 片段   | Segment     | `hairuibo:segment:`     |
| 提示词 | Prompt      | `hairuibo:prompt:`      |
| 工作流 | Workflow    | `hairuibo:workflow:`    |
| 生成   | Generation  | `hairuibo:generation:`  |
| 提供商 | Provider    | `hairuibo:provider:`    |
| 计费   | Billing     | `hairuibo:billing:`     |
| 权益   | Entitlement | `hairuibo:entitlement:` |
| 同步   | Sync        | `hairuibo:sync:`        |
| 市场   | Marketplace | `hairuibo:marketplace:` |
| 代理   | Agent       | `hairuibo:agent:`       |

**实体 ID 规范**：

- 所有实体 ID 使用纯 UUID：`id = UUID`
- 关系字段使用领域名称：`characterId`、`sceneId`、`shotId`、`assetId`、`workflowId`、`promptId`
- 禁止在 ID 值中加入类型前缀（如 `chr_<uuid>`、`shot_<uuid>`）

**Short Module Code 与 Domain Name 的关系**：

> ⚠️ **Short Module Code != Domain Name**
>
> Error Code 和 Log Module 中使用的短码（如 `APP`、`DB`、`AI`、`CFY`、`CHR`、`PRM` 等）
> 仅用于 Error Code 编码（`HAIRUIBO_<MODULE>_<SEV>_<SEQ>`）和日志模块标识，
> **不得**替代正式 Domain 名称用于实体 ID、IPC Channel、数据库表名等场景。
>
> Error Code 模块短码和 Log Module 短码见第 5 节和第 6 节。

### 1.3 禁止的命名

- 禁止使用拼音命名
- 禁止使用单字母变量（循环变量 `i/j/k` 除外）
- 禁止使用 `data`、`info`、`item` 等无意义名称
- 禁止使用 `temp`、`tmp`、`foo`、`bar` 等占位名称
- 禁止在接口名前加 `I` 前缀（如 `ICharacterService` → `CharacterService`）

---

## 2. 文件命名

| 文件类型        | 命名风格         | 示例                        |
| --------------- | ---------------- | --------------------------- |
| TypeScript 模块 | kebab-case.ts    | `character-repository.ts`   |
| React 组件      | PascalCase.tsx   | `CharacterCard.tsx`         |
| React Hook      | use-camelCase.ts | `useCharacterList.ts`       |
| 测试文件        | *.spec.ts        | `character-service.spec.ts` |
| 类型文件        | *.types.ts       | `character.types.ts`        |
| 常量文件        | *.constants.ts   | `error-codes.constants.ts`  |
| 工具函数        | *.utils.ts       | `date.utils.ts`             |
| 配置文件        | *.config.ts      | `database.config.ts`        |

### 2.1 文件组织

- 每个文件只导出一个主类型/类/函数（辅助类型可一同导出）
- 文件行数不超过 300 行，超出则拆分
- 禁止在一个文件中定义多个不相关的类/函数

---

## 3. TypeScript 规则

### 3.1 严格模式

- `strict: true` 必须开启
- `noUnusedLocals: true` — 禁止未使用的局部变量
- `noUnusedParameters: true` — 禁止未使用的参数（可用 `_` 前缀忽略）
- `noImplicitOverride: true` — 重写方法必须标记 `override`
- `noUncheckedIndexedAccess: true` — 索引访问返回 `T | undefined`

### 3.2 类型安全

- 禁止使用 `any`（ESLint 会报错）
- 禁止使用 `as` 类型断言，优先使用类型守卫
- 禁止使用 `@ts-ignore` 或 `@ts-nocheck`
- 优先使用 `interface` 而非 `type`（联合类型和交叉类型除外）
- 泛型参数必须有约束：`T extends Entity` 而非裸 `T`

### 3.3 空值处理

- 必须处理 `null` 和 `undefined`
- 使用可选链 `?.` 和空值合并 `??`
- 函数返回值可能为空时必须标注 `| null`

---

## 4. Import 规则

### 4.1 Import 顺序

```typescript
// 1. Node.js 内置模块
import { readFile } from 'node:fs/promises';

// 2. 外部依赖
import { z } from 'zod';
import React from 'react';

// 3. 内部包（@hairuibo 别名）
import { CharacterId } from '@hairuibo/domain';
import { HairuiboErrorCode } from '@hairuibo/error-codes';

// 4. 相对路径
import { CharacterCard } from './components/CharacterCard';
import { formatCharacterName } from './utils';
```

### 4.2 Import 约束

- 禁止使用 `import * as`（命名空间导入），除非用于类型定义文件
- 禁止循环依赖（ESLint plugin 会检测）
- Renderer 进程禁止导入 Node.js 内置模块
- Preload 脚本禁止导入第三方 npm 包（仅允许 Electron 和 @hairuibo/shared-types）
- 禁止使用 `require()`，统一使用 `import`

---

## 5. 错误处理

### 5.1 Error Code 规范

所有错误必须关联 Error Code，定义在 `@hairuibo/error-codes` 包中。

格式：`HAIRUIBO_<模块>_<严重级别>_<序号>`

> ⚠️ **Short Module Code != Domain Name**
> 以下模块短码仅用于 Error Code 编码，不得替代正式 Domain 名称。

| 模块短码 | 对应领域    | 说明           |
| -------- | ----------- | -------------- |
| APP      | 应用基础    | 启动、生命周期 |
| ELC      | Electron    | 主进程、IPC    |
| RND      | 渲染进程    | UI             |
| DB       | 数据库      | 存储、查询     |
| AI       | AI Provider | 模型调用       |
| CFY      | ComfyUI     | 工作流         |
| CHR      | Character   | 角色           |
| PRM      | Prompt      | 提示词         |
| WKS      | Work        | 作品集         |
| WRT      | Writer      | 写作台         |
| CFG      | Config      | 配置、设置     |
| SYS      | System      | OS、文件系统   |

严重级别：

| 级别 | 含义                  |
| ---- | --------------------- |
| E    | Error（不可恢复错误） |
| W    | Warning（可恢复警告） |
| I    | Info（信息性提示）    |

序号：4 位数字，从 0001 开始。

```typescript
// 正确
throw new HairuiboError('HAIRUIBO_DB_E_0001', '数据库连接失败', { host, port });

// 错误 — 禁止裸 throw
throw new Error('Something went wrong');
```

### 5.2 错误处理原则

- Service 层捕获底层异常并转换为业务异常
- Repository 层捕获数据库异常并包装为 `HAIRUIBO_DB_*` 错误
- IPC 层捕获异常并返回标准错误响应
- UI 层通过 Error Boundary 和全局错误处理展示用户友好消息
- 禁止空 `catch` 块
- 禁止 `catch` 后只 `console.log`，必须记录日志或重新抛出

### 5.3 自定义 Error 类

```typescript
class HairuiboError extends Error {
  constructor(
    public readonly code: HairuiboErrorCode,
    message: string,
    public readonly context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HairuiboError';
  }
}
```

---

## 6. 日志

### 6.1 日志规范

- 禁止使用 `console.log`，必须通过 `@hairuibo/logger` 的 `ILogger` 接口
- 生产环境最低级别为 `info`
- 开发环境可使用 `debug` 和 `trace`
- Error 级别日志必须关联 Error Code
- 日志必须包含模块标识（`LogModule`）

> ⚠️ **Short Module Code != Domain Name**
> 以下日志模块短码仅用于日志标识，不得替代正式 Domain 名称。

| LogModule 短码 | 对应领域    | 说明           |
| -------------- | ----------- | -------------- |
| APP            | 应用基础    | 启动、生命周期 |
| MAIN           | Electron    | 主进程         |
| RND            | 渲染进程    | UI             |
| IPC            | IPC         | 进程间通信     |
| DB             | 数据库      | 存储、查询     |
| AI             | AI Provider | 模型调用       |
| CFY            | ComfyUI     | 工作流         |
| CHR            | Character   | 角色           |
| PRM            | Prompt      | 提示词         |
| WKS            | Work        | 作品集         |
| WRT            | Writer      | 写作台         |
| CFG            | Config      | 配置、设置     |
| SYS            | System      | OS、文件系统   |

### 6.2 日志格式

```
[时间戳] [级别] [模块] [ErrorCode] 消息 {上下文}
```

示例：

```
[2026-09-09T00:00:00.000Z] [error] [DB] [HAIRUIBO_DB_E_0001] 数据库连接失败 {"host":"localhost","port":5432}
```

### 6.3 敏感信息

- 禁止在日志中输出 API Key、密码、Token
- 使用 `sanitizeContext()` 工具函数脱敏
- 日志文件不得上传至外部服务

---

## 7. 环境变量

### 7.1 命名规范

格式：`HAIRUIBO_<模块>_<名称>`

| 模块     | 前缀                 | 示例                               |
| -------- | -------------------- | ---------------------------------- |
| 应用基础 | `HAIRUIBO_APP_`      | `HAIRUIBO_APP_ENV`                 |
| Electron | `HAIRUIBO_ELECTRON_` | `HAIRUIBO_ELECTRON_DEV_SERVER_URL` |
| 数据库   | `HAIRUIBO_DB_`       | `HAIRUIBO_DB_PATH`                 |
| AI       | `HAIRUIBO_AI_`       | `HAIRUIBO_AI_OPENAI_API_KEY`       |
| ComfyUI  | `HAIRUIBO_COMFYUI_`  | `HAIRUIBO_COMFYUI_HOST`            |
| 日志     | `HAIRUIBO_LOG_`      | `HAIRUIBO_LOG_LEVEL`               |

### 7.2 管理规则

- 所有环境变量必须在 `.env.example` 中声明
- `.env` 和 `.env.local` 不得提交到 Git
- 环境变量通过 `process.env` 在 Main 进程读取
- Renderer 进程通过 IPC 获取必要配置，禁止直接读取 `process.env`
- 敏感环境变量（API Key 等）不得在 IPC 通信中传递完整值

---

## 8. Git

### 8.1 分支规范

| 分支类型   | 命名格式                     | 示例                         |
| ---------- | ---------------------------- | ---------------------------- |
| 主分支     | `main`                       | —                            |
| 开发分支   | `develop`                    | —                            |
| 功能分支   | `feature/<milestone>-<desc>` | `feature/m01-character-list` |
| 修复分支   | `fix/<desc>`                 | `fix/db-connection-timeout`  |
| 发布分支   | `release/v<version>`         | `release/v1.0.0`             |
| 热修复分支 | `hotfix/v<version>-<desc>`   | `hotfix/v1.0.1-crash-fix`    |

### 8.2 分支流程

```
main ──────────────────────────────────────
  │                                        │
  └── develop ─────────────────────────────┤
       │                                   │
       ├── feature/m01-character-list ─────┤
       ├── feature/m01-prompt-editor ──────┤
       └── release/v1.0.0 ────────────────┘
```

- `main` 分支始终可部署
- `develop` 分支为开发集成分支
- 功能分支从 `develop` 创建，完成后合并回 `develop`
- 发布分支从 `develop` 创建，测试通过后合并到 `main` 和 `develop`

### 8.3 保护规则

- `main` 分支禁止 force push
- `main` 分支禁止直接提交，必须通过 PR
- PR 必须通过 CI 检查和至少一人审核

---

## 9. Commit

### 9.1 Commit Message 格式

```
<type>(<scope>): <subject>

<body>

<footer>
```

### 9.2 Type 列表

| Type     | 说明                           |
| -------- | ------------------------------ |
| feat     | 新功能                         |
| fix      | Bug 修复                       |
| docs     | 文档变更                       |
| style    | 代码格式（不影响逻辑）         |
| refactor | 重构（不增加功能，不修复 Bug） |
| perf     | 性能优化                       |
| test     | 测试相关                       |
| chore    | 构建/工具变更                  |
| ci       | CI 配置变更                    |
| revert   | 回退提交                       |

### 9.3 Scope 列表

| Scope    | 说明            |
| -------- | --------------- |
| main     | Electron 主进程 |
| renderer | 渲染进程        |
| preload  | Preload 脚本    |
| domain   | 领域模型        |
| ipc      | IPC 通信        |
| db       | 数据库          |
| ai       | AI Provider     |
| comfyui  | ComfyUI         |
| config   | 配置            |
| logger   | 日志            |
| error    | 错误码          |
| types    | 类型定义        |

### 9.4 示例

```
feat(domain): add Character entity and CharacterId value object

- Define Character entity with required fields
- Add CharacterId branded type for type-safe ID handling
- Add CharacterRepository interface

Refs: #HAIRUIBO-101
```

### 9.5 约束

- Subject 不超过 50 字符
- Body 每行不超过 72 字符
- 禁止使用 `--no-verify` 跳过 hooks
- 一个 Commit 只做一件事

---

## 10. Migration

### 10.1 数据库 Migration

- Migration 文件命名：`<序号>_<描述>.sql`，例如 `001_create_character_table.sql`
- 序号从 001 开始，不可跳跃
- 已执行的 Migration 禁止修改
- 每个 Migration 必须包含 `UP` 和 `DOWN`（回滚）脚本
- Migration 必须幂等（可重复执行不报错）

### 10.2 代码 Migration

- 废弃 API 使用 `@deprecated` JSDoc 标记
- 废弃 API 至少保留一个版本周期
- Breaking Change 必须在 Commit Message 的 Footer 中标注

---

## 11. 测试

### 11.1 测试策略

| 层级       | 测试类型   | 覆盖目标           |
| ---------- | ---------- | ------------------ |
| Domain     | 单元测试   | 实体、值对象、规则 |
| Repository | 集成测试   | 数据库 CRUD        |
| Service    | 单元测试   | 业务逻辑           |
| IPC        | 集成测试   | 请求/响应类型      |
| UI         | 组件测试   | 渲染、交互         |
| E2E        | 端到端测试 | 关键用户流程       |

### 11.2 测试规则

- 测试文件与源文件同目录，命名为 `*.spec.ts` 或 `*.spec.tsx`
- Domain 层测试覆盖率达到 90% 以上
- Service 层测试覆盖率达到 80% 以上
- 禁止测试私有方法（通过公共接口测试）
- 禁止测试实现细节（测试行为而非实现）

### 11.3 测试工具

- 单元测试：Vitest
- 组件测试：React Testing Library
- E2E 测试：Playwright（后续引入）
- Mock 工具：Vitest 内置

---

## 12. 禁止事项

以下行为在本项目中严格禁止：

1. **禁止** Renderer 进程直接使用 Node.js API（fs、path、child_process 等）
2. **禁止** UI 直接访问数据库（better-sqlite3）
3. **禁止** UI 直接调用 AI Provider API
4. **禁止** UI 直接修改 ComfyUI JSON
5. **禁止** 在实体中嵌入其他实体的完整数据（使用 ID 引用）
6. **禁止** 使用 `any` 类型
7. **禁止** 使用 `@ts-ignore` 或 `@ts-nocheck`
8. **禁止** 使用 `console.log`（使用 Logger）
9. **禁止** 在日志中输出敏感信息
10. **禁止** 空的 `catch` 块
11. **禁止** 循环依赖
12. **禁止** 修改已执行的数据库 Migration
13. **禁止** force push 到 `main` 分支
14. **禁止** 直接提交到 `main` 分支
15. **禁止** 提交 `.env` 或 `.env.local` 文件
16. **禁止** 在 Preload 中导入第三方 npm 包
17. **禁止** 使用 `ipcRenderer.sendSync`
18. **禁止** 在接口名前加 `I` 前缀

---

## 13. Milestone 开发与验收流程

### 13.1 开发流程

1. 从 `develop` 创建功能分支：`feature/m<XX>-<desc>`
2. 按照本规约编写代码
3. 编写并通过测试
4. 提交 PR 到 `develop`
5. CI 检查通过（lint、typecheck、test）
6. 至少一人 Code Review
7. 合并到 `develop`

### 13.2 Milestone 验收流程

1. Milestone 所有功能分支合并到 `develop`
2. 从 `develop` 创建 `release/v<version>` 分支
3. 执行完整测试套件
4. 验收检查清单：
   - [ ] TypeScript 配置检查通过
   - [ ] ESLint 检查通过
   - [ ] Prettier 格式检查通过
   - [ ] 所有测试通过
   - [ ] 架构约束未被违反
   - [ ] 无 `any` 类型
   - [ ] 无 `console.log`
   - [ ] 无循环依赖
5. 验收通过后合并到 `main`
6. 打 Tag 并发布

### 13.3 Milestone 00 特殊说明

Milestone 00 为基础建设阶段，不包含业务功能。验收标准：

- [x] Git Repository 已初始化
- [x] 产品名称、英文名称、仓库名称已统一
- [x] 技术栈已锁定
- [x] Domain 命名规范已建立
- [x] TypeScript 配置已建立
- [x] ESLint 配置已建立
- [x] Prettier 配置已建立
- [x] tsconfig 基础规范已建立
- [x] Git 分支规范已建立
- [x] Commit 规范已建立
- [x] 环境变量规范已建立
- [x] Error Code 规范已建立
- [x] 日志规范已建立
- [x] `docs/DEVELOPMENT_RULES.md` 已建立
- [x] `docs/ARCHITECTURE.md` 已建立
