# A14 — final regression and production Electron

## 正式依赖与上游最小修复

Core2.1.1 独立兼容 HEAD `2df804412b0e81545490d063aab87f96df449896`，原始正式 HEAD `16361fb78faae4bfc268e6d0315b44544ecc9f1b` 保留且 CLEAN。最终 ZIP SHA256 `2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d`，npm SHA256 `42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78`。三个消费者、lock、metadata 和 public pin 一致；candidate 包移入忽略的临时证据目录。

真实 Electron 复现 Core `pver_` ID 被 UUID guard 误拒绝、采用较旧 Version 后 UI 选中跳最新、Seedance i2v `@Image1` 被 execution/persistence credential guard 误拒绝。均建立真实 public producer/native/Electron RED，再在原 owner 最小修复。Core和工作站只对真正 Prompt Version 子树使用原 public model-token scanner，其他字段严格扫描；独立审查发现的 literal dotted/bracket key 路径碰撞亦由实际对象递归检查关闭，普通 credentials 不获得豁免。没有改 Planner、知识、Profile 策略或历史 migration。

代码审查独立重跑 Core root2/2、Workspace pure2/2、Desktop boundary/selection28/28，exit0，无剩余 Critical/Important/Minor。新源码/测试/验收脚本全部少于300行（final audit143个新增源码文件）。

## 正式检查

| 检查                               | 实际结果                                                                                           | 证据                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Core 全量                          | 1483/1483，failed/cancelled/skipped/todo0，exit0，1063163.2157ms                                   | Core `.tmp/m09/logs/core-execution-full-final.log`                                                               |
| Core typecheck/lint/build          | exit0；AST321 authored files，errors0                                                              | Core `core-execution-typecheck-final.log` / `core-execution-lint-final.log` / `core-execution-scanner-build.log` |
| 正式 ZIP-only                      | baseline11/11，poison11/11，external reads0；6 missing、6 tamper、1 own-runtime tamper 全拒绝      | `.tmp/m09/artifacts/a14-core-zip-verification.json`                                                              |
| 全工作站 test/typecheck/lint/build | 80/80 successful、cached0；4962/4962 tests，fail0，6m26.417s，exit0                                | `.tmp/m09/logs/a14-workspace-formal-final.log` / `a14-workspace-gates.json`                                      |
| Prettier                           | PASS，exit0                                                                                        | `.tmp/m09/logs/a14-prettier-formal-final.log`                                                                    |
| Git/边界/迁移审计                  | private imports0；旧迁移定义未变；M08 seal不变；无M09 final tag/M10/M14                            | `.tmp/m09/artifacts/a14-final-audit.json`                                                                        |
| 正式生产 Electron                  | 10项连续步骤全部通过，exit0                                                                        | `.tmp/m09/logs/a14-electron-runtime-formal-final.log` / `a14-electron-runtime-proof.json`                        |
| 原生数据库 postcheck               | 4 DB、FK0/integrityok、Global写入0、crossProject写入0、authored facts不变、legacy profile SQL NULL | `.tmp/m09/artifacts/a14-native-proof.json`                                                                       |

工作站 Vitest4918、Node native44，共4962（20个测试包）；Desktop396、Database1322、DatabaseEntry1095、Project243、Engine69+35、Workspace9+9。全量包括既有M02–M08 migrations/lifecycle/IPC/Renderer及新Core集成，lint errors0/warnings0。安装过程的上游 deprecated dependency 提示不属于 workspace lint；Vite outDir提示不属于 lint失败。

H04工作站正式安装包 root consumer：2/2，failed0，exit0；六种 generationMode中立规划完成后再选择target，并拒绝private imports。证据 `.tmp/m09/logs/a14-h04-root-contract-final.log`。

## 实际 Electron 验收

Electron33.4.11，真实 `dist/main/index.cjs` / production file:// / typed preload / UI；Renderer require/process/raw ipc 均 undefined。独立 userData位于 `.tmp/m09/electron-runtime/run-wdesVw`，真实 current native migrations、M02 profiles、Project/Script/Scene/Character与PNG。规划HTTP响应为显式本地 deterministic fixture；目标能力是 test-only声明。

Natural Language legacy PRIMARY → neutral Director → H3 t2v → adopt/execute/save；同原生来源 MOVIE Script+PNG → H3 i2v，编辑 append/adopt；同 Director切 Seedance，重复编译无额外模型调用，采用旧V1仍保持UI选择；未知modelVersion禁用并显示原因；outputMode形成独立Variant；SHORT_DRAMA保持source fingerprint/assets、Core decision有差异、旧人工文本保留并stale；omitted Script保持legacy。

保存 revision7，4 Variants、8 Versions、5 execution packages。真实退出并重启后，完整持久化 JSON contract/revision/history/packages相等，无新增planning HTTP调用。跨项目与非法ID拒绝、unknown capability选项禁用、closed session写入拒绝、实际read-only Project写入拒绝（Main PRM0008）。截图 `a14-electron-before-restart.png` / `a14-electron-restored.png` 已查看。

只在本工作树切 SQLite Electron ABI130，退出后恢复已验证的 Node ABI137 原二进制。Node postcheck验证四数据库，全部FK0/integrityok，8张原始事实表digest不变，Global全部business rows digest不变，其他项目workspace0。无共享worktree native改动。

## 验收脚本纠正与限制

先前 candidate 运行仅作诊断，不作为正式PASS：wrong Variant层级访问、Playwright option.isDisabled与真实option.disabled差异、optional undefined在JSON序列化中消失、截图等待超时，均在脚本中定位修正。最终正式包运行没有删减产品断言，比较完整可持久化合同。

`LIVE_PROVIDER_EXECUTION=NOT_EXECUTED_CREDENTIALS_UNAVAILABLE`。Provider Public API与包兼容性通过，不宣称真实厂商生成/云GPU/ComfyUI执行。

H05/H06/H07/H08 的 owner合同、原生全量、真实UI/重启及native postcheck均成立：stage-owned HIGH0，PREDEV HIGH0。A14 checkpoint之后发布包含实际A01–A14 SHA的完成报告并STOP；不创建最终标签，不进入M10/M14。
