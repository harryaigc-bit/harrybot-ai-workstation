# M12-A07 Import status system

Feedback is minimal and Chinese, and appears only inside U3 beside the ball. Success is shown **only** after Main returns an outcome built from ComfyUI's own read-back (A04–A06). Choosing a file, verifying or uploading is never shown as success.

## States

| State                           | Where                              | Chinese text                                                                                                                       |
| ------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Preparing (dialog open)         | progress pill                      | "准备导入（1/N）" + "请在系统对话框中选择 .json 文件…" / "请在系统对话框中选择工作流包文件夹…"                                     |
| Verifying                       | progress pill                      | "正在验证文件（2/N）"                                                                                                              |
| Uploading (package with images) | progress pill                      | "正在上传素材（3/4）"                                                                                                              |
| Loading into ComfyUI            | progress pill                      | "正在加载工作流（N/N）"                                                                                                            |
| Cancel button during import     | progress pill                      | "取消导入"                                                                                                                         |
| Success                         | result card, auto-closes after 6 s | "导入成功" + "导入成功 · 已在 ComfyUI 中打开 N 个工作流，请在 ComfyUI 的工作流标签中切换。"                                        |
| Failure                         | result card, stays until closed    | "导入失败" + the specific reason (for example "工作流文件无效，请检查 JSON 格式。")                                                |
| Partial                         | result card, expanded by default   | "部分导入失败" + "部分工作流未成功打开，请查看失败原因。" + "已打开 X 个，失败 Y 个" + per-workflow reasons ("查看/收起失败原因")  |
| Unavailable                     | short note beside the ball         | "未连接 ComfyUI，暂时无法导入" / "正在等待 ComfyUI 页面就绪，暂时无法导入" / "正在导入，请稍候"                                    |
| Connection                      | U3 card (only while not connected) | "尚未配置 ComfyUI", "正在连接 ComfyUI…", "无法连接到 ComfyUI", "ComfyUI 拒绝了访问", plus "连接 ComfyUI" / "重新连接" / "更换地址" |

The progress steps come from Main (`hairuibo:workflow:comfyui-import-progress`) as the real flow advances. Their order and step counts are fixed by `COMFY_IMPORT_STEPS`.

## Verification

| Check                                              | Result                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overlay.dom.test.ts` (jsdom, real overlay module) | 6/6: one ball with the Chinese label at the lower-right frame; click opens the two-item menu (EXPANDED) and Escape closes it; drag clamps to 16 px, opens no menu and never imports; disabled click shows the Chinese reason; every progress step shown, with **no success before the outcome**; partial card expanded with reasons; failed card; close |
| `comfyui-page.test.tsx` (jsdom, React)             | 4/4: U3 rectangle reported; unconfigured card with only the address entry; Main's Chinese validation error shown; connecting, unreachable and access-denied cards with reconnect; no card once connected; mirror hidden on unmount                                                                                                                      |
| `apps/desktop` full vitest                         | **522/522**, 58 files, exit 0 (`.tmp/m12/logs/a07-desktop-tests.log`); typecheck and eslint exit 0                                                                                                                                                                                                                                                      |
