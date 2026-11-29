---
name: milestone-implementation
description: 执行 Hairuibo AI Workstation 的 Mxx Milestone 开发任务、阶段开发任务、W1/W2/W3/W4 并行窗口分配任务及阶段补充开发任务。当用户要求执行 Mxx Milestone、阶段开发任务、W1/W2/W3/W4 窗口任务或阶段补充开发任务时使用此技能。
metadata:
  short-description: Milestone 与并行窗口开发任务执行
---

# Milestone Implementation Skill

用于执行 Hairuibo AI Workstation 项目的 Milestone 开发任务和并行窗口开发任务。

## 第一阶段：任务理解

1. 阅读当前用户开发指令，确认 Milestone 编号（如 M08）、窗口编号（W1/W2/W3/W4）、任务范围。
2. 读取 `.joycode/rules/` 下的所有项目规则文件。
3. 基于 Codebase 实际结构确认项目布局，不根据旧对话或常见架构猜测。
4. 明确本次任务的：
   - 目标 Milestone 和窗口
   - 允许修改的文件和模块范围
   - 禁止修改的范围
5. 如有 `.tmp/` 下与当前任务相关的准备报告或 diff 文件，先阅读作为参考。

## 第二阶段：修改前检查

1. 阅读任务涉及的所有现有源码、类型定义、测试文件和调用关系。
2. 检查是否已有可复用的实现，优先复用而非重写。
3. 检查与其他并行窗口（W1/W2/W3/W4）的潜在冲突：
   - 每个窗口只修改分配给自己的任务范围
   - 不主动修改其他窗口负责的模块
4. 如果必须跨越其他窗口职责范围才能完成任务，**停止扩大修改**，报告依赖和冲突。

## 第三阶段：实现

核心原则——最小必要修改：

- 采用完成任务所需的最简单实现
- 只修改必要文件，不进行无关重构
- 不提前实现未来 Milestone 功能
- 不新增用户未要求的功能、页面、字段、API 或抽象层
- 保持现有项目架构和代码风格（kebab-case 文件名、PascalCase 类名等，见 DEVELOPMENT_RULES.md）
- 如需预留未来接口，保持最小化，不得扩展为完整功能

需求优先级（冲突时按此顺序）：

1. 当前最新明确开发指令
2. 当前 Milestone / 补充开发指令
3. 已确认的项目规则与架构约束（ARCHITECTURE.md、DEVELOPMENT_RULES.md）
4. 现有代码实现
5. 更早版本的旧需求或旧实现

## 第四阶段：验证

1. 检查 `git diff`，确认修改范围与任务一致。
2. 运行与改动相关的测试。
3. 根据影响范围执行 typecheck、lint、build。
4. 必要时执行相关 E2E 测试。
5. 如果验证失败，继续定位、修复并重新验证。
6. **禁止**以下行为来获得通过：
   - 删除测试
   - 跳过检查
   - 弱化类型
   - 隐藏异常

## 第五阶段：完成报告

输出简洁的完成报告，包含：

```
## 完成报告

**完成内容**: [简述完成的功能]
**主要修改文件**: [文件列表]
**执行的验证**: [验证步骤]
**验证结果**: [通过/失败及详情]
**剩余风险**: [如有]
**跨窗口依赖**: [有/无，如有则说明]
```

## 桌面文件规则

严格遵守项目 Windows 桌面临时文件限制（`.joycode/rules/20-desktop-file-restriction.mdc`）：

- 禁止把 lint、test、build、debug、coverage、git diff 等临时产物写到桌面
- 开发临时文件写入项目内部：`logs/`、`temp/`、`artifacts/`、或系统临时目录
- 运行命令前确认输出不会重定向到桌面

## 关键参考文件

执行任务时应参考以下项目文件：

- `.joycode/rules/` — 项目规则（必须遵守）
- `ARCHITECTURE.md` — 架构基线
- `DEVELOPMENT_RULES.md` — 开发规约
- `docs/MASTER.txt` — 总开发任务书
- `.tmp/` — 当前任务的准备报告和 diff 参考
