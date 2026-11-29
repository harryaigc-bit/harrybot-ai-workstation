# M12-A04 Import workflow JSON

"导入工作流 JSON" now runs end to end in Main.

## Flow

1. The overlay menu calls `hairuibo:workflow:comfyui-import-json`. Main accepts it only from the overlay view and refuses it unless the mirror is CONNECTED, the real frontend is ready, and the mirror URL is on the endpoint origin.
2. **Native file picker.** `dialog.showOpenDialog(mainWindow, { title: '导入工作流 JSON', filters: ComfyUI 工作流 JSON (.json) })`. Cancelling returns CANCELLED, which is never success.
3. **Validation.** Main reads the file (5 MB limit) and calls M11's public `analyzeWorkflowJson`, the same verified UI/API graph validator plus credential and prototype-key screening; there is no second validator.
   - API format → `API_FORMAT_UNSUPPORTED`, shown as "该文件是 ComfyUI 接口格式（API）工作流，暂不支持在 ComfyUI 界面中直接打开。". It is never converted.
   - Invalid JSON → "工作流文件无效，请检查 JSON 格式。"
   - Not a ComfyUI graph → "文件不是 ComfyUI 工作流。"
   - Credentials, executable nodes or limits → "工作流包含危险字段或凭据，请移除后再导入。" (or the analyzer's own Chinese detail)
4. **Load into the real frontend.** Main runs the fixed bridge script: unique tab name derived from the file name; `app.loadGraphData(graph, true, true, name)`. In frontend 1.45.21 this creates a native temporary workflow and opens a **new native ComfyUI tab**.
5. **Confirmation.** The result counts as OPENED only if ComfyUI's own workflow store reports that name as the active workflow, exactly one tab was added, and the configured node ids equal the source ids. Missing node types are reported as a warning ("已打开，但 ComfyUI 缺少 N 种节点：…"); ComfyUI's own missing-node dialog stays native.
6. Native ComfyUI JSON drag-and-drop onto its canvas is untouched; the workstation intercepts nothing in the mirror.

Revision, origin and cancellation guards run before and after every await. A reload or endpoint change ends the import with `TARGET_CHANGED`. Only one import runs at a time (`IMPORT_BUSY`).

## Files

- `apps/desktop/src/main/comfyui/comfy-import-service.ts`: JSON flow and the shared run/guard/progress core.
- `comfy-graph.ts`: the shared `ComfyImportError` and graph helpers.
- `comfy-handlers.ts`: service wiring, the native dialog, and the `import-json` and `cancel-import` overlay channels.
- `testing/comfy-fixtures.ts`: **authored** fixtures, with a VM-sandboxed stand-in frontend that runs the real bridge scripts.

## Verification

| Check                                                 | Result                                                                                                                                                                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `comfy-import-service.test.ts` (JSON)                 | 7/7: confirmed native tab; API refusal with nothing loaded; invalid, foreign and credential JSON; dialog cancel; not connected or frontend not ready; frontend without workflow store → `TARGET_LOAD_UNSUPPORTED`; safe tab names |
| `apps/desktop` full vitest                            | **495/495**, 55 files, exit 0 (`.tmp/m12/logs/a04-desktop-tests.log`)                                                                                                                                                             |
| desktop typecheck, eslint (`src/main/comfyui`), build | exit 0 (`a04-build.log`)                                                                                                                                                                                                          |

Live JSON import into the real Comfy Desktop instance (valid and invalid files, native dialog) is verified in A10.
