# Pre-M14 Final Interface Atlas

Generated from runtime evidence by `scripts/pre-m14/generate-interface-atlas.mjs` and rendered by `scripts/pre-m14/render-atlas-markdown.mjs`. The complete per-channel inventory (channel, group, action, classification, disposition, status, Preload method, handler module, Renderer use) is `PRE_M14_FINAL_INTERFACE_ATLAS.csv` in this folder.

## 1. Method (what "served" and "exposed" mean here)

- **Registry**: every channel string in `IPC_CHANNELS` (`@hairuibo/ipc-contracts`).
- **Served**: the channel is registered on `ipcMain` by one real `registerIpcHandlers()` call (dump hook in `apps/desktop/src/main/ipc/handlers.test.ts`, opt-in through `PRE_M14_ATLAS_HANDLERS_OUT`), or it belongs to `COMFYUI_CHANNELS` / `EXECUTION_CHANNELS`, which the window bootstrap (`main/index.ts`) registers and their own sealed suites cover.
- **Exposed**: the Preload method that, when called, invokes the channel (dump hook in `apps/desktop/src/preload/index.test.ts`, opt-in through `PRE_M14_ATLAS_PRELOAD_OUT`; every exposed method is called once and the channel it hands to `ipcRenderer.invoke` is recorded).
- **Bound in the current Renderer**: a Renderer source file (outside tests) that uses `window.hairuiboAPI` mentions the Preload method.

## 2. Totals

| Measure                                                                                                          | Count |
| ---------------------------------------------------------------------------------------------------------------- | ----: |
| Channels in the registry                                                                                         |   585 |
| Registered by `registerIpcHandlers()`                                                                            |   566 |
| Registered by the window bootstrap (M12 / M13)                                                                   |    11 |
| Preload methods (flattened, including nested `comfyui.` / `execution.` / `workflow.` / `prompt.` / `portfolio.`) |   577 |
| Status `BLOCKED_BY_USER_DECISION`                                                                                |     5 |
| Status `BOUND_IN_CURRENT_RENDERER`                                                                               |    66 |
| Status `DECLARED_NOT_SERVED`                                                                                     |     3 |
| Status `READY_FOR_M14_BINDING`                                                                                   |   511 |

Status meanings:

- `READY_FOR_M14_BINDING` — served, exposed through Preload, not yet used by the current Renderer: M14 binds it.
- `BOUND_IN_CURRENT_RENDERER` — served, exposed and already used by a current page.
- `BLOCKED_BY_USER_DECISION` — declared, not served: no approved design exists for it (AI writing: the approved prototype states it calls no model).
- `DECLARED_NOT_SERVED` — declared in the registry without a handler and not required by the approved UI (script autosave, see the gap register G-06b).

## 3. Groups: classification and disposition

| Group        | Classification             | Disposition            | Channels | Status breakdown                                           | Scope                                              |
| ------------ | -------------------------- | ---------------------- | -------: | ---------------------------------------------------------- | -------------------------------------------------- |
| `aiwriting`  | FUTURE_AI_INTERFACE        | REQUIRES_USER_DECISION |        6 | BLOCKED_BY_USER_DECISION: 5<br>READY_FOR_M14_BINDING: 1    | AI 写作提案（无已批准的在线模型执行路径）          |
| `app`        | APPROVED_PRODUCT_INTERFACE | KEEP                   |        1 | BOUND_IN_CURRENT_RENDERER: 1                               | 应用版本信息                                       |
| `asset`      | APPROVED_PRODUCT_INTERFACE | KEEP                   |       28 | READY_FOR_M14_BINDING: 28                                  | 资产导入与管理                                     |
| `character`  | APPROVED_PRODUCT_INTERFACE | KEEP                   |       49 | READY_FOR_M14_BINDING: 49                                  | 人物、合集与人物关系                               |
| `dbentry`    | APPROVED_PRODUCT_INTERFACE | KEEP                   |      214 | BOUND_IN_CURRENT_RENDERER: 6<br>READY_FOR_M14_BINDING: 208 | 数据库条目、分类、绑定与同步                       |
| `generation` | SEALED_PIPELINE_INTERFACE  | PRESERVE_INTERNAL_ONLY |        7 | BOUND_IN_CURRENT_RENDERER: 7                               | M13 生成执行                                       |
| `library`    | APPROVED_PRODUCT_INTERFACE | KEEP                   |       12 | READY_FOR_M14_BINDING: 12                                  | 十个数据库资料库目录与通用条目                     |
| `location`   | LEGACY_MILESTONE_INTERFACE | REMAP_TO_APPROVED_PAGE |       37 | BOUND_IN_CURRENT_RENDERER: 2<br>READY_FOR_M14_BINDING: 35  | 地点库（M07）→ 数据库模块场景库，映射待设计确认    |
| `portfolio`  | APPROVED_PRODUCT_INTERFACE | KEEP                   |       10 | BOUND_IN_CURRENT_RENDERER: 9<br>READY_FOR_M14_BINDING: 1   | 作品集与分段映射                                   |
| `project`    | APPROVED_PRODUCT_INTERFACE | KEEP                   |       26 | BOUND_IN_CURRENT_RENDERER: 3<br>READY_FOR_M14_BINDING: 23  | 项目生命周期（路径类通道见 G-02b）                 |
| `prompt`     | SEALED_PIPELINE_INTERFACE  | PRESERVE_INTERNAL_ONLY |       13 | BOUND_IN_CURRENT_RENDERER: 4<br>READY_FOR_M14_BINDING: 9   | M09 提示词工作区                                   |
| `script`     | APPROVED_PRODUCT_INTERFACE | KEEP                   |       30 | DECLARED_NOT_SERVED: 3<br>READY_FOR_M14_BINDING: 27        | 剧本文档与版本历史                                 |
| `settings`   | APPROVED_PRODUCT_INTERFACE | KEEP                   |       18 | READY_FOR_M14_BINDING: 18                                  | API 与模型设置、凭据                               |
| `story`      | APPROVED_PRODUCT_INTERFACE | KEEP                   |       43 | BOUND_IN_CURRENT_RENDERER: 2<br>READY_FOR_M14_BINDING: 41  | 故事结构（写作台故事大纲）                         |
| `work`       | APPROVED_PRODUCT_INTERFACE | KEEP                   |        4 | READY_FOR_M14_BINDING: 4                                   | 作品列表与表头（写作台 U2，G-11）                  |
| `workflow`   | SEALED_PIPELINE_INTERFACE  | PRESERVE_INTERNAL_ONLY |       14 | BOUND_IN_CURRENT_RENDERER: 9<br>READY_FOR_M14_BINDING: 5   | M10–M12 工作流与 ComfyUI                           |
| `workspace`  | APPROVED_PRODUCT_INTERFACE | KEEP                   |        3 | READY_FOR_M14_BINDING: 3                                   | 本设备界面偏好（DEC-03，不属于项目业务数据）       |
| `worldmap`   | APPROVED_PRODUCT_INTERFACE | KEEP                   |       47 | BOUND_IN_CURRENT_RENDERER: 23<br>READY_FOR_M14_BINDING: 24 | 世界地图 2D、地形绑定、导入导出                    |
| `writing`    | APPROVED_PRODUCT_INTERFACE | KEEP                   |       23 | READY_FOR_M14_BINDING: 23                                  | 写作台领域：世界观、事件、弧线、备注、总览（G-11） |

Classification vocabulary: `APPROVED_PRODUCT_INTERFACE` (the approved pages bind it), `SEALED_PIPELINE_INTERFACE` (M09–M13 contracts that stay as sealed), `LEGACY_MILESTONE_INTERFACE` (an earlier milestone interface whose approved page mapping is still to be confirmed), `FUTURE_AI_INTERFACE` (declared for AI features that have no approved execution path). Disposition vocabulary: `KEEP`, `REMAP_TO_APPROVED_PAGE`, `PRESERVE_INTERNAL_ONLY`, `REQUIRES_USER_DECISION`. Nothing is deleted or deprecated: no interface has been proven unused by a dependency review.

## 4. Declared but not served

- `hairuibo:aiwriting:edit-proposal-apply (BLOCKED_BY_PRODUCT_DECISION)`
- `hairuibo:aiwriting:edit-proposal-create (BLOCKED_BY_PRODUCT_DECISION)`
- `hairuibo:aiwriting:edit-proposal-reject (BLOCKED_BY_PRODUCT_DECISION)`
- `hairuibo:aiwriting:edit-proposal-validate (BLOCKED_BY_PRODUCT_DECISION)`
- `hairuibo:aiwriting:request (BLOCKED_BY_PRODUCT_DECISION)`
- `hairuibo:script:autosave-configure (NOT_REQUIRED_BY_APPROVED_UI)`
- `hairuibo:script:autosave-force-save (NOT_REQUIRED_BY_APPROVED_UI)`
- `hairuibo:script:autosave-get-state (NOT_REQUIRED_BY_APPROVED_UI)`

## 5. Already bound in the current Renderer

- `app`: 1 channels
- `dbentry`: 6 channels
- `generation`: 7 channels
- `location`: 2 channels
- `portfolio`: 9 channels
- `project`: 3 channels
- `prompt`: 4 channels
- `story`: 2 channels
- `workflow`: 9 channels
- `worldmap`: 23 channels

## 6. Reproduce

```bash
cd apps/desktop
PRE_M14_ATLAS_HANDLERS_OUT=<abs>/atlas-handlers.json PRE_M14_ATLAS_PRELOAD_OUT=<abs>/atlas-preload.json npx vitest run src/main/ipc/handlers.test.ts src/preload/index.test.ts
# then, from the repository root
pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/generate-interface-atlas.mjs
node scripts/pre-m14/render-atlas-markdown.mjs
```
