# 作品集：移除镜头页签，素材关联到段，生成操作移入视频区域

2026-11-21（Asia/Taipei）；安装版本 **0.1.52**。源码 `C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`，基线 commit `fc816c2`。本次尚未提交，未推送、合并或打标签；原有其他任务修改保持不动。本文是 Codex 自测交付，界面效果待用户目视验收。

## 行为

作品集当前段改为“提示词／角色／素材”。不再渲染“镜头”页签和镜头管理面板；底层镜头、提示词采用、生成计划和视频历史仍保留。

“素材”页签直接对当前段执行关联、查看和移除。关联项存入当前段的 `linkedAssetIds`，不再要求选镜头或借编辑镜头保存。新字段是现有制作 JSON 的可选字段，不新增数据库表。老数据未设置段级列表时，展示该段活动镜头已有素材的去重集合；用户明确清空后使用空列表，不重新冒出旧关联。旧镜头素材字段保留历史值。

右侧视频区域接入原有生成目标配置、提示词版本、编译、准备生成、配置校验和采用操作，自动使用底层对应记录，用户不再进入镜头面板。准备生成读取当前段的素材选择。素材变化会把旧生成计划／执行配置标为待更新，历史视频记录不删除。原有能力与配置校验保留；没有新接入或偷偷调用付费视频 API。

素材关联也纳入“段已有内容”的判定，避免将素材段当成空段填入提示词或无确认重置。项目复制／导入会重映射段级素材 ID。

界面未添加解释区块用途的辅助段落。原镜头组件和后台接口保留兼容，当前作品集视图不展示它们。

## 修改范围

- `packages/portfolio-domain/src/production-contract.ts`、`production-shape.ts`：可选段级素材字段和严格格式校验。
- 新增同目录 `segment-assets.ts`，`index.ts` 导出：明确段级选择与历史素材兼容读取。
- `packages/portfolio-production/src/production-service.ts`：持久化段素材，验证所属项目，保留原镜头和提示词，标记旧生成配置待更新。
- 同目录 `production-remap.ts`：复制／导入重映射；`production-mutations.ts`、`prompt-fill-layout.ts`、`prompt-fill-service.ts`：素材占用保护；`generation-service.ts`：过期计划不冒充可重复使用的当前计划。
- 新增同包 `tests/segment-assets.test.mjs`：保存重载／清空、旧记录不变、外项目素材拒绝、会话失败回滚、项目重映射、重置确认。
- `packages/ipc-contracts/src/portfolio-command.ts`，desktop Main 的 `portfolio-command-shapes.ts`、`portfolio-commands.ts`：段级素材命令。
- desktop renderer 新增 `portfolio/portfolio-segment-assets.tsx`、`portfolio-segment-assets.test.tsx`：素材卡片、关联选择、移除和真实命令边界测试。
- 同目录 `portfolio-production-view.tsx`：三个页签改为提示词／角色／素材；`portfolio-video.tsx`、`portfolio-generation-controls.tsx`：生成操作移到视频，读取段素材；`portfolio-design.css`：素材卡片和操作区域样式。
- 同目录 `portfolio-view.test.tsx`、`portfolio-interaction.test.tsx`：视图与键盘页签回归。
- renderer `prompt-workspace/ScriptPromptEntry.tsx`、`portfolio/portfolio-prompt-save.tsx`：带素材的段不作为空白候选。
- 根与 desktop `package.json`：0.1.52；本记录。

## 验证

| 范围                                | 实测                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------- |
| 提示词／作品集 renderer + IPC guard | 18 文件、217 用例通过                                                   |
| portfolio-domain + ipc-contracts    | 11 文件、98 用例通过                                                    |
| portfolio-production 全量原生测试   | 120 用例通过；随后新增的素材重置保护及相关填充，共 9 用例重跑通过       |
| 类型检查                            | desktop、portfolio-domain、portfolio-production、ipc-contracts 全部通过 |
| Lint                                | 本次运行的修改源码 0 错误                                               |
| 打包                                | Main／Renderer、runtime 检查通过，封存 Director Core 1,697 文件校验通过 |

Renderer 用例验证没有镜头页签、段级素材命令不含 shotId、生成设置只出现在视频区域，以及准备生成使用段级素材而非旧镜头素材。

隔离程序实测：先对正式数据库做只读 backup 到独立 profile，仅在副本导入一张真实小 PNG。通过新界面勾选关联，卡片图片成功解码，重载后关联仍在，再点击移除成功。原 20 个镜头、提示词绑定、节点保持不变，制作段仍 68。0 次模型调用。

证据位于 `.tmp/m14/`：`segment-ui-real-result.json`、`segment-ui-isolated.png`、`segment-ui-renderer-final.log`、`segment-ui-contracts.log`、`segment-ui-native-all.log`、`segment-ui-assets-final.log`、`segment-ui-final-controls.log`、`segment-ui-lint.log`。

## 已安装程序

0.1.52 已安装到 `E:\dsh\Hairuibo` 并直接打开；安装包同步到桌面 `hairuibo-release`。410 个 dist 文件与 staging 哈希一致。正式窗口停在“素材”页签，右侧视频生成区域可见。

正式程序只读复核：三个页签实际为提示词／角色／素材，无镜头面板；素材关联按钮和视频区域生成控件存在，测试素材没有进入正式数据库。

更新前备份：
`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-abd7cc08-ac21-46df-a732-9cb1dcceb5bc.db`。

更新后逐行比对备份：173 个剧本区块、1 份剧本文档、1 份提示词工作区、1 份制作状态、44 条素材记录完全不变；正式数据仍有 68 个段、20 个底层镜头，完整性检查 ok。0 模型调用。

证据：`segment-ui-installed-result.json`、`segment-ui-installed.png`、`segment-ui-install.log`、`segment-ui-live-integrity.json`。

## 用户验收

1. 作品集进入任一场，选择一个段：页签应为提示词／角色／素材。
2. 点击素材 → 关联素材，勾选已有素材并保存，当前段显示卡片；换段后不应串到其他段，重进仍保留。
3. 移除只解除当前段关联，不删除素材文件和历史镜头。
4. 视频区域选择可用模型配置，使用本段提示词和素材进行原有生成准备／配置校验；没有可用模型配置时正常保持不可用状态。
5. 原提示词、视频历史和时间线应保留。
