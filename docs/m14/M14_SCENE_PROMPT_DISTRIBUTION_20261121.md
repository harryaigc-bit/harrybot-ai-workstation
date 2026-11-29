# 保存到作品集：按场自动分配，每条提示词一个已有段（0.1.51）

日期：2026-11-21（Asia/Taipei）。源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`；分支 `integration/m14`；基线 commit `fc816c2`。本次尚未提交，未推送、未合并、未打标签。下文为 Codex 自测记录，交互效果由用户在软件内验收。原有其他任务的未提交改动保持不动。

## 本次纠正

用户要求保存时只指定作品集里的一个场，提示词自动分别进入该场已有空段。0.1.50 的理解和实现错误：同时让用户选择制作单元和具体段，并把一批提示词的所有镜头集中在那个段。

只读检查正式数据库确认：当前结果 10 条已编译提示词、10 个镜头，都保存在第一场同一个 25 秒段中。不是单纯的按钮文字问题。

0.1.51 的规则如下：

- 专注作品不重复选择作品。
- 电影台保存只显示“场”，只列 `SCENE`，不显示“集”、整幕或段选择。短剧台列 `EPISODE`，显示“集”。
- 10 条提示词按内核片段／镜头顺序，依次进入指定场内 10 个已有段，一段一条。按段顺序选择空段；已有内容跳过，过短的段跳过。没有足够且时长合适的空段时，整批拒绝并报告需要数量；不新增段、不挤入同一段、不部分保存。
- 弹窗只显示结果数量“10 条提示词 → 10 个段”、场选择和“保存并查看”。不增加解释性段落。
- 使用已编译版本，0 次重新生成／规划／编译。原段时长、节点与提示词正文不改。保存后直接打开作品集第一条目标段。
- 对上一版集中保存的这次结果，重新分配已有的提示词、镜头和关联行，保留它们的 ID 和原始来源。不会把整批复制一份后留下原错误副本。
- 不移动含人工确认镜头、角色绑定、关联资产、Director revision、生成包或视频结果的段。生产仓库原有历史保护仍生效；增加的内部授权仅允许这批自动提示词结果的 `segmentId` 在同一作品、同一场内变化，其余父级身份、版本、来源均不允许改变。Renderer 不接受或传入此内部授权。
- 重复保存同一批分配正确的结果不增数据、不增加生产修订号。

## 隔离验证

使用正式项目数据库的只读 SQLite backup，复制到现有隔离 profile。所有写入前断言路径位于 `.tmp/m14/`。测试电影台第一场：

| 情况               | 原来                    | 0.1.51 结果                                   |
| ------------------ | ----------------------- | --------------------------------------------- |
| 纠正原错误保存     | 10 条／10 镜头集中 1 段 | 分布 10 段，各 1 条                           |
| 全空段保存         | 无已保存结果            | 10 条进入 10 段，各 1 条                      |
| 制作段数           | 68                      | 68                                            |
| 原提示词和导演结果 | 已生成结果              | JSON 逐项不变                                 |
| 节点／段时长       | 既有时间线              | 不变                                          |
| 旧镜头身份         | 原 10 个 Shot ID        | 全部保留，无复制                              |
| 重复保存           | 再点同结果              | 同修订号，无新增                              |
| 模型调用           | 已生成                  | 本次 0 次                                     |
| 实际弹窗           | 场／集 + 段             | 仅 1 个“场”下拉，无作品、无段下拉             |
| 页面跳转           | 不明确                  | 保存后直接进入第一条目标段，该段仅 1 条提示词 |

证据：`.tmp/m14/scene-fill-real-repair.json`、`scene-fill-real-fresh.json`、`scene-fill-real-repair.log`、`scene-fill-real-fresh.log`、`scene-fill-dialog.png`、`scene-fill-portfolio.png`。

## 文件

- `packages/portfolio-production/src/prompt-fill-service.ts`：统一为逐条分配；跳过已占用／过短段、容量不足原子拒绝、旧结果重新分配、重复保存幂等。
- 同目录 `production-history.ts`、`production-repository.ts`：限定当前自动结果的内部迁移授权，不关闭历史保护。
- 同包 `tests/prompt-fill.test.mjs`：真实 Core 编译版本的逐段填充、跳过占用、数量不足／缺版本／外来场拒绝、短剧目标和旧结果复用。
- 新增同包 `tests/prompt-relocation.test.mjs`：只允许显式当前结果迁移；无授权、错结果、错版本、人工确认、跨作品均拒绝。
- `packages/ipc-contracts/src/portfolio-command.ts` 与 desktop Main 的 `portfolio-command-shapes.ts`、`portfolio-commands.ts`、`portfolio-request-guard.test.ts`：移除单段选择参数，仍只接收目标场及已有版本 ID。
- desktop renderer `portfolio/portfolio-prompt-save.tsx`、`portfolio-prompt-fill.tsx`、`portfolio-prompt-save.test.tsx`：统一场级弹窗，无段选择，电影不列整幕／集。
- desktop renderer `prompt-workspace/OutputPanel.tsx`：所有当前生成结果走同一个场级保存入口，不再按旧规划把多条塞在单段。
- 根目录与 desktop `package.json`：0.1.51；本报告。封存 H3 Skill、API、凭据与计费均未修改。

## 测试与构建

- 提示词／作品集 renderer 与 Main 请求校验：17 文件、215 用例通过。
- `portfolio-production` 全部原生用例：117／117 通过，包括历史保护与新迁移授权。
- desktop、portfolio-production、ipc-contracts 类型检查通过。
- Main、Renderer、staging 与打包资源检查通过，Director Core 1,697 文件校验通过。
- 使用现有 Electron 原生 ABI 运行 SQLite 测试，未重建依赖。未无理由重跑不受本次改动影响的 FACS／地图测试。

## 验收

选择当前作品，点击已有结果的“保存”：电影台应仅需选择一个“场”；点“保存并查看”。该场中的已有空段应分别出现提示词，一段一条；第一段不能再显示整批 10 条。已有其他制作内容保留；段数与时长不增加，调用日志不应出现新的模型调用。再次保存同批内容不产生副本。

本次仅迁移／保存既有内容，未把原先只生成的 10 秒伪称为已完成整场约 8 分钟，也未重新安排或扩写这些文本。

## 正式程序应用结果

已安装并打开 0.1.51，407 个 dist 文件与 staging 哈希逐项一致，安装包同步到桌面 hairuibo-release。更新前备份：`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-67426563-94f3-41ba-a81d-a83e655816d9.db`。

通过正式安装程序界面，指定原来错误保存所在的第一场，执行“保存并查看”：原 10 条从 1 段调整至 10 个已有段，各 1 条；总段数 68 → 68，镜头／提示词／关联记录 ID 不变，重复提交同修订号，0 模型调用。当前窗口留在作品集第一条目标段，供用户检查。

独立只读数据库比对备份确认：剧本区块、剧本文档逐行不变；提示词正文、版本、导演规划、输入、选择、设置不变。来源重读只刷新 context.sourceProvenance 第一个条目的 revision 时间戳，工作区持久化修订号随之 4 → 5，并未重新生成。作品、场次、时间线、节点、角色、生成包和结果不变。生产数据仅这批提示词绑定的 segmentId、镜头的 segmentId／order、各段采用绑定改变，未新增或删除记录；完整性检查 ok。证据：`.tmp/m14/scene-fill-live-result.json`、`scene-fill-live.log`、`scene-fill-live-dialog.png`、`scene-fill-live-portfolio.png`、`scene-fill-live-integrity.json`、`scene-fill-install.log`。

最终 lint：0 错误、2 个非空断言 warning。
