# 视频生成与恢复

## 作品集怎么提交

1. 打开目标作品和场次，选择单段、多段或整场。左侧核对每段已采用的提示词、人物和参考素材。
2. 打开预览，核对提示词版本、参考图片、视频与声音、首尾帧、画幅和当前套餐。缺少已采用提示词或引用失效可以按预览定位到分段。
3. 连接计划使用的 ComfyUI 或通过 Colab 准备云端运行时。确认套餐的模型和节点就绪，再点生成。
4. 在工作流或作品集看任务状态。成片返回后从作品集播放。

[提交预览](../../apps/desktop/src/renderer/portfolio/portfolio-video-preview.tsx) · [作品集视频入口](../../apps/desktop/src/renderer/portfolio/portfolio-video.tsx)

## 套餐与云端流程

- H3 多参考套餐允许绑定图片、视频和音频，预览限制为 9 张图片、3 段视频、3 段音频。
- Wan 2.2 5B HD 允许文本或单张首帧图。多参考任务在预览中会给出套餐提示。
- H3 的其他档位、模型清单和超分能力以当前套餐定义为准。提示词页的目标模型，和云端实际使用哪个 ComfyUI 套餐，分别在两个入口配置。
- Colab 服务管理会话、Google Drive 模型复用和隧道。就绪检查读取远端节点和模型选项。Main 读取已绑定的本机资产版本、构建工作流图并提交。选定的 HD 工作流在云端完成超分，再导入返回的视频文件。

[Colab 套餐定义](../../packages/ipc-contracts/src/colab.ts) · [远端模型与 Drive](../../apps/desktop/src/main/colab/colab-models.ts) · [就绪校验](../../apps/desktop/src/main/colab/colab-readiness.ts) · [视频执行](../../apps/desktop/src/main/colab/colab-video-runner.ts)

## 断线或回执丢了怎么办

保持原作品和原 ComfyUI 实例，重连后先查看旧任务。Main 在项目 SQLite 记录本地任务 ID、运行实例和输出计划，以原 ID 查队列或历史。提交请求使用单次 HTTP POST，回执不明时保留原任务继续核对。作品集按任务 ID 关联成片，同一任务重复汇报时沿用稳定的片段标识。

项目里的媒体资产与作品集的任务、播放片段状态目前分开保存。看到成片资产但任务列表或播放入口缺失时，核对 Main 的任务记录和 Renderer 的作品集状态。

[单次提交实现（主分支）](https://github.com/harryaigc-bit/hairuibot-ai-workstation/blob/fe21408404a4210b0906c4b474b88cfd266e3ef3/apps/desktop/src/main/comfyui/comfy-video-submit.ts) · [作品集恢复](../../apps/desktop/src/renderer/portfolio/portfolio-video-recovery.ts) · [作品集成片记录](../../apps/desktop/src/renderer/portfolio/portfolio-video-clips.ts)
