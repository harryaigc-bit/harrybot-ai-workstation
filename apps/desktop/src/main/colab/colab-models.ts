/**
 * Pure model preset catalog and remote Python script builders for the Colab <-> Google Drive
 * persistent model warehouse and fast Colab local NVMe SSD staging workflow.
 */
import { COLAB_MODEL_CATEGORIES, COLAB_VIDEO_PRESETS } from '@hairuibo/ipc-contracts';
import type {
  ColabModelCategory,
  ColabModelFileStatus,
  ColabModelsSummary,
  ColabVideoPresetId,
} from '@hairuibo/ipc-contracts';

export interface PresetModelSpec {
  readonly category: ColabModelCategory;
  readonly filename: string;
  readonly repoId: string;
  readonly remotePath: string;
  readonly sizeGbHint: number;
  readonly sizeBytes: number;
  readonly required: boolean;
}

const MINIMAX_H3_STANDARD_SPECS: readonly PresetModelSpec[] = [
  {
    category: 'diffusion_models',
    filename: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    sizeGbHint: 19.53,
    sizeBytes: 20970379616,
    required: true,
  },
  {
    category: 'text_encoders',
    filename: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    sizeGbHint: 14.61,
    sizeBytes: 15687142551,
    required: true,
  },
  {
    category: 'vae',
    filename: 'minimax_h3_video_vae_fp16.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'vae/minimax_h3_video_vae_fp16.safetensors',
    sizeGbHint: 4.85,
    sizeBytes: 5207808496,
    required: true,
  },
  {
    category: 'vae',
    filename: 'minimax_h3_audio_vae_fp32.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'vae/minimax_h3_audio_vae_fp32.safetensors',
    sizeGbHint: 0.56,
    sizeBytes: 605254808,
    required: true,
  },
];

const MINIMAX_H3_TURBO_SPECS: readonly PresetModelSpec[] = [
  ...MINIMAX_H3_STANDARD_SPECS,
  {
    category: 'loras',
    filename: 'minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'loras/minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors',
    sizeGbHint: 1.82,
    sizeBytes: 1956192992,
    required: true,
  },
];

const H3_HD_UPSCALER: PresetModelSpec = {
  category: 'latent_upscale_models',
  filename: 'minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors',
  repoId: 'LBH-123-AI/Minimax_h3_latent_Upscaler',
  remotePath:
    'minimax_h3_latent_upscaler_3d_conv_v1/minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors',
  sizeGbHint: 0.64,
  sizeBytes: 690592992,
  required: true,
};

const H3_BALANCED_LORA: PresetModelSpec = {
  category: 'loras',
  filename: 'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
  repoId: 'Comfy-Org/MiniMax-H3',
  remotePath: 'loras/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
  sizeGbHint: 1.82,
  sizeBytes: 1956193000,
  required: true,
};

const MINIMAX_H3_QUALITY_HD_SPECS = [...MINIMAX_H3_STANDARD_SPECS, H3_HD_UPSCALER];
const MINIMAX_H3_BALANCED_HD_SPECS = [...MINIMAX_H3_QUALITY_HD_SPECS, H3_BALANCED_LORA];

const H3_REFERENCE_UNET: PresetModelSpec = {
  ...MINIMAX_H3_STANDARD_SPECS[0]!,
  filename: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
  remotePath: 'diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors',
};

const MINIMAX_H3_REFERENCE_HD_SPECS = [H3_REFERENCE_UNET, ...MINIMAX_H3_QUALITY_HD_SPECS.slice(1)];

function wanSpec(
  category: ColabModelCategory,
  filename: string,
  sizeBytes: number,
): PresetModelSpec {
  return {
    category,
    filename,
    sizeBytes,
    repoId: 'Comfy-Org/Wan_2.2_ComfyUI_Repackaged',
    remotePath: `split_files/${category}/${filename}`,
    sizeGbHint: Math.round((sizeBytes / 1024 ** 3) * 100) / 100,
    required: true,
  };
}

const WAN22_5B_HD_SPECS = [
  wanSpec('diffusion_models', 'wan2.2_ti2v_5B_fp16.safetensors', 9999658848),
  wanSpec('text_encoders', 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', 6735906897),
  wanSpec('vae', 'wan2.2_vae.safetensors', 1409400960),
  {
    category: 'upscale_models',
    filename: 'RealESRGAN_x2plus.safetensors',
    repoId: 'kornia/real_esrgan',
    remotePath: 'RealESRGAN_x2plus.safetensors',
    sizeBytes: 66878780,
    sizeGbHint: 0.06,
    required: true,
  },
] satisfies readonly PresetModelSpec[];

export function isH3HdPreset(preset: ColabVideoPresetId | false) {
  return (
    preset === 'minimax_h3_balanced_hd' ||
    preset === 'minimax_h3_quality_hd' ||
    preset === 'minimax_h3_reference_hd'
  );
}

const MINIMAX_H3_COMPACT_SPECS: readonly PresetModelSpec[] = [
  {
    category: 'diffusion_models',
    filename: 'minimax_h3_fl2va_pruned_w6a8.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'diffusion_models/minimax_h3_fl2va_pruned_w6a8.safetensors',
    sizeGbHint: 14.89,
    sizeBytes: 15983746636,
    required: true,
  },
  {
    category: 'text_encoders',
    filename: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    sizeGbHint: 14.61,
    sizeBytes: 15687142551,
    required: true,
  },
  {
    category: 'vae',
    filename: 'minimax_h3_video_vae_int8_convrot.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'vae/minimax_h3_video_vae_int8_convrot.safetensors',
    sizeGbHint: 2.62,
    sizeBytes: 2811065184,
    required: true,
  },
  {
    category: 'vae',
    filename: 'minimax_h3_audio_vae_fp32.safetensors',
    repoId: 'Comfy-Org/MiniMax-H3',
    remotePath: 'vae/minimax_h3_audio_vae_fp32.safetensors',
    sizeGbHint: 0.56,
    sizeBytes: 605254808,
    required: true,
  },
];

export function getPresetModelSpecs(preset: ColabVideoPresetId): readonly PresetModelSpec[] {
  switch (preset) {
    case 'minimax_h3_turbo':
      return MINIMAX_H3_TURBO_SPECS;
    case 'minimax_h3_standard':
      return MINIMAX_H3_STANDARD_SPECS;
    case 'minimax_h3_balanced_hd':
      return MINIMAX_H3_BALANCED_HD_SPECS;
    case 'minimax_h3_quality_hd':
      return MINIMAX_H3_QUALITY_HD_SPECS;
    case 'minimax_h3_reference_hd':
      return MINIMAX_H3_REFERENCE_HD_SPECS;
    case 'wan22_5b_hd':
      return WAN22_5B_HD_SPECS;
    case 'minimax_h3_compact':
      return MINIMAX_H3_COMPACT_SPECS;
    case 'none':
      return [];
  }
}

export interface RemoteModelScriptOptions {
  readonly preset: ColabVideoPresetId;
  readonly driveModelsDir: string;
  readonly localModelsDir: string;
  readonly comfyDir: string;
  readonly downloadMissing?: boolean;
  readonly syncToLocal?: boolean;
}

function pythonDriveResolverLines(): string[] {
  return [
    'def resolve_drive_models_dir(explicit):',
    '    if explicit:',
    '        return explicit',
    '    cloud_dir = "/content/drive/MyDrive/ComfyUI-Cloud/models"',
    '    std_dir = "/content/drive/MyDrive/ComfyUI/models"',
    '    if os.path.isdir(cloud_dir):',
    '        return cloud_dir',
    '    if os.path.isdir(std_dir):',
    '        return std_dir',
    '    return cloud_dir if os.path.isdir("/content/drive/MyDrive") else ""',
    '',
    'def disk_free_gb(path):',
    '    probe = path',
    '    while probe and not os.path.exists(probe):',
    '        parent = os.path.dirname(probe)',
    '        if parent == probe:',
    '            break',
    '        probe = parent',
    '    try:',
    '        return round(shutil.disk_usage(probe or "/content").free / (1024 ** 3), 2)',
    '    except Exception:',
    '        return None',
    '',
    'def write_extra_model_paths(comfy_dir, local_models_dir):',
    '    if not comfy_dir or not os.path.isdir(comfy_dir) or not local_models_dir:',
    '        return',
    '    yaml_path = os.path.join(comfy_dir, "extra_model_paths.yaml")',
    '    lines = [',
    '        "hairuibo_local_models:",',
    '        f"    base_path: {local_models_dir}",',
    '        "    is_default: true",',
    '        "    checkpoints: checkpoints/",',
    '        "    diffusion_models: |",',
    '        "        diffusion_models/",',
    '        "        unet/",',
    '        "    text_encoders: |",',
    '        "        text_encoders/",',
    '        "        clip/",',
    '        "    vae: vae/",',
    '        "    loras: loras/",',
    '        "    controlnet: controlnet/",',
    '        "    model_patches: model_patches/",',
    '        "    embeddings: embeddings/",',
    '        "    upscale_models: upscale_models/",',
    '        "    latent_upscale_models: latent_upscale_models/",',
    '        "    clip_vision: clip_vision/",',
    '        "    audio_encoders: audio_encoders/",',
    '        "",',
    '    ]',
    '    with open(yaml_path, "w", encoding="utf-8") as f:',
    '        f.write("\\n".join(lines))',
    '',
    'def collect_summary(specs, preset, drive_dir, local_dir):',
    '    files = []',
    '    all_synced = True',
    '    for sp in specs:',
    '        cat = sp["category"]',
    '        fname = sp["filename"]',
    '        d_path = os.path.join(drive_dir, cat, fname) if drive_dir else ""',
    '        l_path = os.path.join(local_dir, cat, fname) if local_dir else ""',
    '        d_bytes = os.path.getsize(d_path) if (d_path and os.path.isfile(d_path)) else 0',
    '        l_bytes = os.path.getsize(l_path) if (l_path and os.path.isfile(l_path)) else 0',
    '        synced = l_bytes == sp["sizeBytes"]',
    '        if sp.get("required", True) and not synced:',
    '            all_synced = False',
    '        files.append({',
    '            "category": cat,',
    '            "filename": fname,',
    '            "sizeGbHint": sp["sizeGbHint"],',
    '            "inDrive": d_bytes > 0,',
    '            "driveBytes": d_bytes,',
    '            "inLocalSsd": l_bytes > 0,',
    '            "localBytes": l_bytes,',
    '            "synced": synced,',
    '        })',
    '    has_core = len(specs) > 0 and all_synced',
    '    return {',
    '        "preset": preset,',
    '        "driveModelsDir": drive_dir or "",',
    '        "localModelsDir": local_dir or "",',
    '        "driveFreeGb": disk_free_gb(drive_dir) if drive_dir else None,',
    '        "localFreeGb": disk_free_gb(local_dir or "/content"),',
    '        "files": files,',
    '        "readyForVideo": has_core,',
    '    }',
  ];
}

function pythonChunkCopyLines(): string[] {
  return [
    'def chunked_copy(src, dst, label, idx, total, verb="拉取", verb_ing="正在拉取", target_desc="到本地高速盘"):',
    '    src_size = os.path.getsize(src)',
    '    os.makedirs(os.path.dirname(dst), exist_ok=True)',
    '    if os.path.isfile(dst) and os.path.getsize(dst) == src_size and src_size > 0:',
    '        print(f"[模型同步 {idx}/{total}] 已有 {label}（{src_size/(1024**3):.2f} GB），跳过", flush=True)',
    '        return False',
    '    part = dst + ".part"',
    '    meta = part + ".size"',
    '    chunk_size = 16 * 1024 * 1024',
    '    resume_off = 0',
    '    if os.path.isfile(part) and os.path.isfile(meta):',
    '        try:',
    '            expected_sz = int(open(meta, "r", encoding="utf-8").read().strip() or "0")',
    '            psz = os.path.getsize(part)',
    '            if expected_sz == src_size and 0 < psz <= src_size:',
    '                resume_off = psz',
    '        except Exception:',
    '            resume_off = 0',
    '    with open(meta, "w", encoding="utf-8") as mf:',
    '        mf.write(str(src_size))',
    '    copied = resume_off',
    '    t0 = time.monotonic()',
    '    last_print = t0',
    '    if resume_off > 0:',
    '        print(f"[模型同步 {idx}/{total}] 断点续传 {label}（从 {resume_off/(1024**3):.2f}/{src_size/(1024**3):.2f} GB）{target_desc}…", flush=True)',
    '    else:',
    '        print(f"[模型同步 {idx}/{total}] {verb_ing} {label}（{src_size/(1024**3):.2f} GB）{target_desc}…", flush=True)',
    '    with open(src, "rb") as rf, open(part, "ab" if resume_off > 0 else "wb") as wf:',
    '        if resume_off > 0:',
    '            rf.seek(resume_off)',
    '        while True:',
    '            buf = rf.read(chunk_size)',
    '            if not buf:',
    '                break',
    '            wf.write(buf)',
    '            copied += len(buf)',
    '            now = time.monotonic()',
    '            if now - last_print >= 6.0:',
    '                pct = 100.0 * copied / max(1, src_size)',
    '                print(f"[模型同步 {idx}/{total}] {verb}{label}: {pct:.0f}% ({copied/(1024**3):.2f}/{src_size/(1024**3):.2f} GB)", flush=True)',
    '                last_print = now',
    '    if os.path.getsize(part) != src_size:',
    '        raise RuntimeError(f"模型文件写入不完整：{label}")',
    '    os.replace(part, dst)',
    '    try:',
    '        if os.path.isfile(meta):',
    '            os.remove(meta)',
    '    except Exception:',
    '        pass',
    '    dt = time.monotonic() - t0',
    '    print(f"[模型同步 {idx}/{total}] 完成{verb} {label}（耗时 {dt:.1f} 秒）", flush=True)',
    '    return True',
  ];
}

function pythonEnsureHfHubLines(): string[] {
  return [
    'def ensure_hf_hub():',
    '    try:',
    '        from huggingface_hub import hf_hub_download',
    '        return hf_hub_download',
    '    except ImportError:',
    '        print("[模型下载] 正在安装 huggingface_hub 工具…", flush=True)',
    '        uv = shutil.which("uv")',
    '        if uv:',
    '            subprocess.run([uv, "pip", "install", "--system", "-q", "huggingface_hub"], check=True)',
    '        else:',
    '            subprocess.run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"], check=True)',
    '        from huggingface_hub import hf_hub_download',
    '        return hf_hub_download',
  ];
}

export function buildRemoteModelInspectScript(opts: RemoteModelScriptOptions): string {
  const specs = getPresetModelSpecs(opts.preset);
  const payload = JSON.stringify({
    preset: opts.preset,
    driveModelsDir: opts.driveModelsDir.trim(),
    localModelsDir: opts.localModelsDir.trim() || '/content/local-models',
    specs,
  });

  return [
    'import json, os, shutil',
    '',
    `CFG = json.loads(${JSON.stringify(payload)})`,
    ...pythonDriveResolverLines(),
    'drive_dir = resolve_drive_models_dir(CFG["driveModelsDir"])',
    'local_dir = CFG["localModelsDir"]',
    'summary = collect_summary(CFG["specs"], CFG["preset"], drive_dir, local_dir)',
    'print("HAIRUIBO_MODELS_JSON=" + json.dumps(summary, ensure_ascii=False), flush=True)',
  ].join('\n');
}

export function buildRemoteModelSyncScript(opts: RemoteModelScriptOptions): string {
  const specs = getPresetModelSpecs(opts.preset);
  const payload = JSON.stringify({
    preset: opts.preset,
    driveModelsDir: opts.driveModelsDir.trim(),
    localModelsDir: opts.localModelsDir.trim() || '/content/local-models',
    comfyDir: opts.comfyDir.trim() || '/content/ComfyUI',
    downloadMissing: opts.downloadMissing !== false,
    syncToLocal: opts.syncToLocal !== false,
    specs,
  });

  return [
    'import json, os, shutil, subprocess, sys, time',
    '',
    `CFG = json.loads(${JSON.stringify(payload)})`,
    ...pythonDriveResolverLines(),
    ...pythonChunkCopyLines(),
    ...pythonEnsureHfHubLines(),
    '',
    'specs = CFG["specs"]',
    'drive_dir = resolve_drive_models_dir(CFG["driveModelsDir"])',
    'local_dir = CFG["localModelsDir"]',
    'comfy_dir = CFG["comfyDir"]',
    'if drive_dir:',
    '    os.makedirs(drive_dir, exist_ok=True)',
    'os.makedirs(local_dir, exist_ok=True)',
    '',
    'changed = False',
    'total = len(specs)',
    'for idx, sp in enumerate(specs, 1):',
    '    cat, fname, expected = sp["category"], sp["filename"], sp["sizeBytes"]',
    '    d_path = os.path.join(drive_dir, cat, fname) if drive_dir else ""',
    '    l_path = os.path.join(local_dir, cat, fname)',
    '    local_ok = os.path.isfile(l_path) and os.path.getsize(l_path) == expected',
    '    drive_ok = bool(d_path) and os.path.isfile(d_path) and os.path.getsize(d_path) == expected',
    '    if not local_ok and drive_ok and CFG["syncToLocal"]:',
    '        changed |= chunked_copy(d_path, l_path, fname, idx, total)',
    '        local_ok = True',
    '    if not local_ok and not drive_ok and CFG["downloadMissing"]:',
    '        target = local_dir if CFG["syncToLocal"] else drive_dir',
    '        if not target:',
    '            continue',
    '        print(f"[模型下载 {idx}/{total}] 下载 {fname} 到 {target}…", flush=True)',
    '        dest = os.path.join(target, cat, fname)',
    '        source_path = sp["remotePath"]',
    '        download_root = target if source_path == f"{cat}/{fname}" else os.path.join(target, ".hairuibo-download", sp["repoId"])',
    '        downloaded = ensure_hf_hub()(repo_id=sp["repoId"], filename=source_path, local_dir=download_root, force_download=os.path.isfile(dest))',
    '        if os.path.getsize(downloaded) != expected:',
    '            raise RuntimeError(f"模型下载不完整：{fname}")',
    '        if os.path.abspath(downloaded) != os.path.abspath(dest):',
    '            os.makedirs(os.path.dirname(dest), exist_ok=True)',
    '            os.replace(downloaded, dest)',
    '        local_ok = dest == l_path',
    '        drive_ok = dest == d_path',
    '        changed |= local_ok',
    '    if d_path and not drive_ok and local_ok and CFG["downloadMissing"]:',
    '        chunked_copy(l_path, d_path, fname, idx, total, verb="归档", verb_ing="正在持久化保存到", target_desc="Google Drive")',
    '',
    'write_extra_model_paths(comfy_dir, local_dir)',
    'summary = collect_summary(specs, CFG["preset"], drive_dir, local_dir)',
    'print("HAIRUIBO_MODELS_CHANGED=" + ("1" if changed else "0"), flush=True)',
    'print("HAIRUIBO_MODELS_JSON=" + json.dumps(summary, ensure_ascii=False), flush=True)',
    'print("[hairuibo-colab] HAIRUIBO_MODELS_SYNC_OK", flush=True)',
  ].join('\n');
}

export interface RemoteCustomModelDownloadOptions {
  readonly repoId: string;
  readonly remoteFile: string;
  readonly category: ColabModelCategory;
  readonly driveModelsDir: string;
  readonly localModelsDir: string;
  readonly comfyDir: string;
  readonly syncToLocal: boolean;
  readonly preset: ColabVideoPresetId;
}

export function buildRemoteCustomModelDownloadScript(
  opts: RemoteCustomModelDownloadOptions,
): string {
  const payload = JSON.stringify({
    repoId: opts.repoId.trim(),
    remoteFile: opts.remoteFile.trim(),
    category: opts.category,
    driveModelsDir: opts.driveModelsDir.trim(),
    localModelsDir: opts.localModelsDir.trim() || '/content/local-models',
    comfyDir: opts.comfyDir.trim() || '/content/ComfyUI',
    syncToLocal: opts.syncToLocal,
    preset: opts.preset,
    specs: getPresetModelSpecs(opts.preset),
  });

  return [
    'import json, os, shutil, subprocess, sys, time',
    '',
    `CFG = json.loads(${JSON.stringify(payload)})`,
    ...pythonDriveResolverLines(),
    ...pythonChunkCopyLines(),
    ...pythonEnsureHfHubLines(),
    '',
    'drive_dir = resolve_drive_models_dir(CFG["driveModelsDir"])',
    'local_dir = CFG["localModelsDir"]',
    'if not drive_dir:',
    '    raise SystemExit("未检测到 Google Drive（/content/drive/MyDrive），请先启用并挂载 Google Drive。")',
    'os.makedirs(drive_dir, exist_ok=True)',
    'hf_hub_download = ensure_hf_hub()',
    'fname = os.path.basename(CFG["remoteFile"])',
    'stage_root = "/tmp/hairuibo-hf-stage"',
    'os.makedirs(stage_root, exist_ok=True)',
    "print(f\"[模型下载] 正在从 {CFG['repoId']} 下载 {CFG['remoteFile']}…\", flush=True)",
    'dl_path = hf_hub_download(repo_id=CFG["repoId"], filename=CFG["remoteFile"], local_dir=stage_root)',
    'd_path = os.path.join(drive_dir, CFG["category"], fname)',
    'l_path = os.path.join(local_dir, CFG["category"], fname)',
    'changed = False',
    'if CFG["syncToLocal"]:',
    '    changed = chunked_copy(dl_path, l_path, fname, 1, 1)',
    'chunked_copy(dl_path, d_path, fname, 1, 1, verb="归档", verb_ing="正在持久化保存到", target_desc="Google Drive")',
    'try:',
    '    if os.path.isfile(dl_path):',
    '        os.remove(dl_path)',
    'except Exception:',
    '    pass',
    'print(f"[模型下载] 已持久化保存到 Google Drive：{d_path}", flush=True)',
    'shutil.rmtree(stage_root, ignore_errors=True)',
    'write_extra_model_paths(CFG["comfyDir"], local_dir)',
    'summary = collect_summary(CFG["specs"], CFG["preset"], drive_dir, local_dir)',
    'print("HAIRUIBO_MODELS_CHANGED=" + ("1" if changed else "0"), flush=True)',
    'print("HAIRUIBO_MODELS_JSON=" + json.dumps(summary, ensure_ascii=False), flush=True)',
    'print("[hairuibo-colab] HAIRUIBO_CUSTOM_DOWNLOAD_OK", flush=True)',
  ].join('\n');
}

const VALID_PRESETS = new Set<string>(COLAB_VIDEO_PRESETS);
const VALID_CATEGORIES = new Set<string>(COLAB_MODEL_CATEGORIES);

export function parseModelsSummaryFromOutput(
  output: string,
  checkedAt: string,
): ColabModelsSummary | null {
  let latestLine: string | null = null;
  for (const rawLine of output.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('HAIRUIBO_MODELS_JSON=')) {
      latestLine = trimmed.slice('HAIRUIBO_MODELS_JSON='.length);
    }
  }
  if (!latestLine) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(latestLine);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  const preset =
    typeof rec['preset'] === 'string' && VALID_PRESETS.has(rec['preset'])
      ? (rec['preset'] as ColabVideoPresetId)
      : null;
  if (!preset) return null;
  const driveModelsDir = typeof rec['driveModelsDir'] === 'string' ? rec['driveModelsDir'] : '';
  const localModelsDir = typeof rec['localModelsDir'] === 'string' ? rec['localModelsDir'] : '';
  const driveFreeGb = typeof rec['driveFreeGb'] === 'number' ? rec['driveFreeGb'] : null;
  const localFreeGb = typeof rec['localFreeGb'] === 'number' ? rec['localFreeGb'] : null;
  const rawFiles = Array.isArray(rec['files']) ? rec['files'] : [];
  const files: ColabModelFileStatus[] = [];
  for (const item of rawFiles) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const f = item as Record<string, unknown>;
    if (
      typeof f['category'] !== 'string' ||
      !VALID_CATEGORIES.has(f['category']) ||
      typeof f['filename'] !== 'string'
    ) {
      continue;
    }
    files.push({
      category: f['category'] as ColabModelCategory,
      filename: f['filename'],
      sizeGbHint: typeof f['sizeGbHint'] === 'number' ? f['sizeGbHint'] : 0,
      inDrive: f['inDrive'] === true,
      driveBytes: typeof f['driveBytes'] === 'number' ? f['driveBytes'] : 0,
      inLocalSsd: f['inLocalSsd'] === true,
      localBytes: typeof f['localBytes'] === 'number' ? f['localBytes'] : 0,
      synced: f['synced'] === true,
    });
  }
  return {
    preset,
    driveModelsDir,
    localModelsDir,
    driveFreeGb,
    localFreeGb,
    files,
    readyForVideo:
      rec['readyForVideo'] === true &&
      getPresetModelSpecs(preset).length > 0 &&
      getPresetModelSpecs(preset)
        .filter((spec) => spec.required)
        .every((spec) =>
          files.some(
            (file) =>
              file.category === spec.category &&
              file.filename === spec.filename &&
              file.synced &&
              file.inLocalSsd &&
              Number.isFinite(file.localBytes) &&
              file.localBytes > 0 &&
              (!file.inDrive || file.localBytes === file.driveBytes),
          ),
        ),
    checkedAt,
  };
}
