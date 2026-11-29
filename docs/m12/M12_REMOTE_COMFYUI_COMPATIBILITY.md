# M12 Remote ComfyUI Compatibility Audit (read-only)

> **Classification: COMFYUI_ENVIRONMENT_COMPATIBILITY_NOTE (USER_ENVIRONMENT_COMPATIBILITY_NOTE), not an M12 blocker.** Per the user's scope decision of 2026-10-11, ComfyUI deployment, version management, nodes, models and GPU environment are outside M12 (`USER_ENVIRONMENT_SETUP_OUT_OF_SCOPE=YES`). The plan below is informational only; M12 did not and will not perform it.

Target chosen by the user: the AutoDL instance `https://u1139725-6q5a-22b7d166.bjb1.seetacloud.com:8443`. The reference environment is the working local Comfy Desktop at `E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI`, inspected read-only.

Nothing was installed, changed or started on either side. Remote access used read-only GETs only (`/system_stats`, `/object_info`, `/extensions`, `/api/models/*`). Raw evidence: `.tmp/m12/artifacts/compat/`.

## What the two audited M11 workflows need

Both packages (t2v `5e0274b2…`, i2v `6eb81a86…`; 5 units each, graph version 0.4) use these node classes:

| Node class                                                                                | Used by  | Defined in (local v0.33.4)                             | Remote 0.3.67                      |
| ----------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------ | ---------------------------------- |
| `MiniMaxH3ImageToVideo`                                                                   | t2v, i2v | core `comfy_extras/nodes_minimax_h3.py`                | **missing**                        |
| `ComfyMathExpression`                                                                     | t2v, i2v | core `comfy_extras/nodes_math.py` (needs `simpleeval`) | **missing**                        |
| `ResolutionSelector`                                                                      | t2v, i2v | core `comfy_extras/nodes_resolution.py`                | **missing**                        |
| `CLIPLoader` with type `minimax`                                                          | t2v, i2v | core `nodes.py`                                        | present, but **no `minimax` type** |
| `BasicGuider`, `BasicScheduler`, `KSamplerSelect`, `RandomNoise`, `SamplerCustomAdvanced` | t2v, i2v | core `nodes_custom_sampler.py`                         | present                            |
| `PrimitiveFloat`, `CreateVideo`, `SaveVideo`, `VAEDecodeAudio`                            | t2v, i2v | core                                                   | present                            |
| `UNETLoader`, `VAELoader`, `VAEDecode`                                                    | t2v, i2v | core `nodes.py`                                        | present                            |
| `LoadImage`, `GetImageSize`, `ImageScaleToTotalPixels`                                    | i2v      | core                                                   | present                            |
| `MarkdownNote`                                                                            | t2v, i2v | frontend-only node                                     | n/a                                |

**No custom node is required.** The graphs carry no `cnr_id`/`aux_id`. The local custom nodes `ComfyUI_MiniMaxH3_Director-main`, `TE-Speed-MiniMaxH3` and `comfyui-kjnodes` are not used by these workflows.

Models referenced: `minimax_h3_fl2va_pruned_int8_convrot.safetensors` (diffusion_models), `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` (text_encoders), `minimax_h3_video_vae_fp16.safetensors` and `minimax_h3_audio_vae_fp32.safetensors` (vae). Models are **not needed** to load graphs, open native tabs, upload images or resolve asset paths; ComfyUI only shows its own missing-model notice. No generation is queued, so the remote GPU's VRAM is irrelevant to these tests. (The user states 10 GB. The remote `system_stats` reports an RTX 4080 SUPER device; no model is loaded either way.)

## Verdict: core ComfyUI version gap, not a missing extension

|                                       | Local reference (works)                 | Remote now                              |
| ------------------------------------- | --------------------------------------- | --------------------------------------- |
| ComfyUI                               | **0.33.4**                              | 0.3.67                                  |
| Frontend (`comfyui-frontend-package`) | **1.49.6** (actual runtime `.venv`)     | 1.28.8                                  |
| Python / torch                        | 3.13.12 / 2.12.1+cu130                  | 3.12.3 (conda) / 2.8.0+cu128            |
| Custom nodes                          | Manager, H3 Director, TE-Speed, KJNodes | Manager, KJNodes, AIGODLIKE translation |

The remote needs a ComfyUI core that includes the three modules and the `minimax` CLIP type. Upstream tag **`v0.33.4`** matches the working local install exactly: identical `requirements.txt` and identical `nodes_minimax_h3.py` SHA256 `f767df4074b908efb345f5a87c2fd263ba82c12e65bcca932846207cc213e064`. It is pinned to that tag, not "latest".

**Dependencies.** v0.33.4 pins `comfyui-frontend-package==1.49.6`, `comfy-kitchen==0.2.31`, `comfy-aimdo==0.4.13` and `simpleeval>=1.0.0`. None of these declares a torch dependency, and ComfyUI's own `torch` requirement is unpinned. The code's torch checks are feature switches, not hard requirements (the minimum gate is `< (2, 3)`), so the existing torch 2.8.0+cu128 can be kept and pinned.

**Frontend.** The M12 bridge was re-audited on 1.49.6 (read-only source review). `app.loadGraphData(graph, clean, restore, name)` with a string name → `createNewTemporary` → the store's `openWorkflow` appends a native tab. `window.app`, `extensionManager.workflow`, `getWorkflowByPath` and `__COMFYUI_FRONTEND_VERSION__` are all present. The same behavior was already live-verified on 1.28.8.

> Correction to earlier notes (A02/A04/A06): the 1.45.21 frontend copy read earlier sits in Comfy Desktop's unused `standalone-env`. The local runtime is 1.49.6 (`ComfyUI\.venv`, confirmed by its log). The bridge behavior is the same in both.

## Minimal plan: side-by-side, nothing existing is modified

The current ComfyUI directory, its Python environment, its models and its custom nodes are **left untouched**. A separate v0.33.4 checkout runs in an isolated venv that reuses the existing torch (pinned, so pip cannot replace it) and takes over port 6006 (the port behind the `:8443` URL). Rollback means stopping the new process and starting the old one.

The commands are in the reply to the user and reproduced below.

```bash
# 0) Inspect the running instance (read-only)
PID=$(pgrep -f "main.py.*--port 6006" | head -1); echo "PID=$PID"
OLD_DIR=$(readlink -f /proc/$PID/cwd); OLD_PY=$(readlink -f /proc/$PID/exe)
echo "OLD_DIR=$OLD_DIR OLD_PY=$OLD_PY"; ps -o ppid=,cmd= -p $PID
$OLD_PY -c "import sys,torch;print(sys.version.split()[0],torch.__version__,torch.cuda.is_available())"
df -h /root/autodl-tmp | tail -1

# 1) Exact verified ComfyUI next to the old one (data disk)
source /etc/network_turbo 2>/dev/null   # AutoDL GitHub acceleration, if available
cd /root/autodl-tmp
git clone --depth 1 --branch v0.33.4 https://github.com/comfyanonymous/ComfyUI.git ComfyUI-v0.33.4
cd ComfyUI-v0.33.4
grep __version__ comfyui_version.py          # expect 0.33.4
sha256sum comfy_extras/nodes_minimax_h3.py   # expect f767df4074b9…e064

# 2) Isolated venv reusing the existing torch; the base environment is not modified
$OLD_PY -m venv --system-site-packages venv-m12
$OLD_PY -m pip freeze | grep -iE '^(torch|torchvision|torchaudio)==' > constraints-m12.txt
cat constraints-m12.txt
./venv-m12/bin/pip install -r requirements.txt -c constraints-m12.txt
./venv-m12/bin/python -c "import torch,simpleeval,comfyui_frontend_package as f;print(torch.__version__)"

# 3) Switch port 6006 to the new instance (no generation will be queued)
kill $PID; sleep 3
nohup ./venv-m12/bin/python main.py --listen 127.0.0.1 --port 6006 > m12-comfyui.log 2>&1 &
sleep 20
curl -s http://127.0.0.1:6006/system_stats | python3 -c "import sys,json;print(json.load(sys.stdin)['system']['comfyui_version'])"
for n in MiniMaxH3ImageToVideo ComfyMathExpression ResolutionSelector; do
  printf "%s " $n; curl -s http://127.0.0.1:6006/object_info/$n | grep -c "\"$n\""; done
curl -s http://127.0.0.1:6006/object_info/CLIPLoader | grep -o '"minimax"' | head -1

# Rollback (old install was never changed)
pkill -f "ComfyUI-v0.33.4/main.py"; sleep 3
cd "$OLD_DIR" && nohup "$OLD_PY" main.py --port 6006 --listen 127.0.0.1 > rollback.log 2>&1 &
# optional cleanup: rm -rf /root/autodl-tmp/ComfyUI-v0.33.4
```

Notes:

- If step 0 shows a supervisor or start script as the parent (it may restart the old process after `kill`), stop it through that supervisor instead, or tell me what it prints.
- If `pip` fails because a pinned package needs a different torch, **stop**. Nothing outside `venv-m12` has changed; send me the error and I will revise the plan rather than upgrade torch.
- The new instance has its own `input/` folder. M12's i2v test uploads exactly one PNG to `input/hairuibo/6eb81a86-…/images/`. Restarting the AutoDL instance brings back the original startup.

## Test status

`LIVE_COMFYUI_LOAD` = PASS and `LIVE_REMOTE_CONNECTION` = PASS on the remote 0.3.67: the mirror, native-tab JSON import and refusal paths. Live H3 package opening was not executed because the user's environment lacks the core nodes. Package verification, refusal and the no-upload guarantee were verified live; the success path is covered by fixture and physical-package preparation tests. `LIVE_VENDOR_GENERATION` and `LIVE_VIDEO_GENERATION` = NOT_EXECUTED.
