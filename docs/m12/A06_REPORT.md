# M12-A06 Multiple workflow handling

Every physical M11 package holds **five** generation-unit workflows, so multi-open is the normal case.

## Native-only behavior

- The workstation creates **no** tabs, workflow list, node viewer or workflow manager. Each unit is handed to ComfyUI's own `app.loadGraphData(graph, true, true, name)`. In the audited frontend 1.45.21 (read-only source review of `comfyui_frontend_package` in the Comfy Desktop install), a string name makes `afterLoadNewGraph` call `createNewTemporary` and the store's `openWorkflow`, which **appends** a native tab and never replaces an unmodified one.
- Units open sequentially in package source order (`segments.json`), named `哈睿波特 <exportId 前 8 位> · 01…NN`. Names are unique against open tabs and saved `workflows/<name>.json`.
- **Per-unit confirmation.** Each unit must become the active workflow under its name, add exactly one tab, and carry exactly the source node ids.
- **Final multi-open confirmation.** After the last unit, ComfyUI's store is read once more. Every unit confirmed earlier must **still** be an open tab. If the target frontend replaced earlier tabs, those units become `MULTI_OPEN_UNSUPPORTED` ("当前 ComfyUI 版本不能可靠地同时打开多个工作流，已停止导入。").
- **Outcome.** All units confirmed → "导入成功 · 已在 ComfyUI 中打开 N 个工作流…". Some confirmed → "部分导入失败" with per-unit reasons ("已打开 X 个，失败 Y 个"). None → "导入失败". Success is never reported for enumerated, uploaded or merely attempted graphs.
- A reload, navigation, endpoint change or cancel during the sequence ends it truthfully. Units not yet confirmed get `TARGET_CHANGED` or `CANCELLED`. A frontend that stops supporting load midway keeps already-confirmed units and fails the rest (`TARGET_LOAD_UNSUPPORTED`).

## Verification

| Check                                           | Result                                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend that replaces tabs (authored stand-in) | First unit downgraded to `MULTI_OPEN_UNSUPPORTED`, second `TARGET_LOAD_FAILED`, 0 opened, never SUCCEEDED. This test found a real defect in A05's draft logic (the final check ran only when more than one tab had been confirmed); fixed before this commit. |
| Target change after the first load              | All units `TARGET_CHANGED`, FAILED                                                                                                                                                                                                                            |
| t2v 3-unit package                              | 3 native tabs in order (from A05)                                                                                                                                                                                                                             |
| `apps/desktop` full vitest                      | **512/512**, 56 files, exit 0 (`.tmp/m12/logs/a06-desktop-tests.log`)                                                                                                                                                                                         |

The live five-tab open on the real Comfy Desktop instance is verified in A10. If the real frontend does not keep all tabs, M12 reports the limitation and does not claim success.
