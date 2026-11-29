# M12-A05 Import complete M11 workflow package

"导入完整工作流包" now imports a sealed M11 **directory** package. ZIP is not supported and not advertised.

## Flow

1. **Native folder picker.** `dialog.showOpenDialog(mainWindow, { title: '导入完整工作流包（选择工作流导出文件夹）', properties: ['openDirectory'] })`.
2. **Verification** (`comfy-package.ts`):
   - No `manifest.json` → `MANIFEST_MISSING`.
   - M11's public **`verifyWorkflowPackage`** (no duplicate verifier) checks exact file membership, sizes, SHA256, `checksums.json`, the manifest schema, symlinks and junctions, and path traversal. Any failure → `PACKAGE_INTEGRITY`.
   - Every file used afterwards is read **once and re-hashed** against that verified listing, so the bytes uploaded and opened are exactly the verified bytes.
   - Scope: every unit must be `target: COMFYUI`, `format: COMFYUI_UI`, `adapterVersion: hairuibo-h3-ui/1` (the M11 adapter emitted only for the audited H3 t2v/i2v templates). The graph must pass `analyzeWorkflowJson` as UI format and contain `MiniMaxH3ImageToVideo`. Otherwise `PACKAGE_UNSUPPORTED`. Video or audio media → `PACKAGE_UNSUPPORTED` ("当前仅支持图片参考素材。").
   - **Prompt preservation.** The `positive_prompt` binding value must equal `prompts/<id>/prompt.txt` byte-for-byte; a bound negative prompt must equal `negative_prompt.txt`. Nothing is substituted or regenerated.
   - **Media.** Each manifest material must be `inputs/images/<file>`, its `comfyUIInput` must equal `hairuibo/<exportId>/images/<file>`, its hash must match the verified listing, and it must be referenced by a material binding of its unit. Each material binding must refer to a package material. Otherwise `MEDIA_MISSING` / `PACKAGE_INTEGRITY`.
   - Units are ordered by `segments.json` (segment order, then unit order), with immutable `generationSegmentId`.
3. **Missing nodes.** Before anything is uploaded or opened, every node type is checked against the real frontend's `LiteGraph.registered_node_types`. Any missing type → `NODES_MISSING` and nothing is opened.
4. **Upload** (`comfy-uploader.ts`):
   - The exact bytes go to `POST api/upload/image` with `type=input`, `subfolder=hairuibo/<exportId>/images`, `overwrite=false`, through the mirror's own session.
   - The response must name the same subfolder. The staged file is downloaded back via `api/view` and its SHA256 must equal the package hash.
   - If ComfyUI renames the file (`name (n).png`), the **actual returned name** is used.
5. **Reference rewrite.** Only the M11 material binding paths (for example `nodes[19].widgets_values[0]` on `LoadImage`) are set to `subfolder/actualName`. No workstation absolute path or placeholder is ever written.
6. **Open.** Each unit is opened in order as its own native ComfyUI tab named `哈睿波特 <exportId 前 8 位> · NN`, with the same read-back confirmation as A04.

## Physical M11 packages (read-only)

`scripts/m12/real-package-prepare.mjs` exited 0 (`.tmp/m12/logs/a05-real-package-prepare.log`, `.tmp/m12/artifacts/a05-real-package-prepare.json`). All five physical M11 exports pass preparation: four t2v and one i2v, five units each. The i2v package has one image, `d795cde0-…-05dd14c3….png`, bound by every unit; its bytes re-hash to the manifest value. All prompt bindings equal their `prompt.txt`.

## Verification

| Check                                                                     | Result                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `comfy-package.test.ts` (authored fixtures through the real M11 verifier) | 8/8: t2v order and prompt; i2v bytes and binding; missing manifest; tampered, added and missing files; junction escape; unsupported adapter and video media; prompt mismatch; relative path                                                                                 |
| `comfy-import-service.test.ts` (package)                                  | t2v opens 3 tabs in order with original prompts; i2v uploads exact bytes once with `overwrite=false` and rewrites only the bound reference to the renamed staged file; corrupt or denied upload opens nothing; missing H3 node blocks all; second concurrent import refused |
| `comfy-main.test.ts` (uploader)                                           | Unsafe subfolders and filenames rejected before any request; response for another subfolder rejected                                                                                                                                                                        |
| `apps/desktop` full vitest                                                | **510/510**, 56 files, exit 0 (`a05-desktop-tests.log`); typecheck, eslint and build exit 0                                                                                                                                                                                 |

Live t2v and i2v package import into the real Comfy Desktop instance is verified in A10.
