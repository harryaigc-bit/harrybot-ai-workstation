# 已生成提示词直接保存：0.1.50

> 保存交互已由 [0.1.51 场级逐条分配](M14_SCENE_PROMPT_DISTRIBUTION_20261121.md) 替代。本文保留先前实现及验证记录，不作为当前操作说明。
> 2026-11-21（Asia/Taipei）。仓库 `C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`，基线 commit `fc816c2`。本次尚未提交、未推送、未合并、未打标签；保留其他任务原有未提交修改。以下为 Codex 自测交付，最终界面由用户目视验收。

## 问题与原因

用户已经调用 Codex 生成提示词，点击保存却不理解弹窗，并被上一版要求重新生成。实际检查当前安装版 0.1.49：源为《长街灯火：栖霞里19号》第一场的原生剧本标题区块，当前生成结果已有 **4 片段、10 镜头、10 个已编译版本，共 10 秒**；原生成时尚未记录作品集目标段。

上一版 OutputPanel 对多镜头且没有 `director.portfolioFill` 的结果直接提示“请从剧本入口重新生成”。这把缺少保存落点误判为需要再调用模型。本次撤销该限制：兼容已生成内容的直接保存，而不是要求用户再次付出生成时间／额度。

## 行为

- 专注作品保持锁定，不再选择作品。
- 已生成的旧多镜头结果打开“保存到作品集”，显示“已生成 10.0 秒 · 10 个镜头”。用户首次选场次／分集和一个容量足够的现有空白段，点“保存并查看”。
- 自动预选所选单元内首个容量足够的空段；已有提示词、镜头、角色、生成包、执行结果等占用的段不进入列表。没有可靠源场绑定的旧结果不按标题、序号猜测落点。
- 一个事务保存本次全部镜头、全部提示词及采用关系，随后直接定位作品集目标段。不追加段、不改原时长，不重新理解、规划或编译。
- 新流程已经绑定多个目标空段的结果，也统一为一个“保存并查看”按钮，省去保存后再点另一个跳转按钮。
- 显式兼容保存仍校验当前生成身份、来源指纹、专注作品归属、原生场／集约束、目标段容量、所有编译版本完整性和生产修订号。目标已占用或内容过期时整批拒绝；同一结果重复保存不增数据。
- 这批旧生成只有 10 秒。把它保存到容量更大的段时，保持提示词原始时长与段原时长，不能宣称剩余时间或整场 8 分钟剧本已经生成。

## 实际验证

复制当前正式项目数据库到已有隔离 profile，SQLite backup 期间正式库只读。先备份原隔离测试库；所有写入断言 DB 路径位于源码 `.tmp/m14/` 下。没有使用新的模型调用，也没有向正式作品填入试验内容。

| 项目               | 前／后与结果                                                  |
| ------------------ | ------------------------------------------------------------- |
| 旧结果保存         | 修订前原生测试拒绝“没有对应的空白段规划”；修订后直接保存      |
| 真实已有结果       | 10 秒、10 镜头、10 版本，全部复用                             |
| 模型调用           | 0 次                                                          |
| 目标               | 当前作品第一场的一个已有 25 秒空段（隔离副本）                |
| 镜头／提示词       | 0 → 10 / 0 → 10                                               |
| 制作段             | 68 → 68                                                       |
| 版本内容、导演结果 | 与保存前逐项相同，无重新规划／编译                            |
| 节点与段时长       | 不变；目标仍 25 秒，原提示词仍 10 秒                          |
| 跳转               | 点一次“保存并查看”，直接进入作品集目标段，10 条完整提示词可见 |
| 重复保存／错误输入 | 原生测试确认幂等；短段、其他单元、缺编译版本拒绝且无部分写入  |

证据：`.tmp/m14/legacy-save-real-result.json`、`legacy-save-real.log`、`legacy-save-dialog.png`、`legacy-save-portfolio.png`；修订前失败 `legacy-save-red.log`，通过结果 `legacy-save-green.log`。

## 修改文件

- `packages/portfolio-production/src/prompt-fill-service.ts`：为无原目标的现有结果接受可选目标段，复用原子批量保存；严格验证全版本集合。
- 同包 `tests/prompt-fill.test.mjs`：旧结果全镜头保存、重复保存、容量／归属／缺编译版本拒绝。
- `packages/ipc-contracts/src/portfolio-command.ts`；desktop Main 的 `portfolio-command-shapes.ts`、`portfolio-commands.ts`、`portfolio-request-guard.test.ts`：受控现有段参数，仍不接收调用方提供的导演／模型内容。
- desktop renderer `prompt-workspace/OutputPanel.tsx`、`PromptPage.test.tsx`：移除强制重生，组合结果全部版本直接送入保存流程；回归确认保存不会再次 GENERATE。
- desktop renderer `portfolio/portfolio-prompt-save.tsx`、`portfolio-prompt-fill.tsx`、`portfolio-prompt-save.test.tsx`：结果数量、空段容量过滤和默认选择、单按钮保存与跳转。
- 根与 desktop `package.json`：0.1.50；本记录与上次工作流文档的兼容说明。

## 检查

- 提示词／作品集 renderer 与 IPC 请求校验：17 文件、216 用例通过。
- 原生生产填充：6 用例通过，包括 2 个新增旧结果用例。
- desktop、portfolio-production、ipc-contracts 类型检查通过。
- 本次改动 ESLint：0 错误，OutputPanel 原有非空断言 1 个 warning。
- Main／Renderer 构建及 packaged runtime 检查通过；封存 Director Core 1,697 文件校验通过。未修改封存内核、密钥、计费或 Antigravity 通道。
- 原全量 renderer 的运行环境差异与验证证据见上一份工作流记录；本次未无理由重跑不受影响的 FACS 和地图测试。

## 安装与验收

0.1.50 同步至 `E:\dsh\Hairuibo` 和桌面 `hairuibo-release` 安装包，按用户既有指令直接打开新版。更新前检查没有正在生成的任务，正常关闭并备份正式数据库；正式数据不由测试覆盖。

用户当前已生成结果应继续保留。点击“保存”，只需为旧结果首次选择一个保存场／集和现有空段；点“保存并查看”即进入作品集，不应出现模型调用日志，也不应增加制作段。新入口已生成且带明确目标的结果不再询问落点。

安装复核：实际 0.1.50、405 个 dist 文件逐项哈希一致；正式窗口已打开当前旧结果的保存弹窗，10 秒／10 镜头可见、作品下拉不存在，“保存并查看”按钮存在，未点击写入。正式库更新前后：173 剧本区块、1 剧本文档、1 制作状态、1 提示词工作区逐行一致，完整性 ok。备份：`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-21f6f971-2263-4817-b863-f4dd06447e53.db`。证据：`.tmp/m14/legacy-save-install.log`、`legacy-save-live-integrity.json`、`legacy-save-installed-dialog.png`。
