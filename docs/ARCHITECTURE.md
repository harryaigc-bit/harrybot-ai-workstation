# 哈睿波特 AI 工作站 — 架构设计文档

> 本文档为项目最高级架构基线，所有版本（V1–V4）必须遵守。
> 违反本架构的 PR 将被拒绝。

---

## 1. 项目概览

| 属性     | 值                            |
| -------- | ----------------------------- |
| 产品名称 | 哈睿波特 AI 工作站            |
| 英文名称 | Hairuibo AI Workstation       |
| 仓库名称 | hairuibo-ai-workstation       |
| 技术栈   | Electron + React + TypeScript |
| 包管理   | pnpm (Monorepo)               |
| 构建工具 | electron-vite / Vite          |
| 状态管理 | Zustand                       |
| 数据库   | SQLite (better-sqlite3)       |

---

## 2. Monorepo 总体方向

> **注意**：以下 Monorepo 结构为 Milestone 01 的工程实现目标。
> Milestone 00 仅建立根级工程规范配置（tsconfig、ESLint、Prettier 等），
> 不包含 apps/ 和 packages/ 的实际代码实现。

```
hairuibo-ai-workstation/
├── apps/                          # 应用层
│   ├── main/                      # Electron 主进程
│   ├── renderer/                  # Electron 渲染进程 (React)
│   └── preload/                   # Electron Preload 脚本
├── packages/                      # 共享包
│   ├── domain/                    # 领域模型（实体、值对象、领域事件）
│   ├── shared-types/              # 跨进程共享类型（IPC 请求/响应）
│   ├── error-codes/               # 统一 Error Code 定义
│   ├── logger/                    # 统一日志
│   └── ...                        # V2+ 新增包
├── docs/
│   ├── ARCHITECTURE.md
│   └── DEVELOPMENT_RULES.md
├── tsconfig.base.json
├── eslint.config.mjs
├── .prettierrc
└── package.json
```

### 2.1 apps 与 packages 的职责边界

> **注意**：以下包结构为 Milestone 01 工程实现目标，Milestone 00 不包含实际包代码。

| 层级     | 目录            | 职责                                          | 依赖方向                                       |
| -------- | --------------- | --------------------------------------------- | ---------------------------------------------- |
| apps     | `apps/main`     | Electron 主进程：窗口管理、IPC 注册、系统 API | → packages/*                                   |
| apps     | `apps/renderer` | React UI：页面、组件、状态管理                | → packages/shared-types, @hairuibo/error-codes |
| apps     | `apps/preload`  | 安全桥接：暴露受限 API 到渲染进程             | → packages/shared-types                        |
| packages | `domain`        | 纯领域模型，零外部依赖                        | 无依赖                                         |
| packages | `shared-types`  | IPC 类型定义，零外部依赖                      | → @hairuibo/error-codes                        |
| packages | `error-codes`   | Error Code 枚举，零外部依赖                   | 无依赖                                         |
| packages | `logger`        | 日志接口与工具，零外部依赖                    | → @hairuibo/error-codes                        |

**核心原则**：

- `packages` 之间只允许单向依赖，禁止循环依赖
- `apps/renderer` 禁止直接依赖 `apps/main` 的任何代码
- `packages/domain` 是最底层包，不依赖任何其他包

---

## 3. 分层架构

```
┌─────────────────────────────────────────────────────┐
│                    UI Layer (React)                  │
│  Pages / Components / Hooks                         │
├─────────────────────────────────────────────────────┤
│                  State Layer (Zustand)               │
│  Stores / Selectors / Actions                       │
├─────────────────────────────────────────────────────┤
│                  IPC Layer (Preload Bridge)          │
│  Typed IPC Channels / Request-Response              │
├─────────────────────────────────────────────────────┤
│                Service Layer (Main Process)          │
│  Business Logic / Orchestration                     │
├─────────────────────────────────────────────────────┤
│              Repository Layer (Main Process)         │
│  Data Access / Query / Transaction                  │
├─────────────────────────────────────────────────────┤
│                Domain Layer (Pure)                   │
│  Entities / Value Objects / Domain Events           │
└─────────────────────────────────────────────────────┘
```

### 3.1 Domain / Repository / Service / IPC / State / UI 分层原则

1. **Domain Layer**：纯 TypeScript 类型和接口，零副作用，不依赖任何框架
2. **Repository Layer**：封装数据访问（SQLite），实现 Domain 定义的接口
3. **Service Layer**：业务逻辑编排，调用 Repository，处理事务
4. **IPC Layer**：类型安全的进程间通信，所有通信通过 `@hairuibo/shared-types` 定义
5. **State Layer**：Renderer 端状态管理，通过 IPC 与 Main 通信
6. **UI Layer**：纯展示 + 交互，只与 State Layer 交互

---

## 4. 核心约束（红线）

以下约束在所有版本中必须严格遵守，违反即为 Bug：

### 4.1 Renderer 禁止直接访问 Node/fs

- Renderer 进程不得使用 `require('fs')`、`require('path')`、`require('child_process')` 等 Node.js API
- 所有文件系统操作必须通过 IPC 调用 Main 进程的 Service
- Preload 脚本仅暴露白名单 API

### 4.2 UI 禁止直接访问数据库

- UI 组件不得直接导入或调用 `better-sqlite3`
- 数据访问必须通过 State → IPC → Service → Repository 链路
- Repository 接口在 Domain 层定义，实现在 Main 进程

### 4.3 UI 禁止直接调用具体 AI Provider

- UI 不得直接 `fetch` OpenAI / Anthropic / 其他 AI API
- AI 调用必须通过 Service 层的 AI Provider 抽象
- Provider 切换对 UI 完全透明

### 4.4 UI 禁止直接修改 ComfyUI JSON

- ComfyUI 工作流 JSON 的生成和修改由 Engine 层负责
- UI 只能通过 Engine 提供的抽象接口操作工作流
- UI 不得直接 `JSON.parse` / `JSON.stringify` ComfyUI 节点数据

### 4.5 跨模块统一通过 ID 建立关系

- 所有领域实体必须使用 UUID 作为唯一标识
- 模块之间通过 ID 建立关联，禁止在实体中嵌入其他实体的完整数据
- 实体 ID 值本身不包含类型前缀：`id = UUID`（如 `550e8400-e29b-41d4-a716-446655440000`）
- 关系字段使用领域名称命名：`characterId`、`sceneId`、`shotId`、`assetId`、`workflowId`、`promptId`
- 禁止设计成 `chr_<uuid>`、`shot_<uuid>` 等带前缀的 ID 格式
- 除非 MASTER 后续明确修改此规范，否则严格遵守纯 UUID 方案

### 4.6 Engine 与 UI 解耦原则

- Engine（AI 调用、ComfyUI 编排、数据处理）与 UI 完全解耦
- Engine 通过事件/回调通知 UI 状态变化
- UI 不持有 Engine 的内部状态引用

---

## 5. 版本演进策略

### 5.1 V1 必须为 V2/V3/V4 保留扩展能力

| 版本 | 核心功能                          | 扩展预留                                                |
| ---- | --------------------------------- | ------------------------------------------------------- |
| V1   | 角色库 + 提示词 + 作品集 + 写作台 | AI Provider 接口预留、数据库 Migration 框架、IPC 扩展点 |
| V2   | + AI Provider 集成                | Provider 注册机制、多模型切换                           |
| V3   | + ComfyUI 工作流                  | Engine 抽象层、节点注册机制                             |
| V4   | + 高级功能                        | 插件系统、自定义工作流                                  |

### 5.2 扩展点设计原则

1. **接口优先**：所有扩展点通过 TypeScript interface 定义
2. **注册机制**：新功能通过注册而非修改已有代码加入
3. **配置驱动**：功能开关通过配置控制，不通过代码删除
4. **数据兼容**：数据库 Migration 必须向前兼容

---

## 6. IPC 通信架构

```
Renderer                          Main
   │                               │
   │─── IPC Request (typed) ──────>│
   │                               │── Service.process()
   │                               │── Repository.query()
   │<── IPC Response (typed) ─────│
   │                               │
   │<── IPC Event (push) ─────────│  (状态变更通知)
```

### 6.1 IPC Channel 命名规范

- 格式：`hairuibo:<domain>:<action>`
- 示例：`hairuibo:character:list`、`hairuibo:prompt:create`
- 所有 Channel 定义在 `@hairuibo/shared-types` 中

### 6.2 IPC 安全约束

- Preload 只暴露 `window.hairuiboAPI` 命名空间
- 每个 IPC Channel 必须有对应的 TypeScript 类型定义
- 禁止使用 `ipcRenderer.sendSync`

---

## 7. 数据库架构原则

- 使用 SQLite（better-sqlite3），文件存储在用户数据目录
- 表名使用 `t_<domain>` 格式，使用完整领域名称，例如 `t_character`、`t_prompt`、`t_scene`、`t_shot`
- 列名使用 `snake_case`
- 所有表必须有 `id`（TEXT PRIMARY KEY）、`created_at`、`updated_at`
- 外键使用 ID 引用，不使用自增整数
- Migration 使用版本号管理，不可修改已执行的 Migration

---

## 8. 构建与发布

- 开发模式：`pnpm dev`（electron-vite dev server + HMR）
- 构建：`pnpm build`（TypeScript 编译 + Vite 打包 + Electron 打包）
- 发布：`pnpm release`（自动版本号 + 打包 + 签名）
- CI/CD：GitHub Actions（后续配置）
