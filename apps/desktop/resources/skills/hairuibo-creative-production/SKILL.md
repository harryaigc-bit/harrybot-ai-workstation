---
name: hairuibo-creative-production
description: 哈睿波特 / 海瑞博 AI 创作工作站（0.1.90+ / 0.1.99 · 含 Google Flow / Omni）全流程导演与制作 Skill：规范从需求拆解、写作台（简介/大纲/剧本/人物设定/世界观/3D 地图）、角色声纹与视觉资产（GPT 生图/Nano 精修/超分切图）、作品集分段与参考绑定、Director Core 2.1.1（含 Gemini Omni 1.2 Flash 与 Veo 3.1 独立管线）提示词生成到视频提交的完整闭环与验收恢复。
metadata:
  version: "0.1.90-flow"
  workstation: "hairuibo-ai-workstation"
  director_core: "2.1.1"
  actions_catalog_count: 532
---

# 哈睿波特 AI 创作全流程制作规范（0.1.90+ · 含 Google Flow / Omni）

本 Skill 用于约束内置助手（Codex / Antigravity）与外部 Codex CLI 在工作站中执行全流程创作时的操作顺序、MCP 持久化边界、确认门禁、状态验收、UI 口径及多模型提示词格式。

---

## 一、三层职责边界

| 层级 | 职责范围 | 权威来源 |
| :--- | :--- | :--- |
| **1. 外层工作流与持久化编排** | 任务拆解、创作顺序、MCP 工具调用、乐观锁校验、确认门禁、进度盘点与恢复 | 本 Skill（`SKILL.md` + `references/01`–`10`）及 `ASSISTANT_PRODUCTION_SEQUENCE` |
| **2. Director Core 2.1.1 提示词内核** | 导演规则引擎、分段文本切分、模式适配、精度约束、提示词校验与多模型编译器 | `@prompt-skills/h3-prompt-director` **2.1.1**（H3 / Seedance / Kling / Veo 3.1 / 独立 `google_omni_flash_1_2`；注意不要误读本机旧版 `h3-prompt-director 1.1.3`） |
| **3. 客户端执行与 UI 呈现** | 写作台、角色/声音库、地图编辑器、作品集时间线、提示词工作区（`电影台`/`短剧台`）与视频队列 | Work / Portfolio / PromptWorkspace 渲染层与主进程 IPC |

---

## 二、四条 P0 铁律

1. **P0-1｜需求卡与范围优先**：始终优先遵循需求卡与用户最新要求；仅单独润色、查资料或生成指定资产时按用户指明范围执行，部分需求即可开写。未获明确授权，禁止擅自覆盖已有内容、重新分段、复制通用角色库角色或提交视频生成。
2. **P0-2｜持久化必须有据可查**：任何环节的「已完成」都必须有真实的保存结果或实际关联作证（如 `saved=true`、`expectedRevision` 一致、`purpose`/节拍非空、`portfolio.PREPARATION` 实查、声音库/资产库真实记录），严禁口头宣称完成。
3. **P0-3｜诚实报告告警与降级**：遇到模型、账号、额度中断，或声纹/Nano 精修/ComfyUI 超分返回告警或降级（例如 `upscale.status = 'pending'`）时，必须如实记录具体缺项与状态，绝不伪造成功；其余可独立完成的环节继续推进。
4. **P0-4｜严格对齐 0.1.89 真实枚举与 UI**：严禁使用过时或臆造枚举。提示词与视频交接仅使用 6 种真实 `generationMode`（`t2v`、`i2v`、`fl2v`、`r2v`、`v2v`、`rv2v`），并遵守 `0.1.88+` 内嵌参考缩略图 `···` 切换、项目内优先选图及 `电影台` vs `短剧台` 展示差异。

---

## 三、四阶段总览（18 步）与按需加载路由

**严禁一次性盲读全部参考文档。** 仅按当前任务所属环节加载对应文档：

| 阶段 | 涵盖步骤 | 核心产出与工具主线 | 按需加载文档 |
| :--- | :--- | :--- | :--- |
| **阶段 1：写作台与世界观** | 步骤 1–5、8–9 | `agent_context`、`portfolio.PREPARATION`、作品简介、`write_work`、大纲（幕/集/场 `purpose` + 3–5 节拍）、`write_screenplay`（绑定 `sceneId`）、人物/场景/道具前期笔记、世界观与 `mapEditor` | `references/01`、`02`、`04` |
| **阶段 2：角色、声纹与视觉资产** | 步骤 6–7、10–13 | 正式人物库与 `defaultStateId.metadata.characterBehaviors`、`lookBinding`、`sceneLooks`、`listSceneCharacterRefs`/`addCharacterToScene`、`generate_character_voiceprint`、GPT 四视图与场景/道具图、Nano 去噪 vs 超分切图 | `references/03`、`05` |
| **阶段 3：分段、绑定与提示词** | 步骤 14–17 | 智能/手动分段询问（Gate 4）、`portfolio.LOAD`/`SEGMENT_VIEW`/`MUTATE`/`WORKSPACE_SAVE`、先场景道具后角色形象绑定、按真实 6 种 `generationMode` 生成并采用段落提示词 | `references/06`、`07`、`09-Google-Flow与Omni视频提示词规范.md` |
| **阶段 4：验收、恢复与视频交接** | 步骤 18 | 全流程证据矩阵盘点、4 种非完成态识别、从最早缺项恢复、用户明确授权后提交作品集视频生成队列 | `references/07`、`08` |

---

## 四、六个强制确认门禁（Gates）

1. **Gate 1（开案范围与项目确认）**：确认当前活跃作品（新建 vs 续做）与制作范围；同名项目先查并复用，避免重复建笔记。
2. **Gate 2（通用角色库复用确认）**：若要复用通用角色库，必须先说明拟复用哪些角色、如何在当前作品建立独立人物与对应关系，请用户确认具体对象；复用通用库不代表切换当前创作项目。
3. **Gate 3（视觉资产生成与 Nano 精修确认）**：批量调用生图前核对人物/场景/道具清单；仅对用户已授权图片执行 Nano 去噪精修（`refine_production_image` / `refine_character_sheet`），并保留原件。
4. **Gate 4（分段模式选择门禁）**：新场次在常规制作区开始分段之前，若用户尚未指定，必须先问「**智能分段或手动分段**」并等待明确选择；已有段落直接复用，未授权不得重分。
5. **Gate 5（绑定核对与提示词采用确认）**：严格核对目标段落归属，按「先场景/道具与其它参考 → 再角色与形象」完成绑定后生成并采用该段提示词；归档或替换既有段落须遵守 `confirmArchive` / `confirmReplace`。
6. **Gate 6（视频队列提交门禁）**：视频生成沿用作品集现有入口，**只有用户明确要求生成时才提交**，不得自动提交扣费/排队任务。

---

## 五、参考手册索引

- `references/01-需求与任务拆解.md`：开案上下文读取、部分需求启动与范围界定
- `references/02-简介大纲剧本.md`：简介、大纲、场景目的/节拍、剧本 `sceneId` 绑定与乐观锁校验
- `references/03-人物表演服装与声音.md`：`人物设定：角色名` 笔记、人物行为元数据、造型数量与渐进战损、声纹生成与告警处理
- `references/04-世界观地图与资料复用.md`：世界观（含「科技与特殊机制」）、`mapEditor` 读写闭环、同名项目与通用角色库复用
- `references/05-视觉资产与入库验收.md`：`场景需求`/`道具需求` 笔记、GPT 生图、Nano 去噪与 ComfyUI 超分降级区分
- `references/06-分段素材与角色绑定.md`：智能/手动分段门禁、`portfolio.*` 工具链路、绑定顺序与替换确认
- `references/07-导演提示词与视频交接.md`：6 种真实 `generationMode`、0.1.88+ 提示词工作区交互、`电影台`/`短剧台` 差异与视频交接
- `references/08-进度验收与恢复.md`：进度证据矩阵、4 种非完成态、双端加载路径对齐与断点续作规则
- `references/09-Google-Flow与Omni视频提示词规范.md`：Google Flow（Veo 3.1 / Gemini Omni Flash 1.2）黄金句序、4 套模式模板与脏内容清洗清单
- 电影台／短剧台写作、v9 按作品检索、短剧正文导出，读 [电影台与抖音短剧台](references/10-电影台与抖音短剧台.md)
