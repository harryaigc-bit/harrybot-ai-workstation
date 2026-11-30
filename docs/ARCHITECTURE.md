# 应用架构

哈睿波特是 Electron 桌面应用，界面使用 React，工作区使用 pnpm 管理。桌面包负责窗口、平台权限、对外服务连接和跨模块协调。领域规则、服务和持久化分别由业务包承担。

## 应用入口

```mermaid
flowchart LR
    Renderer["Renderer：工作站页面"] --> Preload["Preload：类型化 API"]
    Preload --> Main["Main：IPC、会话和授权"]
    Main --> Domains["业务服务：读写领域记录"]
    Domains --> Data["项目 SQLite、媒体和版本"]
    Main --> External["模型、ComfyUI、Colab"]
    Main --> Library["参考资料库"]
```

- [Main 启动](../apps/desktop/src/main/index.ts) 解析数据目录，注册协议和 IPC，准备默认工作区，然后打开窗口并接入 ComfyUI。
- [Preload](../apps/desktop/src/preload/index.ts) 暴露渲染端调用的 API。[IPC 合同](../packages/ipc-contracts/src/) 定义通道和请求响应类型。[Main IPC 注册](../apps/desktop/src/main/ipc/handlers.ts) 接入各业务模块。
- [U1 模块注册](../apps/desktop/src/renderer/shell/modules.tsx) 声明提示词、写作台、角色库、作品集、数据库、工作流、ComfyUI 和总设置。U2 是模块导航，U3 是模块内容，模块按自身的项目要求和挂载策略工作。

## 业务归属

| 功能                                   | 主要源码                                                                                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 项目创建、打开、备份及迁移             | [project-core](../packages/project-core/src/) · [database](../packages/database/src/)                                                                                                           |
| 作品、大纲、场次和剧本正文             | [story-engine](../packages/story-engine/src/) · [screenplay-engine](../packages/screenplay-engine/src/) · [写作台](../apps/desktop/src/renderer/writing-desk/)                                  |
| 角色、造型、场次关系和视觉素材         | [character-core](../packages/character-core/src/) · [asset-core](../packages/asset-core/src/) · [角色库](../apps/desktop/src/renderer/characters/)                                              |
| 作品集段落、参考绑定及提示词采用       | [portfolio-domain](../packages/portfolio-domain/src/) · [portfolio-production](../packages/portfolio-production/src/) · [作品集](../apps/desktop/src/renderer/portfolio/)                       |
| 提示词草稿、构建上下文、导演规划和版本 | [prompt-workspace](../packages/prompt-workspace/src/) · [prompt-engine](../packages/prompt-engine/src/) · [Main 上下文组装](../apps/desktop/src/main/ipc/prompt-context-builder.ts)             |
| 制作准备、工作流包和执行记录           | [准备情况查询](../apps/desktop/src/main/ipc/video-preparation.ts) · [workflow-production](../packages/workflow-production/src/) · [execution-production](../packages/execution-production/src/) |
| 助手会话、写作与制作工具               | [Main 助手入口](../apps/desktop/src/main/agent/) · [需求卡识别](../apps/desktop/src/renderer/codex/creative-brief-flow.ts)                                                                      |
| 参考资料、FACS 与世界观地图            | [参考库](../apps/desktop/src/main/reference-library/) · [FACS 知识](../packages/facs-knowledge-core/src/) · [地图内核](../packages/world-map-core/src/)                                         |

## 写入边界

工作区承载一个项目数据库及其作品。作品的写作、人物与制作分段通过作品和场次 ID 关联，渲染器视图再按当前模块选择数据。Main 根据活动项目处理 IPC，涉及并发更新的请求使用对应业务的修订检查。更改文件路径、引用或生成结果时，应查负责写入的服务及其测试。

项目数据来自项目 SQLite、资产版本和对应媒体。参考资料库有独立数据目录，作用是提供创作参考。外部生成服务的远端状态和本机作品集状态由视频任务恢复流程核对。[存储与参考库](reference/storage.md) · [视频生成与恢复](guides/video-generation.md)
