/**
 * Pure parsers, command builders, bootstrap script generator, error translators, and strict IPC
 * validators for `google-colab-cli`. No child processes, network calls, or filesystem I/O here.
 */
import { win32 } from 'node:path';
import { COMFYUI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  COLAB_GPU_TYPES,
  COLAB_MODEL_CATEGORIES,
  COLAB_VIDEO_PRESETS,
} from '@hairuibo/ipc-contracts';
import type {
  ColabAuthMode,
  ColabConfig,
  ColabConnectionStage,
  ColabErrorGuide,
  ColabGpuType,
  ColabModelCategory,
  ColabSessionInfo,
  ColabVideoPresetId,
  ComfyOverlayColabRequest,
} from '@hairuibo/ipc-contracts';
import { buildColabStarterWorkflows, type ColabStarterWorkflow } from './colab-starter-workflows';

// Match CSI / OSC ANSI escape sequences that Typer or Rich may emit on stderr/stdout.
// eslint-disable-next-line no-control-regex -- intentionally stripping terminal control escapes
const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/gu;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '');
}

function invalidColabRequest(message = 'Colab 请求无效。'): never {
  throw new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_CONTRACT, message);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function assertAllowedKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  message?: string,
): void {
  if (Object.keys(record).some((key) => !allowed.includes(key))) invalidColabRequest(message);
}

export function parseColabVersion(output: string): string | null {
  const clean = stripAnsi(output).trim();
  if (!clean) return null;
  const labeled = clean.match(/Version:\s*([^\s\r\n]+)/iu);
  if (labeled?.[1]) return labeled[1].trim();
  const semver = clean.match(/\b(\d+\.\d+\.\d+(?:[-+.\w]+)?)\b/u);
  return semver?.[1] ?? null;
}

export function parseWhoamiOutput(output: string): {
  authMode: ColabAuthMode;
  email: string | null;
  expiresIn: string | null;
} | null {
  const clean = stripAnsi(output);
  const providerMatch = clean.match(/Auth provider:\s*(oauth2|adc)\b/iu);
  if (!providerMatch?.[1]) return null;
  const authMode = providerMatch[1].toLowerCase() as ColabAuthMode;

  const emailMatch = clean.match(/Email:\s*(.+)/iu);
  const rawEmail = emailMatch?.[1]?.trim() ?? '';
  const email =
    !rawEmail || rawEmail.startsWith('<') || rawEmail.toLowerCase() === 'none' ? null : rawEmail;

  const expiresMatch = clean.match(/Expires in:\s*(.+)/iu);
  const rawExpires = expiresMatch?.[1]?.trim() ?? '';
  const expiresIn = !rawExpires || rawExpires.startsWith('<') ? null : rawExpires;

  return { authMode, email, expiresIn };
}

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:'")\]}>]+$/u, '');
}

export function extractOAuthUrl(text: string): string | null {
  const clean = stripAnsi(text);
  const match = clean.match(/https:\/\/accounts\.google\.com\/[^\s"'<>]+/iu);
  if (!match?.[0]) return null;
  const candidate = trimTrailingPunctuation(match[0]);
  try {
    const parsed = new globalThis.URL(candidate);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function extractDriveAuthUrl(text: string): string | null {
  const clean = stripAnsi(text);
  const driveBlock = clean.match(
    /Google Drive Authorization needed\.[\s\S]*?(https:\/\/[^\s"'<>]+)/iu,
  );
  if (driveBlock?.[1]) {
    const candidate = trimTrailingPunctuation(driveBlock[1]);
    try {
      const parsed = new globalThis.URL(candidate);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  }
  return extractOAuthUrl(clean);
}

export function isDriveAuthPrompt(text: string): boolean {
  const clean = stripAnsi(text);
  return (
    /Press Enter after you have granted access/iu.test(clean) ||
    /Google Drive Authorization needed/iu.test(clean)
  );
}

export function parseUsageOutput(output: string): {
  balance: number;
  usageRatePerHour: number;
  activeAssignments: number;
} | null {
  const clean = stripAnsi(output);
  const balanceMatch = clean.match(/Current balance:\s*([0-9]+(?:\.[0-9]+)?)/iu);
  if (!balanceMatch?.[1]) return null;
  const balance = Number.parseFloat(balanceMatch[1]);
  if (!Number.isFinite(balance)) return null;

  const rateMatch = clean.match(/Usage rate:\s*([0-9]+(?:\.[0-9]+)?)/iu);
  const usageRatePerHour = rateMatch?.[1] ? Number.parseFloat(rateMatch[1]) : 0;

  const assignMatch = clean.match(/Active assignments:\s*(\d+)/iu);
  const activeAssignments = assignMatch?.[1] ? Number.parseInt(assignMatch[1], 10) : 0;

  return {
    balance,
    usageRatePerHour: Number.isFinite(usageRatePerHour) ? usageRatePerHour : 0,
    activeAssignments: Number.isFinite(activeAssignments) ? activeAssignments : 0,
  };
}

export function parseSessionsOutput(output: string): ColabSessionInfo[] {
  const clean = stripAnsi(output);
  if (/No active sessions found/iu.test(clean)) return [];
  const sessions: ColabSessionInfo[] = [];
  for (const rawLine of clean.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^\[([^\]]+)\]\s+(\S+)\s*\|\s*(.+)$/u);
    if (!match?.[1] || !match[2] || !match[3]) continue;
    const name = match[1].trim();
    if (!name || name.toLowerCase() === 'colab') continue;
    const endpoint = match[2].trim();
    const fields: Record<string, string> = {};
    for (const part of match[3].split('|')) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (key) fields[key] = val;
    }
    if (!fields['hardware'] && !fields['variant']) continue;
    sessions.push({
      name,
      endpoint,
      hardware: fields['hardware'] || 'UNKNOWN',
      shape: fields['shape'] || 'Standard',
      variant: fields['variant'] || 'DEFAULT',
      orphaned: name === '?',
    });
  }
  return sessions;
}

export function extractColabAttachUrl(output: string): string | null {
  const clean = stripAnsi(output);
  const match = clean.match(/https:\/\/colab\.research\.google\.com\/[^\s"'<>]+/iu);
  if (!match?.[0]) return null;
  try {
    const parsed = new globalThis.URL(match[0]);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function sanitizeSessionName(raw: string): string {
  const normalized = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 32);
  return normalized || 'hairuibo-comfy';
}

/**
 * Quote one argument following Windows `subprocess.list2cmdline` rules so OpenSSH's
 * `ProxyCommand` handles paths containing spaces safely.
 */
export function quoteWindowsArg(arg: string): string {
  if (arg === '') return '""';
  if (!/[\s\t"()]/u.test(arg)) return arg;
  let result = '"';
  let backslashes = 0;
  for (const ch of arg) {
    if (ch === '\\') {
      backslashes += 1;
    } else if (ch === '"') {
      result += '\\'.repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
    } else {
      if (backslashes > 0) {
        result += '\\'.repeat(backslashes);
        backslashes = 0;
      }
      result += ch;
    }
  }
  if (backslashes > 0) result += '\\'.repeat(backslashes * 2);
  return result + '"';
}

export function buildWindowsProxyCommand(
  command: string,
  prefixArgs: readonly string[],
  proxyArgs: readonly string[],
): string {
  const args = [command, ...prefixArgs, ...proxyArgs];
  if (args.some((arg) => /[|<>^%"\0\r\n]/u.test(arg))) {
    throw new Error('Colab SSH 命令路径或参数含有不支持的字符。');
  }
  if (args.some((arg) => /[&!]/u.test(arg))) {
    // Pass paths as data. Inherit the SSH byte streams without a PowerShell pipeline.
    const systemRoot = process.env['SystemRoot'] || 'C:\\Windows';
    if (!/^[a-z]:\\[\w\\ .-]+$/iu.test(systemRoot)) {
      throw new Error('无法定位系统 PowerShell。');
    }
    const powershell = win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const payload = Buffer.from(JSON.stringify({
      command,
      arguments: [...prefixArgs, ...proxyArgs].map(quoteWindowsArg).join(' '),
    }), 'utf8').toString('base64');
    const script = [
      "$ErrorActionPreference = 'Stop'",
      `$data = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}')) | ConvertFrom-Json`,
      '$info = New-Object System.Diagnostics.ProcessStartInfo',
      '$info.UseShellExecute = $false',
      '$info.FileName = $data.command',
      '$info.Arguments = $data.arguments',
      '$child = [System.Diagnostics.Process]::Start($info)',
      '$child.WaitForExit()',
      'exit $child.ExitCode',
    ].join('\n');
    return quoteWindowsArg(powershell) + ' -NoLogo -NoProfile -NonInteractive -EncodedCommand ' +
      Buffer.from(script, 'utf16le').toString('base64');
  }
  return args.map(quoteWindowsArg).join(' ');
}

/** Quote one argument for a POSIX shell using single quotes, escaping embedded single quotes. */
export function quotePosixArg(arg: string): string {
  return `'${arg.replaceAll("'", "'\\''")}'`;
}

export function buildPosixProxyCommand(
  command: string,
  prefixArgs: readonly string[],
  proxyArgs: readonly string[],
): string {
  return [command, ...prefixArgs, ...proxyArgs].map((arg) => quotePosixArg(arg.replaceAll('%', '%%'))).join(' ');
}

export interface RemoteComfyBootstrapOptions {
  readonly remotePort: number;
  readonly remoteComfyDir: string;
  readonly localModelsDir?: string;
  readonly mountDrive: boolean;
  readonly extraLaunchArgs: string;
  readonly preStartScript: string;
  readonly forceRestart?: boolean;
  readonly starterWorkflows?: readonly ColabStarterWorkflow[];
}

/**
 * Generates a self-contained Python script executed on the Colab kernel via `colab exec`.
 * Runs ComfyUI on fast Colab local NVMe SSD (`/content/ComfyUI` by default), points
 * `extra_model_paths.yaml` to `localModelsDir` (`/content/local-models`), and seeds
 * built-in MiniMax H3 starter workflows. All options are embedded via JSON literal.
 */
export function buildRemoteComfyBootstrapScript(opts: RemoteComfyBootstrapOptions): string {
  const starterWorkflows = opts.starterWorkflows ?? buildColabStarterWorkflows();
  const payloadLiteral = JSON.stringify({
    remotePort: opts.remotePort,
    remoteComfyDir: opts.remoteComfyDir.trim(),
    localModelsDir:
      (opts.localModelsDir ?? '/content/local-models').trim() || '/content/local-models',
    mountDrive: opts.mountDrive,
    extraLaunchArgs: opts.extraLaunchArgs.trim(),
    preStartScript: opts.preStartScript,
    forceRestart: opts.forceRestart === true,
    starterWorkflows,
  });

  return [
    'import hashlib, json, os, shlex, shutil, signal, subprocess, sys, time, urllib.request',
    '',
    `CFG = json.loads(${JSON.stringify(payloadLiteral)})`,
    'PORT = int(CFG["remotePort"])',
    'HEALTH_URL = f"http://127.0.0.1:{PORT}/system_stats"',
    'LOG_PATH = "/tmp/hairuibo-comfyui.log"',
    'PID_PATH = "/tmp/hairuibo-comfyui.pid"',
    'META_PATH = "/tmp/hairuibo-comfyui.meta.json"',
    '',
    'custom_dir = CFG.get("remoteComfyDir") or ""',
    'comfy_dir = custom_dir if custom_dir else "/content/ComfyUI"',
    'local_models_dir = CFG.get("localModelsDir") or "/content/local-models"',
    'desired_meta = {',
    '    "comfyDir": comfy_dir,',
    '    "localModelsDir": local_models_dir,',
    '    "extraLaunchArgs": CFG.get("extraLaunchArgs") or "",',
    '    "port": PORT,',
    '}',
    '',
    'def is_healthy():',
    '    try:',
    '        with urllib.request.urlopen(HEALTH_URL, timeout=2.5) as resp:',
    '            return 200 <= resp.status < 300',
    '    except Exception:',
    '        return False',
    '',
    'def current_meta_matches():',
    '    if not os.path.isfile(META_PATH):',
    '        return False',
    '    try:',
    '        with open(META_PATH, "r", encoding="utf-8") as mf:',
    '            return json.load(mf) == desired_meta',
    '    except Exception:',
    '        return False',
    '',
    'def stop_existing_comfy():',
    '    ps = subprocess.run(["ps", "-eo", "pid,args"], capture_output=True, text=True).stdout',
    '    pids = []',
    '    for line in ps.splitlines():',
    '        if "main.py" in line and str(PORT) in line:',
    '            try:',
    '                pids.append(int(line.strip().split()[0]))',
    '            except Exception:',
    '                pass',
    '    if os.path.isfile(PID_PATH):',
    '        try:',
    '            p = int(open(PID_PATH, encoding="utf-8").read().strip())',
    '            if p not in pids:',
    '                pids.append(p)',
    '        except Exception:',
    '            pass',
    '    for p in pids:',
    '        try:',
    '            os.kill(p, signal.SIGTERM)',
    '        except Exception:',
    '            pass',
    '    for _ in range(15):',
    '        if not is_healthy():',
    '            break',
    '        time.sleep(1.0)',
    '',
    'def ensure_local_configs():',
    '    os.makedirs(local_models_dir, exist_ok=True)',
    '    yaml_path = os.path.join(comfy_dir, "extra_model_paths.yaml")',
    '    yaml_lines = [',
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
    '    with open(yaml_path, "w", encoding="utf-8") as yf:',
    '        yf.write("\\n".join(yaml_lines))',
    '    wf_dir = os.path.join(comfy_dir, "user", "default", "workflows")',
    '    os.makedirs(wf_dir, exist_ok=True)',
    '    for wf in CFG.get("starterWorkflows") or []:',
    '        wf_path = os.path.join(wf_dir, wf["filename"])',
    '        if not os.path.isfile(wf_path) or os.path.getsize(wf_path) == 0:',
    '            with open(wf_path, "w", encoding="utf-8") as wff:',
    '                wff.write(wf["jsonText"])',
    '    return yaml_path',
    '',
    'def ensure_comfy_dependencies(comfy_dir):',
    '    req = os.path.join(comfy_dir, "requirements.txt")',
    '    if not os.path.isfile(req):',
    '        return',
    '    marker = os.path.join(comfy_dir, ".hairuibo-requirements.sha256")',
    '    with open(req, "rb") as rf:',
    '        digest = hashlib.sha256(rf.read()).hexdigest()',
    '    if os.path.isfile(marker):',
    '        with open(marker, "r", encoding="utf-8") as mf:',
    '            if mf.read().strip() == digest:',
    '                return',
    '    print("[hairuibo-colab] Installing/resuming ComfyUI dependencies...", flush=True)',
    '    uv_bin = shutil.which("uv")',
    '    command = [uv_bin, "pip", "install", "--python", sys.executable, "-r", req] if uv_bin else [sys.executable, "-m", "pip", "install", "-r", req]',
    '    subprocess.run(command, check=True)',
    '    with open(marker, "w", encoding="utf-8") as mf:',
    '        mf.write(digest)',
    '',
    'if is_healthy() and not CFG.get("forceRestart") and current_meta_matches():',
    '    ensure_local_configs()',
    '    print(f"[hairuibo-colab] COMFYUI_ALREADY_RUNNING port={PORT}", flush=True)',
    'else:',
    '    if is_healthy():',
    '        print("[hairuibo-colab] Switching/restarting ComfyUI on fast local SSD...", flush=True)',
    '        stop_existing_comfy()',
    '',
    '    print(f"[hairuibo-colab] Target ComfyUI directory: {comfy_dir}", flush=True)',
    '    main_py = os.path.join(comfy_dir, "main.py")',
    '    if not os.path.isfile(main_py):',
    '        parent = os.path.dirname(comfy_dir) or "/content"',
    '        os.makedirs(parent, exist_ok=True)',
    '        print("[hairuibo-colab] Cloning ComfyUI repository...", flush=True)',
    '        subprocess.run(',
    '            ["git", "clone", "--depth", "1", "https://github.com/comfyanonymous/ComfyUI.git", comfy_dir],',
    '            check=True,',
    '        )',
    '    ensure_comfy_dependencies(comfy_dir)',
    '',
    '    yaml_path = ensure_local_configs()',
    '    pre_script = (CFG.get("preStartScript") or "").strip()',
    '    if pre_script:',
    '        print("[hairuibo-colab] Running pre-start script...", flush=True)',
    '        subprocess.run(["bash", "-lc", pre_script], cwd=comfy_dir, check=True)',
    '',
    '    extra_args = shlex.split(CFG.get("extraLaunchArgs") or "")',
    '    cmd = [sys.executable, "main.py", "--listen", "127.0.0.1", "--port", str(PORT), "--extra-model-paths-config", yaml_path, *extra_args]',
    '    print(f"[hairuibo-colab] Launching ComfyUI on 127.0.0.1:{PORT}...", flush=True)',
    '    log_f = open(LOG_PATH, "w", encoding="utf-8", errors="replace")',
    '    try:',
    '        proc = subprocess.Popen(',
    '            cmd,',
    '            cwd=comfy_dir,',
    '            stdout=log_f,',
    '            stderr=subprocess.STDOUT,',
    '            stdin=subprocess.DEVNULL,',
    '            start_new_session=True,',
    '        )',
    '        with open(PID_PATH, "w", encoding="utf-8") as pid_f:',
    '            pid_f.write(str(proc.pid))',
    '',
    '        deadline = time.monotonic() + 180.0',
    '        next_beat = time.monotonic() + 10.0',
    '        ready = False',
    '        while time.monotonic() < deadline:',
    '            if is_healthy():',
    '                ready = True',
    '                break',
    '            exit_code = proc.poll()',
    '            if exit_code is not None:',
    '                log_f.flush()',
    '                try:',
    '                    with open(LOG_PATH, "r", encoding="utf-8", errors="replace") as rf:',
    '                        tail = rf.read().splitlines()[-40:]',
    '                except Exception:',
    '                    tail = []',
    '                print("\\n".join(tail), file=sys.stderr, flush=True)',
    '                raise SystemExit(f"ComfyUI exited early with code {exit_code}")',
    '            now_t = time.monotonic()',
    '            if now_t >= next_beat:',
    '                print("[hairuibo-colab] Waiting for ComfyUI HTTP server...", flush=True)',
    '                next_beat = now_t + 10.0',
    '            time.sleep(2.0)',
    '',
    '        if not ready:',
    '            raise SystemExit(f"Timed out waiting for ComfyUI on port {PORT}")',
    '    finally:',
    '        log_f.close()',
    '    with open(META_PATH, "w", encoding="utf-8") as mf:',
    '        json.dump(desired_meta, mf)',
    '    print(f"[hairuibo-colab] COMFYUI_READY port={PORT}", flush=True)',
  ].join('\n');
}

export interface ColabErrorContext {
  readonly timedOut?: boolean;
  readonly stage?: ColabConnectionStage;
  readonly gpu?: ColabGpuType;
}

const RAW_HTML_OR_CSS_LINE_RE =
  /^(?:<!doctype\b|<\/?(?:html|head|body|meta|style|title|p|a|ins|span|div|b|br|img)\b|\*\s*(?:>|,|[{])|@(?:media|import|keyframes)\b|(?:html|body|#logo)\s*[{])/iu;
const TYPER_BORDER_LINE_RE =
  /^(?:[┌└╭╰][─═\s]*(?:error|warning)?[─═\s]*[┐┘╮╯]|[┌└╭╰┐┘╮╯│─═╔╗╚╝║\s]+)$/iu;
const PYTHON_TRACEBACK_LINE_RE =
  /^(?:traceback \(most recent call last\):|file ".*", line \d+|[\^~\s]+$)/iu;

/**
 * Removes unreadable HTML/CSS error pages, Typer borders, and raw Python traceback lines
 * from surfaced UI logs, while translating common CLI notices into plain Chinese.
 */
export function sanitizeCliLogLine(rawLine: string): string | null {
  const clean = stripAnsi(rawLine).trim();
  if (!clean) return null;
  if (
    RAW_HTML_OR_CSS_LINE_RE.test(clean) ||
    TYPER_BORDER_LINE_RE.test(clean) ||
    PYTHON_TRACEBACK_LINE_RE.test(clean) ||
    /^(?:503\.\s*That’s an error\.|That’s all we know\.)$/iu.test(clean)
  ) {
    return null;
  }

  if (/^HAIRUIBO_MODELS_(?:JSON|CHANGED)=/u.test(clean)) {
    return null;
  }

  const retryMatch = clean.match(/Assignment request failed;?\s*retrying in\s*(\d+)s/iu);
  if (retryMatch?.[1]) {
    return `Google Colab 服务器繁忙，将在 ${retryMatch[1]} 秒后自动重试…`;
  }
  if (/\[colab\]\s*Creating session\b/iu.test(clean)) {
    return '正在向 Google Colab 申请云端实例…';
  }
  if (/\[colab\]\s*Syncing sessions\b/iu.test(clean)) {
    return '正在同步云端活跃实例…';
  }
  if (/\[colab\]\s*Executing\b/iu.test(clean)) {
    return '正在云端实例中执行启动脚本…';
  }
  if (
    clean.includes('<') &&
    clean.includes('>') &&
    /<\/?(?:html|body|style|meta|p|a|div)/iu.test(clean)
  ) {
    return null;
  }

  return clean.length > 240 ? `${clean.slice(0, 239)}…` : clean;
}

function alternativeGpu(gpu?: ColabGpuType): ColabGpuType {
  return gpu === 'T4' ? 'L4' : 'T4';
}

function hasReadableChineseMessage(text: string): boolean {
  if (!/\p{Script=Han}/u.test(text)) return false;
  if (/<\/?(?:html|body|style|meta|div)|<!doctype|traceback \(most recent/iu.test(text)) {
    return false;
  }
  if (/error invoking remote method/iu.test(text)) return false;
  return true;
}

/**
 * Converts low-level CLI output, HTTP error pages, timeouts, and process errors into a
 * plain-Chinese guide with an actionable recovery step for non-technical users.
 */
export function analyzeColabCliError(
  rawText: string,
  exitCode: number | null,
  context?: ColabErrorContext,
): ColabErrorGuide {
  const clean = stripAnsi(rawText).trim();
  const lower = clean.toLowerCase();
  const gpu = context?.gpu;
  const altGpu = alternativeGpu(gpu);

  if (
    lower.includes('backend rejected accelerator') ||
    lower.includes('no quota or entitlement') ||
    /\bhttp\s*400\b/iu.test(clean)
  ) {
    return {
      kind: 'QUOTA_DENIED',
      title: '当前账号暂无该显卡配额',
      reason: '所选 GPU 型号（例如 A100/H100 需要更高订阅配额或暂未向当前账号开放），无法分配。',
      suggestion: '请点击下方“改用 T4 立即重试”，或查看算力套餐确认账号可用显卡权益。',
      noChargeLikely: true,
      suggestedGpu: 'T4',
    };
  }

  if (
    lower.includes('too many active sessions') ||
    lower.includes('allocation refused') ||
    /\b412\b/u.test(lower) ||
    lower.includes('precondition failed')
  ) {
    return {
      kind: 'TOO_MANY_SESSIONS',
      title: 'Colab 暂时无法再开新实例',
      reason: 'Google Colab 提示同时运行的实例过多，或当前规格显卡达到账号临时上限。',
      suggestion: '请先刷新下方“活跃实例”并停止不用的旧机器，或改选 T4 后再试。',
      noChargeLikely: true,
      ...(gpu === 'T4' ? {} : { suggestedGpu: 'T4' as const }),
    };
  }

  if (lower.includes('timed out waiting for comfyui') || lower.includes('comfyui exited early')) {
    if (lower.includes('comfyui exited early')) {
      return {
        kind: 'COMFY_START',
        title: '云端 ComfyUI 启动后提前退出',
        reason: '云端实例已经申请成功，但 ComfyUI 启动后提前退出（可能是扩展依赖异常或参数错误）。',
        suggestion: '可展开高级配置检查启动参数/脚本，或点击“重新尝试”再次拉起服务。',
      };
    }
    return {
      kind: 'COMFY_START',
      title: '云端 ComfyUI 启动超时',
      reason: '远程 ComfyUI 启动超时（超过 180 秒仍未就绪，首次部署或下载插件时会较慢）。',
      suggestion: '云端可能仍在准备环境中，可稍等片刻后点“重新尝试”，或先停止该实例再重试。',
    };
  }

  if (
    /(?:\b502\b|\b503\b|\b504\b)/u.test(lower) ||
    lower.includes('service unavailable') ||
    lower.includes('bad gateway') ||
    lower.includes('gateway timeout') ||
    lower.includes('assignment request failed') ||
    lower.includes('<!doctype html')
  ) {
    const gpuTitle = gpu && gpu !== 'CPU' ? `${gpu} 显卡` : '云端算力';
    return {
      kind: 'CAPACITY_BUSY',
      title: `这次没有租到 ${gpuTitle}`,
      reason:
        'Google Colab 当前该型号显卡暂时没有空余机器，或云端服务器正在排队繁忙（错误 503），未能成功分配。',
      suggestion: `建议点击下方“改用 ${altGpu} 立即重试”，或等待 1~2 分钟后再重新租用。`,
      noChargeLikely: true,
      suggestedGpu: altGpu,
    };
  }

  if (
    lower.includes('401') ||
    lower.includes('unauthorized') ||
    lower.includes('invalid_token') ||
    lower.includes('token has expired') ||
    lower.includes('invalid_grant') ||
    lower.includes('403') ||
    lower.includes('forbidden')
  ) {
    return {
      kind: 'AUTH',
      title: 'Google 账号授权已失效或受限',
      reason: 'Colab CLI 登录凭据已失效或权限不足，需要重新授权当前 Google 账号。',
      suggestion: '请点击下方“重新登录 Google”完成授权后，再重新租用显卡。',
    };
  }

  if (
    lower.includes('429') ||
    lower.includes('ssh session limit') ||
    lower.includes('already-active') ||
    lower.includes('another ssh')
  ) {
    return {
      kind: 'SSH_LIMIT',
      title: '云端实例 SSH 连接数已满',
      reason: '该实例的并发 SSH 连接数已达上限，暂时无法新建端口映射隧道。',
      suggestion: '请等待几秒后点击“重新尝试”，或先停止多余会话后再连接。',
    };
  }

  if (
    context?.timedOut ||
    lower.includes('readtimeout') ||
    lower.includes('connecttimeout') ||
    lower.includes('timed out')
  ) {
    if (context?.stage === 'CREATING_SESSION') {
      return {
        kind: 'TIMEOUT',
        title: `申请${gpu && gpu !== 'CPU' ? ` ${gpu} ` : '云端'}显卡等待超时`,
        reason:
          '向 Google Colab 申请计算单元长时间未获分配，通常是因为该显卡当前抢占人多或网络较慢。',
        suggestion: `建议点击下方“改用 ${altGpu} 立即重试”，或确认代理网络通畅后稍后再试。`,
        noChargeLikely: true,
        suggestedGpu: altGpu,
      };
    }
    if (context?.stage === 'MOUNTING_DRIVE' || context?.stage === 'WAITING_DRIVE_AUTH') {
      return {
        kind: 'TIMEOUT',
        title: '挂载 Google Drive 超时',
        reason: '等待浏览器完成 Google Drive 授权或云盘挂载响应超时。',
        suggestion:
          '请点“重新尝试”并在浏览器确认允许 Drive 权限，或先取消勾选“挂载 Google Drive”。',
      };
    }
    return {
      kind: 'TIMEOUT',
      title: '等待 Colab 响应超时',
      reason: '本次操作等待超时已自动中止，可能是网络连接波动或 Google 服务端响应较慢。',
      suggestion: '请检查网络与代理状态是否稳定，然后点击“重新尝试”。',
    };
  }

  if (
    lower.includes('proxyerror') ||
    lower.includes('sslerror') ||
    lower.includes('connectionerror') ||
    lower.includes('failed to resolve') ||
    lower.includes('maxretryerror') ||
    lower.includes('connectionreseterror') ||
    lower.includes('connection was lost') ||
    lower.includes('winerror') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('eai_again') ||
    lower.includes('websocket connection failed') ||
    lower.includes('check your network')
  ) {
    return {
      kind: 'NETWORK',
      title: '无法稳定连接到 Google Colab',
      reason: '本机与 Google Colab 服务器之间的网络连接失败或被中途重置。',
      suggestion: '请检查代理 / VPN 是否正常工作（能正常访问 Google），然后点击“重新尝试”。',
    };
  }

  if (
    lower.includes('unicodedecodeerror') ||
    lower.includes("codec can't decode") ||
    lower.includes('id_ed25519.pub')
  ) {
    return {
      kind: 'ENV_MISSING',
      title: '本机 SSH 密钥编码需要修复',
      reason: '旧版 SSH 公钥文件结尾包含非 ASCII 中文电脑名称，导致 Colab CLI 读取失败。',
      suggestion: '请直接点击“重新尝试”（新版已自动清洗修复公钥为纯英文编码）。',
      noChargeLikely: true,
    };
  }

  if (
    lower.includes('enoent') ||
    lower.includes('is not recognized') ||
    lower.includes('unprotected private key file') ||
    lower.includes('no ssh public key found') ||
    lower.includes('unsupported key type')
  ) {
    return {
      kind: 'ENV_MISSING',
      title: '本地环境工具或密钥异常',
      reason: '未能找到所需的 Python / Colab CLI / OpenSSH 工具，或 SSH 私钥文件权限不符合要求。',
      suggestion: '请点击“重新检测环境”检查本机环境状态后再试。',
    };
  }

  const singleLine = clean.replace(/\s+/gu, ' ').trim();
  const stripped = singleLine
    .replace(/^Error invoking remote method '[^']+':\s*/iu, '')
    .replace(/^(?:HairuiboError|Error):\s*/iu, '')
    .trim();
  if (hasReadableChineseMessage(stripped) && stripped.length <= 140) {
    return {
      kind: 'UNKNOWN',
      title: '操作未能完成',
      reason: stripped,
      suggestion: '可点击“刷新状态”查看账号与实例情况，或直接点“重新尝试”。',
    };
  }

  return {
    kind: 'UNKNOWN',
    title: 'Colab 启动未能完成',
    reason: `云端操作意外中断${exitCode !== null ? `（状态码 ${exitCode}）` : ''}，未能建立可用连接。`,
    suggestion: '建议先点“重新尝试”，或改选 T4 显卡再试；也不会造成额外隐性扣费。',
  };
}

export function explainColabCliError(
  rawText: string,
  exitCode: number | null,
  context?: ColabErrorContext,
): string {
  const guide = analyzeColabCliError(rawText, exitCode, context);
  return `${guide.title}：${guide.reason}`;
}

function parseRequiredSessionName(raw: unknown): string {
  if (typeof raw !== 'string') invalidColabRequest('请指定 Colab 实例名称。');
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64 || trimmed === '?' || /[\r\n\0]/u.test(trimmed))
    invalidColabRequest('Colab 实例名称无效。');
  return trimmed;
}

function parseOptionalSessionName(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  return parseRequiredSessionName(raw);
}

const CONFIG_KEYS = [
  'gpu',
  'highMem',
  'mountDrive',
  'sessionName',
  'remoteComfyDir',
  'remotePort',
  'extraLaunchArgs',
  'preStartScript',
  'authMode',
  'customCliPath',
  'driveModelsDir',
  'localModelsDir',
  'videoModelPreset',
  'autoDownloadMissingModels',
  'syncModelsToLocalSsd',
] as const;

function parsePartialConfig(raw: unknown): Partial<ColabConfig> {
  if (!isRecord(raw)) invalidColabRequest('Colab 配置格式无效。');
  assertAllowedKeys(raw, CONFIG_KEYS, 'Colab 配置包含不支持的字段。');
  const patch: {
    gpu?: ColabGpuType;
    highMem?: boolean;
    mountDrive?: boolean;
    sessionName?: string;
    remoteComfyDir?: string;
    remotePort?: number;
    extraLaunchArgs?: string;
    preStartScript?: string;
    authMode?: ColabAuthMode;
    customCliPath?: string;
    driveModelsDir?: string;
    localModelsDir?: string;
    videoModelPreset?: ColabVideoPresetId;
    autoDownloadMissingModels?: boolean;
    syncModelsToLocalSsd?: boolean;
  } = {};

  if (raw['gpu'] !== undefined) {
    if (typeof raw['gpu'] !== 'string' || !COLAB_GPU_TYPES.includes(raw['gpu'] as ColabGpuType))
      invalidColabRequest('不支持的 Colab GPU 类型。');
    patch.gpu = raw['gpu'] as ColabGpuType;
  }
  if (raw['highMem'] !== undefined) {
    if (typeof raw['highMem'] !== 'boolean') invalidColabRequest('高内存选项无效。');
    patch.highMem = raw['highMem'];
  }
  if (raw['mountDrive'] !== undefined) {
    if (typeof raw['mountDrive'] !== 'boolean') invalidColabRequest('Google Drive 挂载选项无效。');
    patch.mountDrive = raw['mountDrive'];
  }
  if (raw['sessionName'] !== undefined) {
    if (typeof raw['sessionName'] !== 'string' || raw['sessionName'].length > 64)
      invalidColabRequest('实例名称过长或无效。');
    patch.sessionName = sanitizeSessionName(raw['sessionName']);
  }
  if (raw['remoteComfyDir'] !== undefined) {
    const dir = raw['remoteComfyDir'];
    if (typeof dir !== 'string' || dir.length > 512 || /[\r\n\0]/u.test(dir))
      invalidColabRequest('远程 ComfyUI 目录格式无效。');
    patch.remoteComfyDir = dir.trim();
  }
  if (raw['remotePort'] !== undefined) {
    const port = raw['remotePort'];
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535)
      invalidColabRequest('远程 ComfyUI 端口必须是 1024 到 65535 之间的整数。');
    patch.remotePort = port;
  }
  if (raw['extraLaunchArgs'] !== undefined) {
    const args = raw['extraLaunchArgs'];
    if (typeof args !== 'string' || args.length > 512 || /[\r\n\0]/u.test(args))
      invalidColabRequest('启动附加参数不能包含换行或超过 512 字符。');
    patch.extraLaunchArgs = args.trim();
  }
  if (raw['preStartScript'] !== undefined) {
    const script = raw['preStartScript'];
    if (typeof script !== 'string' || script.length > 4096 || script.includes('\0'))
      invalidColabRequest('启动前脚本不能超过 4096 字符。');
    patch.preStartScript = script;
  }
  if (raw['authMode'] !== undefined) {
    if (raw['authMode'] !== 'oauth2' && raw['authMode'] !== 'adc')
      invalidColabRequest('不支持的认证模式。');
    patch.authMode = raw['authMode'];
  }
  if (raw['customCliPath'] !== undefined) {
    const cliPath = raw['customCliPath'];
    if (typeof cliPath !== 'string' || cliPath.length > 512 || /[\r\n\0]/u.test(cliPath))
      invalidColabRequest('自定义 Colab CLI 路径格式无效。');
    patch.customCliPath = cliPath.trim();
  }
  if (raw['driveModelsDir'] !== undefined) {
    const dir = raw['driveModelsDir'];
    if (typeof dir !== 'string' || dir.length > 512 || /[\r\n\0]/u.test(dir))
      invalidColabRequest('Google Drive 模型目录格式无效。');
    patch.driveModelsDir = dir.trim();
  }
  if (raw['localModelsDir'] !== undefined) {
    const dir = raw['localModelsDir'];
    if (typeof dir !== 'string' || dir.length > 512 || /[\r\n\0]/u.test(dir))
      invalidColabRequest('本地高速模型目录格式无效。');
    patch.localModelsDir = dir.trim() || '/content/local-models';
  }
  if (raw['videoModelPreset'] !== undefined) {
    if (
      typeof raw['videoModelPreset'] !== 'string' ||
      !COLAB_VIDEO_PRESETS.includes(raw['videoModelPreset'] as ColabVideoPresetId)
    )
      invalidColabRequest('不支持的视频模型预设。');
    patch.videoModelPreset = raw['videoModelPreset'] as ColabVideoPresetId;
  }
  if (raw['autoDownloadMissingModels'] !== undefined) {
    if (typeof raw['autoDownloadMissingModels'] !== 'boolean')
      invalidColabRequest('自动下载缺失模型选项无效。');
    patch.autoDownloadMissingModels = raw['autoDownloadMissingModels'];
  }
  if (raw['syncModelsToLocalSsd'] !== undefined) {
    if (typeof raw['syncModelsToLocalSsd'] !== 'boolean')
      invalidColabRequest('模型同步到本地盘选项无效。');
    patch.syncModelsToLocalSsd = raw['syncModelsToLocalSsd'];
  }
  return patch;
}

const NO_ARG_OPS = new Set([
  'GET_STATE',
  'REFRESH',
  'INSTALL_CLI',
  'START_LOGIN',
  'CANCEL_LOGIN',
  'LOGOUT',
  'OPEN_BILLING',
  'OPEN_AUTH_URL',
  'CONTINUE_DRIVE_AUTH',
  'CONNECT_MIRROR',
  'DISCONNECT_TUNNEL',
  'STOP_ALL_SESSIONS',
  'CANCEL_OPERATION',
  'CLEAR_LOGS',
]);

export function parseColabRequest(value: unknown): ComfyOverlayColabRequest {
  if (!isRecord(value) || typeof value['op'] !== 'string') invalidColabRequest();
  const op = value['op'];
  if (NO_ARG_OPS.has(op)) {
    assertAllowedKeys(value, ['op']);
    return { op } as ComfyOverlayColabRequest;
  }
  switch (op) {
    case 'SUBMIT_AUTH_CODE': {
      assertAllowedKeys(value, ['op', 'code']);
      const code = value['code'];
      if (typeof code !== 'string' || !code.trim() || code.length > 4096 || /[\r\n\0]/u.test(code))
        invalidColabRequest('请输入有效的 Google 授权码。');
      return { op, code: code.trim() };
    }
    case 'SAVE_CONFIG': {
      assertAllowedKeys(value, ['op', 'config']);
      return { op, config: parsePartialConfig(value['config']) };
    }
    case 'LAUNCH_AND_CONNECT': {
      assertAllowedKeys(value, ['op', 'sessionName']);
      const sessionName = parseOptionalSessionName(value['sessionName']);
      return sessionName ? { op, sessionName } : { op };
    }
    case 'STOP_SESSION': {
      assertAllowedKeys(value, ['op', 'sessionName']);
      return { op, sessionName: parseRequiredSessionName(value['sessionName']) };
    }
    case 'OPEN_COLAB_URL': {
      assertAllowedKeys(value, ['op', 'sessionName']);
      return { op, sessionName: parseRequiredSessionName(value['sessionName']) };
    }
    case 'INSPECT_MODELS': {
      assertAllowedKeys(value, ['op', 'sessionName']);
      const sessionName = parseOptionalSessionName(value['sessionName']);
      return sessionName ? { op, sessionName } : { op };
    }
    case 'PREPARE_MODELS': {
      assertAllowedKeys(value, ['op', 'sessionName', 'downloadMissing', 'syncToLocal']);
      const sessionName = parseOptionalSessionName(value['sessionName']);
      const downloadMissing = value['downloadMissing'];
      const syncToLocal = value['syncToLocal'];
      if (downloadMissing !== undefined && typeof downloadMissing !== 'boolean')
        invalidColabRequest('下载参数无效。');
      if (syncToLocal !== undefined && typeof syncToLocal !== 'boolean')
        invalidColabRequest('同步参数无效。');
      return {
        op,
        ...(sessionName ? { sessionName } : {}),
        ...(downloadMissing !== undefined ? { downloadMissing } : {}),
        ...(syncToLocal !== undefined ? { syncToLocal } : {}),
      };
    }
    case 'DOWNLOAD_CUSTOM_MODEL': {
      assertAllowedKeys(value, [
        'op',
        'sessionName',
        'repoId',
        'remoteFile',
        'category',
        'syncToLocal',
      ]);
      const sessionName = parseOptionalSessionName(value['sessionName']);
      const repoId = value['repoId'];
      const remoteFile = value['remoteFile'];
      const category = value['category'];
      const syncToLocal = value['syncToLocal'];
      if (
        typeof repoId !== 'string' ||
        repoId.trim().length > 160 ||
        !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/u.test(repoId.trim())
      ) {
        invalidColabRequest('模型仓库格式应为 owner/repo，例如 Comfy-Org/MiniMax-H3。');
      }
      if (
        typeof remoteFile !== 'string' ||
        !remoteFile.trim() ||
        remoteFile.trim().length > 256 ||
        remoteFile.startsWith('/') ||
        remoteFile.includes('\\') ||
        remoteFile.includes('..') ||
        /[\s\0]/u.test(remoteFile.trim())
      ) {
        invalidColabRequest('模型文件名或相对路径无效。');
      }
      if (
        typeof category !== 'string' ||
        !COLAB_MODEL_CATEGORIES.includes(category as ColabModelCategory)
      ) {
        invalidColabRequest('不支持的模型分类目录。');
      }
      if (syncToLocal !== undefined && typeof syncToLocal !== 'boolean') {
        invalidColabRequest('同步选项无效。');
      }
      return {
        op,
        repoId: repoId.trim(),
        remoteFile: remoteFile.trim(),
        category: category as ColabModelCategory,
        ...(sessionName ? { sessionName } : {}),
        ...(syncToLocal !== undefined ? { syncToLocal } : {}),
      };
    }
    default:
      invalidColabRequest();
  }
}
