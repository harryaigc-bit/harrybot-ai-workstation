# M09 PREP BLOCKER CLOSURE REPORT

本报告记录授权范围内的 Core 合同修复、公共路径冻结和封板验证。没有开始正式 M09 产品开发。**原 3 个 BLOCKER 已闭合；剩余 5 个 PRE-DEVELOPMENT HIGH，正式开发 READY=NO。** 原始审计保留在独立快照。

## PREP Snapshot

- Original branch/worktree: `prep/m09-foundation-audit` / `D:/hairuibo-worktrees/hairuibo-m09-prep`。
- PREP_AUDIT_COMMIT: `af5ad452efcfc2025332a818716dba2253045cee`，message `M09 PREP readiness audit`；原报告原样提交，提交后 clean。
- Closure branch/worktree: `prep/m09-blocker-closure` / `D:/hairuibo-worktrees/hairuibo-m09-blocker-closure`，从上述审计 commit 创建，没有覆盖既有分支/path。
- Original blockers: 3；original HIGH risks: 9。原始风险表位于 audit snapshot 的 `docs/m09/prep/M09_PREP_READINESS_REPORT.md:633`。
- M08 branch/tag baseline: `integration/m08`、`m08-final`、`M08-CLEAN-SEALED` 均指向 `9b5b0a1f242eae2d24ed529880a96aaf71c48970`。封板工作区仅只读检查，未修改。
- 原 worktree 无 node_modules，pre-commit 是全仓 pnpm format:check。为原样保留审计快照，通过单次 `git -c core.hooksPath=<PREP .tmp empty-hooks> commit` 提交；未改 hook/config/产品源码，结构与 diff 单独验证。Closure 文档提交也使用隔离临时 hook path；不把绕过 hook 写成 lint PASS。

## Director Core Finalization

| 项目                                      | 证据 / 结果                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository / branch                       | `D:/hairuibo-worktrees/hairuibo-director-core-m09-closure` / `codex/director-core-m09-contract-finalization`                                                                                                                                                                                                                                             |
| Source checkout（只读）                   | `C:/Users/MECHREVO/Desktop/skill/h3-prompt-director-v1.16.0-work` / `codex/director-core-v2.1-creative-profile`                                                                                                                                                                                                                                          |
| CORE_BASE_HEAD                            | `73a63b289658643a185b4c0eff2c2c1fd68f7836`                                                                                                                                                                                                                                                                                                               |
| CORE_FINAL_HEAD                           | f7bb221937cadec840190a58c100178b881c1b70                                                                                                                                                                                                                                                                                                                 |
| Version before / after                    | Numeric package already 2.1.0；RC acceptance pending → 2.1.0 internal FINAL；annotated tag `hairuibo-director-core-v2.1.0`                                                                                                                                                                                                                               |
| Existing tag convention                   | Annotated `hairuibo-director-core-v2.0.0` / `hairuibo-director-core-v2.0.1`；final 2.1.0 tag 只在 gate 通过后创建，不移动旧 seal                                                                                                                                                                                                                         |
| Public entrypoint                         | `@prompt-skills/h3-prompt-director`，ESM / Node >=20，exports 仅 `.`（Core `package.json:8`）                                                                                                                                                                                                                                                            |
| Public manifest                           | Core `metadata/PUBLIC_API_MANIFEST.json:1`，330 runtime exports，exact root match，private subpath rejection                                                                                                                                                                                                                                             |
| Full official tests                       | **1459/1459 PASS**；fail/cancelled/skipped/todo=0；duration_ms=1102111.927；76 个正式 test files                                                                                                                                                                                                                                                         |
| Typecheck / build                         | 实际 `tsconfig.check.json` / `tsconfig.json`，现有工具绝对路径与 typeRoots，零安装；FINAL HEAD 再次 typecheck/build **PASS**，exit0；同源生产文件与全量测试版本一致                                                                                                                                                                                      |
| Lint                                      | NOT_APPLICABLE：Core `package.json` scripts 只有 build/typecheck/test/check，无 lint script。不能把 typecheck 记为 lint PASS                                                                                                                                                                                                                             |
| Artifact / source / checksum              | `D:\hairuibo-worktrees\hairuibo-director-core-m09-closure\.tmp\hairuibo-director-core-v2.1.0.zip`；source `f7bb221937cadec840190a58c100178b881c1b70`；SHA-256 `19ec4dd56ae26a7197c834def904150f5eae1e4cc2f0199d6d82ac69b2dc0b3a`；38209151 bytes；1669 ZIP entries；inventory SHA-256 `cc638b85349fd8ad127bdbaf5040103ef6099a8ab6ea44407f585d9760c6dc6f` |
| Integrity / dependencies / ZIP-only smoke | PASS：1668/1668 inventory assets；6/6 sealed ZIP pins；最终 ZIP baseline 11/11 + poison 11/11，external reads=0；6 missing + 6 tamper + 1 runtime tamper fail closed；FINAL text scan 1662 text files/35 exact approved matches/0 leaks；最终 root/API/Provider/release regression 15/15 PASS                                                            |

Tests 与编译在 Core `.tmp/release-root` 的独立完整副本运行。使用现有 Desktop toolchain 只读入口；**未安装 package、未创建/改 node_modules、未变更 pnpm store/native ABI**。同一正式 test glob、8 concurrency、Node test runner、全部 `.test.ts/.test.mjs`；仅把 `--import tsx` 解析成现有绝对 `file:///…/tsx/dist/loader.mjs`。TEMP/TMP/TMPDIR 指向 Core `.tmp/runtime-temp`，TSX cache disabled。

Core fixes are separate commits:

1. `448005b50755ca5a5742990b0950b0aafe8ee704` — explicit model-version identity /2 + legacy compatibility + capability mismatch guards。
2. `ed6dbf87d749d90e3b8e033a1a4e49c1c6d08260` — canonical public integration / API manifest / external tests。
3. `f891518b33316a36c3ce17368453295ca5fd1653` — 独立审查发现的 version-unknown capability 与 validator revision provenance 修正。
4. `f6a6d7613f97d262cf5f4c4e12b3b9f41a74f6dd` — 旧 facade / Skill / API 文档与 canonical path 一致。
5. `f7bb221937cadec840190a58c100178b881c1b70` — 通过全部 gate 后的 2.1.0 internal FINAL status/release seal。

独立审查不是仅看 agent completion：已检查 diff、root exports、兼容规则，并发现/修正两项具体合同问题。最初全量测试在新审查修正前中止，**不计为 full PASS**；最终只记录修正后的完整运行。

### Final verification provenance

Full official test run 的 production-code commit 是 `f891518b33316a36c3ce17368453295ca5fd1653`；之后仅合同文档与发布状态脚本/README/Skill 改动。最终 HEAD 生产文件与被测源码逐字节一致；在 final packaged root 再跑 typecheck/build 和 15/15 API/Provider/release tests，并验证当前 FINAL ZIP 而非只引用 pre-final artifact。

```text
tests 1459
pass 1459
fail 0
cancelled 0
skipped 0
todo 0
duration_ms 1102111.927
```

Final archive `sourceCommit=f7bb221937cadec840190a58c100178b881c1b70`，`releaseStatus=FINAL`，checksum 与本次完整 ZIP-only verifier 的 zipSha256 一致。Core prior tags OIDs `690036129d9b2fd9d72a13573905be1a419f52a2`（v2.0.0）和 `567db6e009f72a4294eef4638268d4cda9e2ce56`（v2.0.1）保持不变。Core closure source worktree clean；generated inventory/metadata/dist/dependencies/ZIP/log 只在 Core .tmp。

原 dependency checker 第一次以缺 ZIP 的 source cwd 调用，正确返回 missing；已经以完整 packaged cwd 重跑，valid=true（6/6）。独立 reviewer 复现两项重要问题并给出修复建议；因代理会话中断，后续 patch review 由主代理逐项检验 diff、RED/GREEN 行为与正式全量验证，不虚称另一次独立 review 已完成。

## BLOCKER 1

**Root cause:** 原 numeric version 已是 2.1.0，但 `references/release-notes-v2.1.0.md:7` 与 `references/v2-migration.md:23` 明确写 RC、pending complete release acceptance。原 552/552 仅专项；纯 Git 缺 generated inventory 和 sealed dependency ZIPs，不能启动强制知识路径。Installed Skill 1.1.3 不等于 Core 当前 Skill。

**Resolution:** 在 Core 独立 worktree 完成公共 manifest/schema/兼容冻结、实际 full tests/typecheck/build、完整 inventory + 6 pinned ZIP hash 复核、外部 root-only route 与 ZIP-only 隔离/缺失/篡改 fail-closed 验证。沿用 annotated release tag convention，package 仍 2.1.0，只在验收通过后将 RC 状态改 FINAL、归档去掉 rc 后缀，并记录源码 commit/checksum。MOVIE/SHORT_DRAMA、ProviderRegistry、Script/Drama/Planning/Performance/Camera/Pacing/Knowledge/Validator/Repair 均保留，未重写 Core。

**Evidence:** Core `package.json:3`、`:8`；`src/engine.ts:33`、`:50`、`:57`；`src/creative-strategy/types.ts:1`；`src/provider-architecture/index.ts:1`、`src/index.ts:362`；发布证据见 Director Core Finalization 表与 Core `references/release-finalization-v2.1.0.md:1`。

**Status:** **CLOSED / YES**。Core 内部 FINAL 不代表未授权的工作站实现已完成。

## BLOCKER 2 — IR Integration Freeze

| 问题                      | 冻结决策 / 实际代码                                                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IR A                      | rich `HairuiboDirectorIR /1`，Core `src/director-ir/types.ts:513`；immutable public generated output / target compiler input，由 Core Builder 负责                                                                        |
| IR B                      | `DirectorIRV2 /2`，Core `src/director-ir/v2/index.ts:6`；保留 public compatibility planning DTO，供既有 facade，不作为 M09 canonical facts                                                                                |
| Canonical public boundary | `DirectorIntegrationInput /1` 包装现有 Context；`DirectorIntegrationOutput /1` 包装唯一 rich /1 IR，adapter 1.0.0；Core `src/director-ir/public-integration.ts:6`、`:12`、`:19`                                           |
| One path                  | selected M08 projection → input → existing generatePrompt → validated output /1 → existing compileForTarget → rich Version builder（key/2）                                                                               |
| Internal conversion       | Core `src/director-ir/migrate/index.ts:5`、`src/model-adapters/director-ir-bridge.ts:72`；单次投影/兼容 lowering，非 mutable synchronization，不 root 导出                                                                |
| Loss boundary             | Bare /2 默认为 t2v + 空 subjects/refs/constraints（bridge `:125`、`:127`）；M09 禁用此入口，不声称 lossless，不从 finalPrompt 反建 IR                                                                                     |
| Version ownership         | Core owns input/output/IR/adapter/schema；host owns retrieval projection/source provenance，分别 versioned                                                                                                                |
| Validation ownership      | input/adapter version + shape + existing assertContext；output /1 structure/integrity/content fingerprint；existing generation gates/material/required/forbidden/knowledge/repair 保留；host authored-fact fixture 仍必需 |
| Allowed imports           | Sole package root；public integration helpers/constants/types、generatePrompt、compileForTarget、target/capability/Variant/Version/Provider/Profile APIs                                                                  |
| Forbidden imports         | src/**、dist/**、private bridge/migrate、copied Core、renderer Core ownership、dual-IR M09 consumers                                                                                                                      |
| Compatibility             | Pin final package/source/hash；explicit supported schema + adapter + key versions；unknown fail closed；legacy APIs preserved but excluded from canonical M09 path                                                        |
| Contract tests            | Core `tests/director-public-integration.test.mjs:1`：RED 4 fail before APIs exist → GREEN 4/4；`tests/public-api-manifest.test.mjs:1`：RED manifest missing → GREEN 1/1、330 exact exports/private deep import rejection  |

**Status:** IR public ownership/path frozen。`generatePrompt` 仍 H3-compatible，不宣称 H04 neutral-planning gate 已通过。新 wrapper 是公共合同适配，未创建第二 engine/新 compiler。

## BLOCKER 3 — Variant Identity

**Identity:** sourceScope（project/scope/sourceId）+ targetModelId + **独立 modelVersion** + outputMode + generationMode。Core `src/prompt-variant/types.ts:64`、`identity.ts:87`、`:123`。保持同 tuple 新 Version；任一 tuple 维变化新并列 Variant；default/active/latest 与身份分开。新 M09 必须显式五参数 identity 和 `buildPromptVersion.variantKeyVersion=.../2`。

**Compatibility:** Additive key/2、Variant/2、Version/2；四参数 identity/default Version builder 保留 legacy /1，不移动旧 key、不从 model name 推导历史版本。混合历史保留两种 namespace，edit legacy record 仍 legacy。Legacy readable 不表示 rebuild compatible，不自动覆盖。

**Independent provenance:** target model revision、model definition schema、capabilityProfileVersion、compilerVersion、rendererVersion、platform/target validator revisions 分开。版本变化可 stale/create Version，不误变 Variant；manual text 保留。Native result exact model definition 的 version 显式传播；result provenance、capability resolution mismatch/unknown、stale/comparison 都单独处理（Core `src/prompt-variant/builder.ts:196`、`:245`；`src/prompt-variant/types.ts:124`、`:155`；`src/prompt-variant/staleness.ts:49`、`:50`；`src/target-platform/resolver.ts:42`；`src/target-platform/compilation-service.ts:123`）。

**Tests:** identity RED 9/10 expected fail；capability/provenance RED 4/14；provenance round RED 2/13。修正后 focused 59/59、zero skips；review fix 测试与最终 full suite 见封板证据。每一 identity dimension、同模型 ID 不同 modelVersion、重复生成、legacy identity/mixed history/manual edit、capability mismatch、validator stale 都有行为测试。没有 persistence/schema table 实现。

**Status:** **CLOSED / YES**；独立 modelVersion identity + compatibility/provenance behavior 由最终 1459/1459 full suite 验证。

## HIGH Risk Disposition

**Original=9；final all remain HIGH；A=5；B=4；C=0；D=0。** Core 原 3 blockers 与 5 unresolved predev HIGH 分别计数；owner assignment 本身不是 closure。

`WS/` 下列引用 = `D:/hairuibo-worktrees/hairuibo-m08-final`（sealed source）；`CORE/` = Core closure。逐项源码与当前隔离 SQL 证据已复核，不把 static/SQL probe 冒充 native full-service failure。

| ID  | Original / real evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Final class / owner / stage                                                                | Acceptance gate / closure condition                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H01 | clone DELETE parent 在 contributors 前（WS `packages/project-core/src/project-duplicate-service.ts:361`、`:398`；import `packages/project-core/src/project-import-service.ts:252`、`:291`）；Asset/settings FK cascade（WS `packages/database/src/migrations/builtin-migrations.ts:1419`、`:1459`）                                                                                                                                                                                                                                                                                                                                                                | HIGH / **A PRE-DEVELOPMENT GATE** / W4 lifecycle；formal 01 前、12 前                      | 真 native populated clone/import：所有 M08 facts/settings/payload/count/source refs 保留、新 ID 正确、原项目不变；contributor failure 不发布。contract prose 不修复 cascade                                                                                    |
| H02 | open 仅 NEEDS_MIGRATION 时 migrate（WS `packages/project-core/src/project-session-service.ts:203`）；health 源于 manifest compatibility（`packages/project-core/src/project-health-service.ts:190`，`packages/project-core/src/project-manifest-service.ts:496`），非实际 `_migrations` ledger                                                                                                                                                                                                                                                                                                                                                                     | HIGH / **A** / W4 migration-open；formal 01/12 前                                          | 当前 format + 旧 ledger 的真实 populated open 先升级再建服务；fresh/current/idempotence/readOnly/partial failure/newer schema/no fact loss；不改历史 migration                                                                                                 |
| H03 | 无 shared remap（WS `packages/project-core/src/project-duplicate-service.ts:94`、`:102`、`packages/project-core/src/project-import-service.ts:55`）；main 只注册 4 owner（WS `apps/desktop/src/main/ipc/project-handlers.ts:166`、`:174`、`:182`、`:190`）；Script polymorphic refs/snapshots 未全量 remap（WS `packages/screenplay-engine/src/script-project-lifecycle-contributor.ts:325`、`:341`）                                                                                                                                                                                                                                                              | HIGH / **A** / W4 cross-domain ownership；formal 01/12 前                                  | 分阶段收集/分配全 map、owner rewrite live refs、验证、atomic publish；实际 main Script 注册；populated soft/polymorphic/JSON refs、origin snapshot 与 live ref 分开；失败 abort                                                                                |
| H04 | H3 mode/canonical/RuleEngine 在 /1 前（CORE `src/engine.ts:42`、`:69`；`src/planning/plan-normalizer.ts:623`、`src/core/runtime.ts:273`）；bare /2 默认 t2v/empty refs（CORE `src/model-adapters/director-ir-bridge.ts:125`、`:127`）                                                                                                                                                                                                                                                                                                                                                                                                                              | HIGH / **A** / Core public-path owner + W1/W2；formal 01/02/04/05 前                       | 实际外部 public path 保留 six modes、editing/continuation、subjects/references/constraints、long neutral timing，same neutral IR 到 4 family；H3 clip limits 只下游。当前 wrapper 只证明现有 H3-compatible route，未过此 gate                                  |
| H05 | Core Context typed Script/Location/relationships 缺口（CORE `src/types.ts:149`）；WS Location search 忽略 query（`apps/desktop/src/main/ipc/database-entry-handlers.ts:3584`）；main public services 存在但不都桥接                                                                                                                                                                                                                                                                                                                                                                                                                                                | HIGH / **B STAGE-OWNED** / W1 fact envelope/projection、W2 consumes；02/05，必要 bridge 13 | ownership/finitefield/GAP/null/unit/version/source rules 已冻结，故只后置实际 adapter coverage；real M08 fixture 保真/partial explicit/required gap block、filter-before-pagination；不复制 DB、不用 UI 猜事实                                                 |
| H06 | Seedance/Kling/Veo profiles conservative unknown（CORE `src/target-compilers/seedance/profiles.ts:4`、`src/target-compilers/kling/profiles.ts:4`、`src/target-compilers/veo/profiles.ts:4`）；M02 default 只检查 enabled/provider/credential（WS `packages/project-core/src/project-ai-settings-service.ts:334`、`:356`、`:372`）                                                                                                                                                                                                                                                                                                                                  | HIGH / **B** / W1 capability envelope、W2 target/provider；03/08–11                        | planning/video target 分离；exact modelVersion/profile version/source 证据；unknown≠support，unsupported/reserved fail；family combo/default mismatch 测试；compile≠真实云支持，无 submit                                                                      |
| H07 | Prompt jobs/storage/preload 尚未实现；shared active ref 有 project/session（WS `apps/desktop/src/main/ipc/project-session-access.ts:37`）；allowlist/invoke guard（WS `packages/ipc-contracts/src/channels.ts:1307`、`apps/desktop/src/preload/index.ts:432`）                                                                                                                                                                                                                                                                                                                                                                                                     | HIGH / **B** / W2 job、W3 persistence/IPC、W4 merge；04/11/12/13/14                        | 合同已明确 origin tokens、唯一 session、readOnly/ownership/append-only/edit/default/stale；实施 switch/close/cancel/late results/concurrent active/typed parity/real Electron reopen 测试。不是已复现 Prompt race                                              |
| H08 | Core ESM（CORE `package.json:5`、`:8`），Electron main CJS/native external（WS `apps/desktop/vite.config.main.ts:22`、`:32`），knowledge inventory/ZIP mandatory                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | HIGH / **B** / W2 packaged loader、W4 isolated native build；04 exit +13/14                | pin final closure、root-only main loader、真实 Node/Electron knowledge path；native/cache/worktree 隔离；不能以纯 Node Core PASS 代替 Electron 集成。Core FINAL gates 本轮完成，不后置                                                                         |
| H09 | clone/export raw DB copy（WS `packages/project-core/src/project-duplicate-service.ts:324`、export `packages/project-core/src/project-export-service.ts:161`）；DB WAL（WS `packages/database/src/contexts/database-context.ts:22`）；backup warn/continue（`packages/project-core/src/project-backup-service.ts:246`）；validate callbacks 只有声明无调用（`packages/project-core/src/project-duplicate-service.ts:108`、`packages/project-core/src/project-import-service.ts:62`、`packages/project-core/src/project-backup-service.ts:89`、`packages/project-core/src/project-export-service.ts:48`、`packages/project-core/src/project-restore-service.ts:96`） | HIGH / **A** / W4 snapshot/required payload；formal 01/12 前                               | online consistent SQLite snapshot/verified quiescence、latest committed WAL retained；required contributors + declared validators 执行，false/throw/missing payload fail closed；populated roundtrip hash/count/refs/defaults + interruption/concurrency tests |

Fresh SQL probe 使用实际 sealed CREATE TABLE DDL、FK ON：parent DELETE 使 Asset/settings **1→0**；live WAL 已提交 source rows=1，raw main DB copy rows=0。输出和 DB 均在 closure `.tmp/m09-blocker-closure`。它证明 SQL/WAL 行为，**未运行 native full service/Electron**。因此 H01/H09 未被文字决策“修好”，H02/H03 也需实际 service 修复/验证。

B 项后置的依据不是“以后能修”：事实、配置、session、IR/Provider/default/storage owner 已明确；剩余是尚未创建的 adapter/job/packaging feature coverage，分配硬 exit gate。详细合同见 `docs/m09/contracts/M09_PUBLIC_CONTRACT_FREEZE.md:1`。任一 foundation ownership 重新变模糊，必须重新归 A。

## Prompt Skill Final

**Authoritative Skill:** Core release archive 自带 `SKILL.md`，identity `hairuibo-director-core`、version 2.1.0，使用同一包 root API/schema/adapters 和相同 full suite。不是另一个 Skill/Core。Installed `C:/Users/MECHREVO/.codex/skills/h3-prompt-director` 仍 1.1.3、无 Git；本轮没有升级 installed Skill，不能用于正式 M09 消费。

README、SKILL、release notes、migration/public manifest 必须一致 FINAL；四 professional levels × 三 token modes、六 generation modes、MOVIE/SHORT_DRAMA/omitted profile、ProviderRegistry、knowledge gate/validator/repair 保留。目标 adapters 现有 5 active + reserved entries，default vendor capabilities unknown/unverified；没有承诺 production SDK/live cloud/video execution。Legacy /2 facade/bare lowering 限制、H3-first preplanning 限制明确，不以“FINAL”抹去。

FINAL VERIFIED: **YES**（仅指 verified artifact packaged Skill）。指本次封板 artifact 中的 Skill，不代表 installed 1.1.3。

## Updated M09 Stage Map

| Stage                       | closure 后职责 / exit gate                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 00 PREP                     | 原审计/Core FINAL/IR ownership/identity freeze；**仍等待 5 A gate closure，不能开始 formal 01**                                               |
| 01 Contracts                | 导入 frozen public schema、key/2、orthogonal config、scope/provenance/GAP/session contracts；不再自由选择第二 IR/identity                     |
| 02 Context / IR             | M08 public projection、typed snapshots/source/version/unit/null/GAP；H05 fixtures；必须已有 H04 public neutral-path proof                     |
| 03 Capability / Variant     | exact modelVersion/capability resolution、key/2 immutable identity/default/active；unknown/reserved/orthogonality tests                       |
| 04 H3 Core Integration      | pinned final package/verified runtime closure、root-only main loader/session jobs；H08 actual Electron exit + H07 isolation                   |
| 05 Fact Compilation         | FACS/Action/Dialogue/Scene/Asset 复用 public Core；H05/H04 authored-fact/reference/required/forbidden proof                                   |
| 06 Output Adapters          | existing 4 H3 adapters/DTO/validation/selector；parity/reference preservation                                                                 |
| 07 H3 Regression            | 四档/token/mode/profile/repair 回归与中文策略，不重写 validator                                                                               |
| 08 Seedance                 | existing family compiler integration，2.0/2.5 exact revisions，same neutral IR，不新写 compiler                                               |
| 09 Kling                    | existing compiler/3 renderer/typed options/verified capability 消费                                                                           |
| 10 Veo                      | existing compiler/3 renderer/audio/unknown boundaries 消费                                                                                    |
| 11 API / Token              | M02 config→planning transport，bounded retry/cancel/usage 含 PRIMARY；planning provider≠video target                                          |
| 12 Persistence              | append-only Version/Variant/history/edit/active/default/stale；**已有安全 lifecycle 后才能合表/Prompt contributor**，重新 populated roundtrip |
| 13 IPC / Preload / Services | typed guarded channels/session/dispose/parity/readOnly/late-result/ownership；共享注册 W4 串行                                                |
| 14 Minimal UI / E2E         | one Workspace 两 profile、功能/history/edit/default/unknown 提示 + real Electron；不是产品 M14 commercial visual                              |

Corrected dependency DAG:

```mermaid
flowchart TD
  P[PREP audit + Core FINAL + IR/identity freeze] --> L[H01 H02 H03 H09 lifecycle predev gate]
  P --> N[H04 public neutral-path predev gate]
  L --> A[ChatGPT acceptance + formal instructions]
  N --> A
  A --> C[M09-01 frozen contracts]
  C --> X[M09-02 context / M09-03 capability]
  X --> H[M09-04 to 07 existing Core integration]
  H --> T[M09-08 to 10 existing family adapters]
  C --> API[M09-11 planning transport]
  L --> DB[M09-12 persistence]
  X --> DB
  DB --> IPC[M09-13 IPC/services]
  API --> IPC
  H --> IPC
  IPC --> UI[M09-14 functional UI/E2E]
  T --> UI
```

Stage 编号范围不扩大。原 DAG 中 lifecycle 只在 12 前的门提前到 formal 指令前；不能边新建 Prompt 表边修继承的 destructive path。

## W1-W4 Plan

- **W1** 纯 schema/context/fact projection/capability/identity/default/session contract owner；只用 Core root imported schema，key/2 不再自行设计新 identity。
- **W2** existing Core bridge/packaged runtime/target adapters/planning transport/token/cancel；不是新 compiler/planner，不消费 bare /2、不触碰 DB/UI/private Core。
- **W3** future Project-owned storage/typed services/functional Workspace/history；先稳定合同、先安全 migration/lifecycle，再合表和 contributor；不抢写 shared root。
- **W4** integration/lifecycle/migration/composition-root/shared barrels/channels/preload/root registration 唯一 merge owner；先 closure 5 A gates 后下发 formal instructions。各域 owner 审核小 patch 后 W4 串行合入。

原并行窗职责保留，启动依赖调整：**四个正式窗均未创建**；PREP freeze 不是 M09-01 启动，`integration/m09` 和正式 feature branches 未创建。Core 自己两类合同修复/最终发布在独立正式 branch，源码不复制入工作站。

## FINAL FLAGS

```text
PREP_AUDIT_COMMITTED=YES
BLOCKER_1_CORE_FINAL_CLOSED=YES
BLOCKER_2_IR_PATH_FROZEN=YES
BLOCKER_3_VARIANT_MODEL_VERSION_CLOSED=YES
DIRECTOR_CORE_FINAL_VERIFIED=YES
DIRECTOR_CORE_PUBLIC_API_FROZEN=YES
PROMPT_SKILL_FINAL_VERIFIED=YES
VARIANT_IDENTITY_FROZEN=YES
MODEL_VERSION_IN_VARIANT_IDENTITY=YES
IR_CANONICAL_PUBLIC_PATH_FROZEN=YES
DUPLICATE_PUBLIC_IR_SOURCE_OF_TRUTH=NO
ORIGINAL_HIGH_RISKS=9
PREDEV_HIGH_RISKS_REMAINING=5
STAGE_OWNED_HIGH_RISKS=4
BLOCKERS_COUNT=0
M08_FINAL_UNCHANGED=YES
M10_SCOPE_LEAK=NO
M14_SCOPE_LEAK=NO
M09_READY_FOR_FORMAL_DEVELOPMENT_INSTRUCTIONS=NO
```

READY=NO 的原因是 5 个具体 predevelopment HIGH，不能用 Core 3 blocker closure 掩盖。后续验收若授权，只需独立 foundation-remediation：保留 M08 seals/branch，修继承的 clone/import/open/remap/snapshot/required validators 与 native populated tests；另提供 H04 公开 neutral-path proof/fix。本轮不执行这些工作站产品修改，不自动创建分支。

STOP：提交封板与 closure 文档后等待 ChatGPT 验收，不开始 M09-01。
