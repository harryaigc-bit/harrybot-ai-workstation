# M14 — 删除作品 / 合集：级联删除确认（替换「暂时不能删除」）

日期：2026-11-09 · 分支 `integration/m14`

## 改了什么

- **不再有任何拒绝。** 作品（以及它的合集）永远可以删除；作品里有内容只会让确认框的警告变长。
- **后端（一个事务）**：`WorkLinkService.deleteWork` 删除
  - 写作台：Story（幕 / 集、场景）；
  - 作品集：该作品的全部制作内容（时间线、节点、段、提示词 / 角色绑定、镜头、生成段、执行包、结果，含已归档的历史），
    以及它在侧表里的行：`t_portfolio_character_snapshot`、`t_portfolio_director_revision`、`t_portfolio_generation_plan`、
    `t_portfolio_draft`、`t_execution_task`（连同 transition / result，retry 链先断开）；
  - 角色库：同名合集及其全部角色（`CharacterService.deleteCollection(..., force = true)`，角色的关联表由外键级联）；
  - 数据库：`t_work_entry` 的全部条目；`t_work_link`。
  - 事务末尾读回确认：四处都已不存在；任何一步失败整体回滚。
- `PortfolioProductionService.removeWork`（带「有内容就拒绝」的守卫）改为 `purgeWork`；仓库层新增 `discardHistory` 选项，
  只有 `purgeWork` 使用它（归档规则对其它所有写入不变）。
- **契约**：`WorkDeleteAssessmentDto` 去掉 `blockers`。`WORK_DELETE_BLOCKED` 只剩「没有确认影响范围（`acknowledgeImpact` 不为 true）」这一个用途。
- **界面**：作品行右键「删除作品…」在写作台 / 角色库 / 作品集 / 数据库四处是同一个对话框（`work-menu.tsx`）：
  标题 `确认删除作品「…」？`，列出包含的内容及数量，按钮 `取消` / 红色 `确认删除`。
  角色库里未绑定作品的合集「删除合集」同样改为确认框（`确认删除合集「…」？`，列出角色数，传 `force: true`）。

## 验证

- 包测试 `packages/portfolio-production`：100 / 100 通过（新增：带角色 + 制作内容 + 数据库条目的作品整体删除、另一部作品原样保留；
  完整制作链 导演修订 → 镜头 → 提示词绑定 → 生成段 → 执行包 + 执行任务 / retry / transition / 草稿 的整体删除）。
- 桌面端 native：`pre-m14-g11-work-link`（含 IPC 级的带内容作品删除）、`story-structure-sync`、`m14-work-entry`、`handlers`、`preload` 通过。
- 渲染层：除 `facs/ui-contract/workspace.test.ts`（需要 Node 原生模块 ABI 的 FACS 测试，与本改动无关，在纯 Node 下无法加载 better-sqlite3）外，1852 通过。
- **真机（Electron，隔离的 user-data）**：在写作台、角色库、作品集、数据库四个模块各自对一部「2 个角色 + 1 时间线 / 3 节点 / 2 段 + 1 条数据库条目」的作品右键删除：
  对话框列出全部内容、按钮为 `取消` / `确认删除`；`取消` 后 SQLite 计数不变；`确认删除` 后
  `t_story / t_work_link / t_character_collection / t_character / t_work_entry / 制作状态` 全部回到删除前的基线，另一部作品完整保留。
  截图：`cascade-delete-20261109/`。

## 没有做的（如实说明）

- 生成结果引用的**资产库文件**（`t_asset` 及磁盘上的文件）不随作品删除：资产库是项目级、可被多处引用，需要它自己的删除流程；
  作品删除后这些资产不再被任何作品引用。
- 提示词库里被该作品绑定过的提示词属于提示词模块，保留。
- 如果删除时有正在运行的生成任务，任务记录随作品删除，但已经发出的外部生成请求不会被取消。
