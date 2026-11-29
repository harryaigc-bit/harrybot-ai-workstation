# 剧本转提示词与作品集角色关联交付记录

日期：2026-11-21（Asia/Taipei）。源码：`C:\Users\MECHREVO\Desktop\hairuibo-ai-workstation`，分支 `integration/m14`；基线 commit `fc816c2`。本轮改动尚未提交、未推送，工作树另有既有改动，未覆盖或清理。应用版本 0.1.53。本报告是 Codex 自测记录，最终目视验收由用户完成。

## 问题与根因

用户从提示词页选择剧本场次、生成提示词，再保存到作品集时，没有带入角色信息。

真实数据：作品《长街灯火：栖霞里19号》，project `5b634e7b-e45c-4e24-993b-70438afa838e`，当前剧本 document `7f28ae81-a0c9-4f9f-a9a3-c2688562087f`，场标题 block `30da187a-b07b-46f6-8024-598d53267ea1`，作品集目标场 `fcfe97dc-daae-4bbd-af21-842164835ee2`，既有生成结果 `c36faa4d-cd42-45b7-80d4-295c0b45856f`。已有 10 条编译提示词已分别放入 10 个段；整个作品集有 68 个段、20 条底层镜头记录、10 条提示词绑定，角色绑定为 0。

链路有三个缺口：

1. 剧本场次选择仅携带旧的 `selection.characters`，当前值为空。Main 在读取事实前没有按该场正文、别名、场角色引用解析已有角色库身份，导致 Core 得不到真实角色资料。
2. 当前剧本的自由文本让公开 Script Parser 把 `【升降镜头】从一楼天井缓缓升向二楼木质回廊` 当成 `character-1`。既有提示词的 subject ID 指向这个合成身份，不能直接拿来绑定角色库。
3. 批量保存仅持久化提示词、底层镜头与段的关系，没有调用角色关联及作品角色快照逻辑；已保存结果的幂等返回还会略过补齐操作。

证据：`.tmp/m14/script-character-before.json`、`.tmp/m14/script-cast-isolated-result.json`。

## 本轮行为

- Main 在剧本生成前按所选场正文匹配当前项目 ACTIVE 角色的姓名及别名（普通分隔列表、JSON 数组均可），合并已有场角色引用。优先长名字，避免短名字误命中长名字；共享别名不能静默猜人，已有明确选择可消歧。场次之间不沿用无关角色。
- 向公开 Core 的类型化剧本投影真实角色 ID。当前 `【…镜头】` 摄影描述不作为角色；保留原始解析证据、正文与来源跨度。Script Intelligence 与 Director 使用同一投影，防止身份再次分叉；未改封装 Core 2.1.1 或其 skill。
- 生成日志增加正常进度行 `剧本角色已绑定：…（N 人）`；未增添解释性 UI 文案。
- 保存时按每条提示词的真实 subject ID 关联角色；旧结果的错误合成 ID 用该条提示词中的姓名/别名回填，并限定在来源角色集合内。不把全场角色盲目塞入每一段，不创建猜测的角色库记录。
- 共用既有角色关联、不可变作品角色资料/肖像快照逻辑。关联与提示词保存同一事务提交；最后一次会话或版本校验失败时一起回滚。已有手工关联及已移除关联保留，重复保存不重复添加。
- 既有结果可仅补角色关联，无需重新调用模型、重写提示词或重新安排段。

## 文件

新增：

- `packages/prompt-domain/src/character-name-match.ts`、对应 `.test.ts`：姓名/别名匹配与歧义检测。
- `packages/prompt-engine/src/script-character-selection.ts`、对应 `.test.ts`：生成前场次角色解析。
- `packages/portfolio-production/src/character-binding-mutations.ts`：抽取既有角色关联与快照捕获逻辑，共享事务。

修改：

- `packages/prompt-domain/src/index.ts`：导出匹配能力。
- `packages/prompt-engine/src/index.ts`、`fact-contract.ts`：新增可选角色候选/场引用读取端口。
- `packages/prompt-engine/src/script-source-projection.ts`、`context-adapter.ts`、`context-adapter.test.ts`：真实角色投影、过滤当前摄影伪角色、保留原始 Parser 证据的回归断言。
- `apps/desktop/src/main/ipc/prompt-fact-readers.ts`、`prompt-context-builder.ts`、`prompt-workspace-service.ts`：真实角色/场引用读取、自动绑定、生成日志。
- `packages/portfolio-production/src/character-binding-service.ts`、`prompt-fill-service.ts`、`tests/prompt-fill.test.mjs`：共用关联逻辑、逐提示词绑定、既有结果补齐、事务回滚测试。
- 根及 `apps/desktop/package.json`：版本 0.1.53。

本轮没有移动或删除现有产品文件，没有修改计费、密钥、模型选择或调用权限。

## 验证数字

真实数据库先通过 SQLite backup 复制到私有 profile，所有初期写操作只作用于副本。未用模型重新生成结果。原生服务与打包应用 IPC/页面均验证。

| 检查                       | 原条件           | 本轮结果                                                   |
| -------------------------- | ---------------- | ---------------------------------------------------------- |
| 当前场生成前角色           | 0                | 5：周建国、陈默、唐耀宗、苏婉青、林知夏                    |
| 摄影描述被当成人物         | 1 个伪角色       | 新上下文无该伪角色，真实角色 ID 进入 Core 来源             |
| 已保存结果的段角色绑定     | 0                | 18 条，分布在 10 个已有段                                  |
| 各段关联数量               | 全部 0           | `2 / 5 / 2 / 1 / 1 / 2 / 2 / 1 / 1 / 1`（Core 提示词顺序） |
| 作品角色资料快照           | 0                | 5                                                          |
| 既有提示词、镜头、段、节点 | 已存在           | 完整保留；不重写正文或旧 IR                                |
| 重复保存                   | 旧流程漏角色     | 不新增重复绑定、不增加 revision                            |
| 最后会话校验失败           | 存在部分写入风险 | 角色快照、绑定与提示词提交均回滚                           |
| 本轮真实模型调用           | —                | 0                                                          |

真实副本源数据被公开 Core `understandDrama` 接受；打包应用通过 `BUILD_CONTEXT` 返回同样 5 个真实角色，作品集角色页实际显示角色卡片。旧提示词内部的历史 subject IDs 未篡改，因此旧 IR 仍保留历史原貌，关联从可辨认的提示词姓名恢复；今后生成使用新的真实身份来源。

## 自动检查

- Prompt domain/engine `src` Vitest：28 个文件、165 项通过。
- Desktop：提示词及作品集 Renderer/Main 相关 21 个文件、258 项通过。
- Portfolio production 原生 node:test：123 项通过（包括本轮补齐、幂等、原子回滚）。
- Prompt engine 原生 node:test：68 项通过（Core 合约、两种台、H3 各模式/省 token 夹具等）。
- 合计 614 项通过。类型检查：prompt-domain、prompt-engine、portfolio-production、desktop 均通过。
- 本轮文件 ESLint：0 错误，`context-adapter.ts` 保留 2 条既有非空断言警告。
- Main/Renderer 构建、打包 Core 1697 个文件校验、运行资源包 READY 检查、NSIS 安装包构建通过。构建仍提示既有 world-map 循环 chunk、Three.js 混合导入/大 chunk、未配置代码签名等，未纳入本轮重构。
- 初次误把 node:test 的 `.mjs` 交给 Vitest，报 6 个 “No test suite” 后已改用正确原生 runner；Windows 初次 `--import` 用盘符路径触发 ESM scheme 错误后改为包名 `tsx`，上述最终结果均重新跑通。
- 未调用付费 API 或 Antigravity；本轮不宣称重新生成模型的视觉输出已验收。

## 安装与用户复核

已安装并打开 `E:\dsh\Hairuibo\Hairuibo.exe` 0.1.53；安装后与打包产物逐一核对 410 个 dist 文件哈希一致。安装包及 blockmap 已同步到 `C:\Users\MECHREVO\Desktop\hairuibo-release\`，安装包文件为 `Hairuibo-AI-Workstation-Setup-0.1.53.exe`（201,558,136 字节）。

更新前 SQLite backup：`C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261121-manual-workflow\before-40d89797-7d99-4a4c-884e-2e8512af12ce.db`。实际使用数据库：`C:\Users\MECHREVO\AppData\Roaming\@hairuibo\desktop\workspaces\20a3955f-94e8-4c9e-9098-6e1832b9dfaf\project.db`。

通过已安装应用的公开 IPC 执行同一个既有结果的角色补齐：0 → 18 条关联、0 → 5 份作品角色快照。再执行一次 revision 不变。实库全表比对：仅角色关联所属 production、角色快照、作品集导航，以及重启正常更新的 `t_project.updated_at/last_opened_at` 改变；其余项目字段、剧本、大纲、角色库源数据、完整提示词工作区均未改变。作品集除 characterBindings 外全部集合完全一致，仍为 68 段、20 条底层镜头、10 条提示词绑定。

窗口已停在第一场第 8 段“角色”页，实际显示 5 个角色及已有肖像。实机截图 `.tmp/m14/script-cast-live.png`，IPC 记录 `.tmp/m14/script-cast-live-result.json`，独立 SQLite 比对 `.tmp/m14/script-cast-live-db-result.json`。未调用模型，未重写历史提示词。用户仍需目视确认卡片及下一次新生成的效果。

1. 作品集 → 《长街灯火：栖霞里19号》 → 第一幕 → 第 1 场 → 已填提示词的段 → 角色：应有该段出场角色资料，切段角色数量随内容改变。
2. 提示词页专注该作品 → 剧本入口选场 → 生成：日志应先显示 `剧本角色已绑定：…（N 人）`；需真实模型调用的这一步留给用户目视验收。
3. 保存到作品集时只选目标场，提示词仍分别进入已有空白段，角色随对应提示词进入段；重复保存不会复制角色或段。
4. 角色库本来没有的肖像不会凭空生成；姓名/资料关联与生成人像是独立事项。共享别名无法消歧时会明确提示，不会随意绑错人。
