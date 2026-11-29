# H3 Skill 后续修改与其他模型 Skill 接入位置

本说明对应 `integration/m14`。本轮目标仅为 `minimax_h3`；规划用的京东云 DeepSeek 是生成结构化导演方案的 API，不是目标视频模型模板。当前 H3 Skill 不被当成不可更改的最终版本。

## 实际加载入口

- `packages/prompt-engine/src/core-loader.ts`：唯一正式 Core 加载器，通过包根 `@prompt-skills/h3-prompt-director` 加载运行时。应用不读取 Codex 个人技能目录中的 `SKILL.md` 来生成提示词。
- `packages/prompt-engine/src/director-bridge.ts`：调用 `generateDirectorPlan`，传入平台、档位、token 策略、输出语言和模型适配器。`output-language-guidance.ts`、`director-dimensions-guidance.ts` 是主机侧对现有结构合同的说明，不是视频模型模板。
- `packages/prompt-engine/src/model-selection.ts`：目标模型定义、版本、能力检查与适配器构造位置。当前 H3 使用 `new core.H3Adapter(adapterOptions)`。
- `packages/prompt-engine/src/model-compilation.ts` → `variant-lifecycle.ts`：已接受的模型中立 IR 编译为目标模型输出，并建立带来源快照的不可变版本。
- `apps/desktop/src/main/ipc/prompt-model-profiles.ts`：规划 API 模型／凭据／网络适配。更换视频模型 Skill 不应把其模板混入此处。

## 修改当前 H3 Skill

运行时依赖来自 `vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz`，并叠加 `patches/@prompt-skills__h3-prompt-director@2.1.1.patch`。原 vendor 归档保留上游身份；本地修正通过 overlay 可审查地记录，允许继续修改。

下列均为 **Core 包内** 路径，不是工作树中可直接导入的私有路径：

| 修改内容                     | Core 包内位置                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 四档位定义与替换             | `src/registry.ts` 的 `PromptSkillRegistry.register / replace` 和 `createDefaultRegistry`                                            |
| 四档位执行与分阶段调用       | `src/skills/{quick,director,professional,precision}.ts`、`src/skills/execution-policy.ts`                                           |
| 模型中立导演生成合同         | `src/core/director-planning-contract.ts` 的 `neutralPlanningPrompt`；正式中立流程会采用此合同，不能只改旧 H3 文案就认为主流程已生效 |
| 旧／共享 H3 指令             | `src/prompt-skills/{quick,director,professional,precision}/`、`src/prompt-skills/shared/`                                           |
| 电影／短剧策略               | `src/creative-strategy/`，通过 `creativeProfile` 传入，独立于四档位                                                                 |
| token 策略与阶段上下文投影   | `src/optimization/token-policy.ts`、`src/optimization/context-distiller.ts`、`src/optimization/stage-rules.ts`                      |
| 时长、分段、状态与情绪投影   | `src/planning/{rule-engine,plan-normalizer,segment-content-splitter}.ts`                                                            |
| 严格规则与证据               | `src/validation/prompt-validator.ts` 及相关 validator；修复应保留来源、连续性和约束验证                                             |
| H3 原生编译、Canonical、渲染 | `src/target-compilers/h3/`、`src/rendering/h3-renderer.ts`、`src/rendering/h3-language.ts`、`src/canonical/`                        |
| 原生输出适配                 | `src/output-adapters/`、`src/model-adapters/h3*`、`src/target-platform/compiler-adapters.ts`；按实际包目录定位对应 adapter          |

建议工作顺序：

1. 在该工作树的 `.tmp/` 解包原 vendor，另建编辑副本，叠加当前 patch 后修改 **src 与相应测试**。不要直接改 `node_modules/.pnpm`；它是安装缓存，重装会覆盖。
2. 先保留能重现旧问题的测试，再修改 Skill／编译器，编译 `dist`。当前工作树 TypeScript 6 构建独立 Core 时需显式 `--types node`；Core 原始工程可以使用其自带工具链。
3. 重建 `metadata/PACKAGE_INVENTORY.json`：每个受跟踪资产的字节数与 SHA256 必须与 src、dist、map、测试等实际文件一致；新增／删除资产同步登记。六份 sealed 知识包无需改变时保留其原字节和 SHA256，不关闭验证。
4. 对原 vendor 解包目录与编辑后完整目录生成 patch；使用 LF、统一 `a/` / `b/` 路径，不把 `.tmp` 或 `node_modules` 打入 patch。用 `pnpm patch` 流程时也必须逐项核对最终安装产物的 inventory，不能只看命令退出码。
5. 更新 `metadata/M09_CORE_DEPENDENCY.json` 的 overlay SHA256、`packages/prompt-engine/src/core-release-pin.ts` 与 `pnpm-lock.yaml` 的 patch hash。保留原 vendor 的版本／SHA 身份；整体升级上游时才替换 vendor 并更新其独立 pin。
6. `pnpm install --ignore-scripts` 安装更新后的 overlay；运行 Core 全部测试、Core typecheck、引擎集成测试和 `tests/core-install.test.mjs`。后者逐项核验安装后的 inventory、sealed 包和公开出口，检查包声明与实际运行的版本一致。
7. 重建 Main 与 renderer，使用配置副本做真实 API 实测。修改生成逻辑不能只测试固定成功回答；保留网络、坏格式、时间边界、两台四档位三 token 策略和中英独立语言回归。

本次新增的 `emotionOutputLanguage` 是可选 Core 参数，用于判断情绪分析语言与最终输出语言是否一致。一致时保留已有可观察表演的投影；不一致或未声明时避免跨语言复制。以后修改这一规则时同时运行同语言与不同语言测试。

## 补充其他目标模型的 Skill

当前包已经存在若干其他目标模型的 registry / adapter 项；这些注册项不等于用户将来补充的完整 Skill，也不表示本轮已验收这些模型。无需先填充空模板，不删除这些既有边界。

1. 在 Core 为新模型定义身份与版本、支持的生成模式、原生输出模式和能力配置。入口是 `src/target-platform/model-registry.ts`、`src/target-platform/defaults.ts`、`src/target-video-model/` 与 `src/target-compilers/default-registry.ts`。
2. 实现新的目标 `ModelAdapter`／compiler，从正式的模型中立 Director IR 读取场景、镜头、表演和素材绑定，生成该模型自己的原生结构及文本。可定位现有 `H3Adapter` 和 `H3TargetCompilerAdapter` 的公开合同作参考，不能换个模型名就复用 H3 输出文本冒充支持。
3. 注册 compiler 和 capability；不支持的模式／能力明确拒绝。新模型有独立规划要求时，在对应 Core Skill／阶段合同中声明其消费位置，保留导演事实与目标语法的边界。
4. 在工作站 `packages/prompt-engine/src/model-selection.ts` 的适配器构造分支中接入新的公开 adapter，保留模型 ID、modelVersion、outputMode 和 generationMode 的检查。能力与输出定义由 registry 提供给 UI，不在组件内硬写模板。
5. 保留版本身份 `variant-key/2` 中独立的目标模型与模型版本。已生成旧版保持原快照；修改 Skill 后生成新版本，不静默重写旧提示词或 Portfolio 引用。
6. 加入该模型的真实原生输出／能力／来源／版本回归，再更新 Core pin、overlay 或上游归档。视频执行 Provider 的接入是另外一个接口：目标 compiler 可用不代表已经配置可执行的视频服务。

Core 自带 registry 的 `.replace()` 能替换已注册档位实现，但当前工作站采用默认 registry 和固定包版本；本轮没有新增运行时热加载、随意执行本地脚本或 UI Skill 编辑器。后续修改通过源码、测试和版本升级交付即可，现有结构没有把 H3 文案封死在界面里。

## 本轮补充维护位置

Core 的 `model-adapter.ts` 负责模型 JSON 的解析边界；仅允许保持内容等价的字符串控制字符转义，不修补未知语法或事实。`skills/repair-eligibility.ts` 决定哪些明确校验规则允许进入 professional／precision 的最多两次修复；新增规则必须有允许修复与禁用修复的测试。`core/subject-execution.ts` 与 `validation/prompt-validator.ts` 负责演员归属、可观察执行和连续性；修改 H3 Skill 时要保留跨主体、否定过渡、真实光源冲突及 FACS 反例。
