# M12 ComfyUI Import Report

M12 adds a single workstation-owned import ball over the real ComfyUI mirror, with two actions. ComfyUI itself remains the editor and execution UI. M12 never converts, runs or queues a workflow.

## 导入工作流 JSON

| Stage                | Implementation                                                                                                                                    | Evidence                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Native picker        | `dialog.showOpenDialog(mainWindow)`, title "导入工作流 JSON", `.json` filter                                                                      | Live: genuine dialog confirmed by UI Automation (remote runs)       |
| Verification         | M11 public `analyzeWorkflowJson` (5 MB limit, credential and prototype-key screening, verified UI/API graph structure). No second validator.      | Unit 8/8 (A04 and later)                                            |
| Format policy        | UI format only. API format is refused ("该文件是 ComfyUI 接口格式（API）工作流，暂不支持在 ComfyUI 界面中直接打开。") and never converted.        | Live refusal; no tab added                                          |
| Load                 | ComfyUI's own `app.loadGraphData(graph, true, true, name)` opens a new native temporary tab (frontends 1.28.8 live, 1.45.21/1.49.6 source review) | Live: `核心节点测试` tab added and confirmed                        |
| Confirmation         | OPENED only if ComfyUI's store reports the name as active, exactly one tab was added, and node ids are identical                                  | Unit and live                                                       |
| Missing nodes        | The graph still opens like a native drop, with a visible warning "ComfyUI 缺少 N 种节点：…，工作流已打开，但暂时无法运行。"                       | Live (real H3 graph on 0.3.67)                                      |
| Native drag-and-drop | Untouched; M12 intercepts nothing in the mirror                                                                                                   | Not exercised via OS drag (outside the approved computer-use scope) |

## 导入完整工作流包 (M11 directory package)

| Stage                       | Implementation                                                                                                                                                                                  | Evidence                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Native picker               | Folder dialog "导入完整工作流包（选择工作流导出文件夹）"; directory only, no ZIP                                                                                                                | Live: genuine dialog; cancel gives no false result                                                   |
| Integrity                   | M11 public **`verifyWorkflowPackage`**: manifest/checksums, every file's size and SHA256, membership, symlink/junction and traversal. Every used file is re-hashed against that listing.        | Unit (tampered, added, missing, junction); live tampered refusal; all 5 physical M11 packages verify |
| Scope                       | `hairuibo-h3-ui/1` UI-format ComfyUI units only; `MiniMaxH3ImageToVideo` graph; image media only                                                                                                | Unit (other adapters and video refused)                                                              |
| Prompt Version preservation | The bound positive and negative prompt widgets must equal `prompt.txt` / `negative_prompt.txt` byte for byte; nothing is substituted                                                            | All 5 physical packages pass; unit mismatch refused                                                  |
| Asset references            | Each material binding must reference a package material at `hairuibo/<exportId>/images/<file>` whose SHA256 matches                                                                             | Unit; physical i2v package                                                                           |
| Target capability           | All node types are checked against the real frontend before any upload. Missing types → "当前 ComfyUI 缺少工作流所需的节点，未打开任何工作流。"                                                 | Live on 0.3.67: t2v and i2v refused **before upload** (`api/view` 404 before and after)              |
| Upload                      | Exact bytes via ComfyUI's `api/upload/image` (`type=input`, `overwrite=false`) through the mirror session; the staged file is re-downloaded and SHA256-checked; ComfyUI's returned name is used | Unit (renamed staged file, corrupt and denied uploads open nothing)                                  |
| Rewrite                     | Only the M11 material-binding paths are set to `subfolder/actualName`                                                                                                                           | Unit                                                                                                 |
| Open                        | Each unit in `segments.json` order as its own native tab `哈睿波特 <id8> · NN`; a final read-back of ComfyUI's store downgrades replaced tabs to `MULTI_OPEN_UNSUPPORTED`                       | Unit (t2v 3 tabs in order; tab-replacing frontend never reported as success)                         |

## Truthful outcomes

`SUCCEEDED` only when every unit is read-back confirmed. `PARTIAL` lists per-unit reasons; `FAILED` gives the specific Chinese reason; `CANCELLED` is never a success. A reload, endpoint change or cancel during an import ends it with `TARGET_CHANGED` or `CANCELLED`. One import runs at a time.

## Live H3 package open

**NOT_TESTED live.** The user's remote ComfyUI 0.3.67 lacks the core nodes these graphs need: `MiniMaxH3ImageToVideo`, `ComfyMathExpression`, `ResolutionSelector`, and `CLIPLoader` type `minimax`. This is a user-environment compatibility note and is out of M12 scope ([M12_REMOTE_COMFYUI_COMPATIBILITY.md](M12_REMOTE_COMFYUI_COMPATIBILITY.md)). M12 correctly refuses the import there, and no success is claimed.
