# 剧本转提示词：精简弹窗与 Codex 规划接入

日期：2026-11-21。源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`，基线 commit `fc816c2`。本次改动尚未提交，未推送、合并或打标签。桌面安装版已更新并打开为 **0.1.46**。以下为 Codex 自测结果，内容效果仍待用户目视验收。

## 需求与行为

- 专注模式已经确定作品，弹窗移除作品名称和剧本下拉行。自动读取当前作品的 ACTIVE 主剧本；没有主剧本时使用该作品内可用文档。只保留场次选择、正文预览和操作按钮，不增加解释性 UI 文案。
- 剧本入口优先使用本机已登录的 Codex，调用现有 Director Core 2.1.1 的模型适配器接口。剧本提取、知识规则、方案校验、H3 编译和版本保存仍由现有链路负责。
- 无需单独填写规划 API。原付费 API 通道、凭据与设置保留；API 状态指示仍只表示真实 API 配置，不将 Codex 标为已配置 API。
- 使用与悬浮助手相同的 CLI 解析及登录环境。优先使用助手最后提交过的可用模型，否则使用账号默认模型。未发送的助手下拉选择不会冒充已提交模型配置。
- 每个阶段开启独立 ephemeral 会话，不把规划消息加入悬浮助手聊天。关闭规划进程的 shell、MCP/apps、图片生成和网页搜索；取消、项目切换、失败与结束时清理进程。不自动重放可能已经执行的模型任务。单阶段上限 600 秒。
- 遵守用户要求，本次没有调用 Antigravity，也未宣称已验证其规划接入。

## 实际发现与修订

第一次真实 UI 调用成功返回，语义理解阶段用时 **82 秒、4,929 字符**，随后被 Core 拒绝为 `SCHEMA_FAILURE`，未产生新结果。

独立复现并捕获模型响应后，使用同一版本已展开的 INT01 校验器作离线诊断，得到四个悬空引用：`PE-CM-02:userPremises.P2.characterId` 至 `P5.characterId`。模型引用了 `scene` 和剧本中的人物，却没有在 `characterContexts` 声明这些编号。该离线诊断未引入生产路径中的私有导入。

在宿主已有的 PRIMARY 指导中补充引用完整性约束：每个 premise/evidence 的角色编号必须先声明；场景条目与虚构人物条目明确区分；不将人物情绪挂在非人物条目上。没有替模型补写分类结果，没有跳过或修改封存内核的校验。

同时按 Codex `model/list` 真实返回的模型能力发送默认 reasoning effort，避免继承与规划任务不符的 CLI 隐式配置。

## 修订文件

- `apps/desktop/src/renderer/prompt-workspace/ScriptPromptEntry.tsx`：自动主剧本、移除重复行、优先选择原生 Codex。
- 同目录 `PromptU3.tsx`、`prompt-design.css`、`ControlBar.tsx`、`PromptPage.test.tsx`：移除不再需要的属性/样式，API 指示与无 API 生成回归。
- `apps/desktop/src/shared/prompt-planning.ts`：保留原生传输 UUID，不伪造 API 数据库记录。
- `apps/desktop/src/main/agent/codex-planning.ts`、`codex-planning.test.ts`：独立规划适配器、账号验证、阶段响应、取消、超时及错误脱敏。
- 同目录 `codex-model-preference.ts`、`codex-runtime.ts`、`codex-rpc.ts`：复用助手已提交模型与 CLI 启动逻辑，规划进程的工具限制。
- `apps/desktop/src/main/ipc/prompt-model-profiles.ts`、`prompt-workspace-dependencies.ts`、`prompt-workspace-service.ts`：登记原生规划选项、分发适配器并清理资源。
- `packages/prompt-engine/src/index.ts`、`semantic-envelope-guidance.ts`：公开复用宿主指导函数并补充 PE-CM-02/04 合同。封存 Core 与 `node_modules` 未修改。
- 根目录和 desktop 的 `package.json`：0.1.46。

上述部分文件在本任务开始前已有未提交改动，未回滚或提交其他人的工作。

## 验证数据

真实 UI 测试使用独立 profile 与项目数据库副本，明确清空该副本的规划 API 设置。没有改动实时 profile 的模型配置，没有用假服务器代替本次 Codex 验证。

| 检查 | 结果 |
| --- | --- |
| 当前作品场次 | 24 个有效场次可选择；重复作品/剧本行不存在 |
| 实际输入 | 《长街灯火：栖霞里19号》第一场，1,693 字符 |
| 测试配置 | 电影台、quick、economy、中文、H3、智能分段关闭、显式目标 10 秒 |
| 第一次 Codex 调用 | 理解创作需求：44 秒、4,845 字符，通过 Core PRIMARY 校验 |
| 第二次 Codex 调用 | 生成提示词方案：49 秒、4,117 字符 |
| 最终日志 | “导演规划完成：共 1 个片段，计划总时长 10 秒”；“全部完成：提示词已生成” |
| 整体观测 | 约 130 秒，含内核初始化和 UI 轮询；最终提示词 610 字符 |
| 保存恢复 | 副本历史从既有 1 版增加至 2 版，刷新后输出一致，原剧本 blocks 完全不变 |

这是显式 **10 秒测试片段**，不能视为该场标注的 8 分钟内容已完整改编。所有模式和长篇分段的真实 Codex 质量未在本次穷举。

自动检查共 **323 项通过**：提示词/助手 renderer 与 agent 相关 139 项（其中 renderer 120 项）、Main 边界/服务 45 项、prompt-engine 139 项。desktop 与 prompt-engine 类型检查通过，改动文件 lint 无错误。Main/renderer 构建、知识包 READY 和封存 Core 包装校验通过。

初次误用普通 Node 跑 native engine 套件出现 SQLite ABI 137/130 不匹配；未重装依赖，改用项目 Electron ABI 后 139 项全部通过。构建保留原有大 chunk、世界地图循环导出、重复 testTimeout 等警告，本次未扩大范围修改。

安装包：`C:\Users\MECHREVO\Desktop\hairuibo-release\Hairuibo-AI-Workstation-Setup-0.1.46.exe`。安装器退出成功，389 个 dist 文件与 staging 的 SHA-256 一致。安装后确认 0.1.46、可见主窗口、原生 Codex 可用、专注入口与 24 场预览正常，无隔离测试作品/API 混入。

升级前备份：`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-codex-director\before-7e07730a-52a8-4783-b7b5-396cf6b7cd95.db`。升级前后实时数据库的 173 条剧本块、1 个剧本文档及 1 条作品集制作记录逐行一致。

## 尚待用户检查与内容限制

1. 已打开安装版。提示词页开启专注并选择作品，点击“剧本转提示词”，确认只显示场次和预览。
2. 选择一场并生成，不配置规划 API；日志应显示 Codex 阶段以及导演规划、编译完成。
3. 检查最终提示词、八维与情绪内容，再检查保存与版本切换。

本次还发现原有 Core 剧本解析会把形如 `【升降镜头】从一楼天井缓缓升向二楼木质回廊` 的摄影说明识别为角色，生成结果也可能携带该错误主体。**这一内容解析问题尚未处理，不能因链路完成就宣称改编内容已经准确。** 后续应独立修订宿主对原生剧本块的语义投影或升级公共 Parser，同时保留源文本与场次归属，禁止绕过内核校验。

本地证据在 `.tmp/m14/codex-director-real-result.json`、`codex-director-real-run.log`、`codex-director-modal.png`、`codex-director-generated.png`、`codex-director-installed-result.json` 和对应测试日志中。没有将登录凭据或令牌写入报告、日志或提交。

## 后续入口修订：0.1.47

用户随后明确要求一级分为 API / CLI，CLI 下选择 Codex / Antigravity。原“调用 API”按钮现在统一称为“生成来源”。CLI 选项使用蓝色高亮显示当前选择；CLI 页面只有“完成”操作，不展示 API 表单或解释性文案。API 页面继续使用原有表单和凭据通道。

新增 `PlanningSourceDialog.tsx`，扩展共享 `PromptApiDialog.tsx`；`promptWorkspaceStore.ts` 按项目记住设备上的来源选择。普通生成和剧本弹窗均使用这个选择，移除上一版剧本弹窗强制优先 Codex 的行为。CLI 未安装时禁用对应选项并在生成前报告不可用，不静默换到另一个来源。

新增 `main/agent/antigravity-planning.ts` 及模拟 ACP 测试：复用官方 agy 的本机登录；每阶段创建独立 session，不连接工作站 MCP 工具，不复用现有助手会话；过滤思考通知和其他 session 的内容；拒绝额外权限请求；取消、异常、结束时清理连接，单阶段等待上限 600 秒。使用独立的 CLI app-data 命名空间，登录沿用共享系统凭据库。当前使用 Antigravity 新 session 的默认模型。

本次 **没有实际启动或请求 Antigravity 服务**，因为用户此前要求暂停使用已到期账号。不能把模拟 ACP 通过视为账号会员、真实模型或真实出稿验证通过。

自动验证：146 项相关 renderer/agent 测试、45 项 Main 测试通过，共 191 项；最后按钮高亮调整后的 57 项页面测试再次通过。desktop 类型检查及全部改动文件 lint 通过。原失败测试先记录为 3 项失败，再实现入口和路由后通过。证据前缀为 `.tmp/m14/planning-source-*`。

隔离 UI 测试检查 API 表单可见/隐藏、CLI 子选项数量为 2、切换两个助手但不调用 Antigravity、选择 Codex 后刷新仍保持。随后使用同一场 1,693 字符剧本、显式 10 秒 quick/economy 测试生成：Codex 两阶段分别 **35 秒 / 4,312 字符** 和 **44 秒 / 3,974 字符**；日志出现导演规划与全部完成，总观测约 **110 秒**，最终提示词 **735 字符**，历史从 2 版增加到 3 版，刷新结果一致，原剧本未变。内核镜头说明误识别角色的内容限制仍然存在。

安装包版本为 0.1.47；本次仍未提交或推送。部署与最终可见窗口检查以 `planning-source-installed-result.json`、安装文件哈希检查和真实数据库升级前后比对为准。

最终安装器退出成功，393 个 dist 文件哈希与 staging 一致。已打开桌面安装版并把“生成来源”弹窗停在 CLI / Codex，确认两级选择可见且当前项蓝色高亮；此安装后检查没有调用模型。升级前后真实项目的 173 条剧本块、1 个剧本文档和 1 条作品集制作记录逐行一致。升级前备份为 `C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-planning-source\before-da1a7dbf-1d68-4d94-8be8-9bd497f42f1a.db`。
