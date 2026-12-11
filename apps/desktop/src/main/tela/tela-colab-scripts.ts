import type { TelaModelFamily, TelaRecipeId } from '@hairuibo/ipc-contracts';
import {
  modelsFor,
  serveArguments,
  TELA_LINUX_ARCHIVE,
  TELA_LINUX_SHA256,
  TELA_RELEASE_ROOT,
  TELA_REMOTE_MODELS,
  TELA_REMOTE_PORT,
  TELA_REMOTE_RUNTIME,
  TELA_VERSION,
  validateDriveRoot,
} from './tela-model-specs';

const PYTHON_COMMON = String.raw`
import json, os, pathlib, shutil, signal, subprocess, tarfile, tempfile, time, urllib.request, uuid

repo = pathlib.Path(settings["root"])
runtime = pathlib.Path(settings["runtime"])
local_models = pathlib.Path(settings["models"])
version = settings["version"]
digest = settings["digest"]
runtime.mkdir(mode=0o700, parents=True, exist_ok=True)
runtime_bin = runtime / version
archive = repo / "releases" / version / settings["archive"]
sum_list = archive.parent / "SHA256SUMS.txt"

def ok_file(path, size):
    return path.is_file() and path.stat().st_size == size

def fetch(url, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(destination.name + "." + uuid.uuid4().hex + ".partial")
    try:
        with urllib.request.urlopen(url, timeout=60) as response, temporary.open("xb") as out:
            shutil.copyfileobj(response, out, 4 * 1024 * 1024)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)

def platform_gpu():
    result = subprocess.check_output(
        ["nvidia-smi", "--query-gpu=name,compute_cap", "--format=csv,noheader,nounits"], text=True,
    ).splitlines()[0]
    name, arch = [text.strip() for text in result.split(",", 1)]
    if ("L4" in name.split() and arch == "8.9") or (arch in ("12.0", "12.1") and "RTX PRO 6000" in name):
        return name, arch
    raise RuntimeError("Tela 云端仅支持 Colab L4 (sm_89) 或 G4 (Blackwell)，当前为 " + name)

def verify_archive(prepare=False):
    if not sum_list.is_file():
        raise RuntimeError("找不到官方 SHA256SUMS.txt，请先在工作站预置 Tela 云盘库。")
    hashes = dict((name.lstrip("*"), sha) for sha, name in
                  (line.split(maxsplit=1) for line in sum_list.read_text().splitlines() if line.strip()))
    if hashes.get(archive.name) != digest:
        raise RuntimeError("Tela 发布包官方 SHA-256 与 v0.5.1 固定指纹不匹配。")
    if not archive.is_file():
        if not prepare:
            raise RuntimeError("找不到 Tela 官方发布包，请先在工作站预置 Tela 云盘库。")
        fetch(settings["release"] + "/" + archive.name, archive)
    actual = subprocess.check_output(["sha256sum", str(archive)], text=True).split()[0]
    if actual != digest and prepare:
        fetch(settings["release"] + "/" + archive.name, archive)
        actual = subprocess.check_output(["sha256sum", str(archive)], text=True).split()[0]
    if actual != digest:
        raise RuntimeError("Tela 发布包 SHA-256 核验失败。")

def install_runtime():
    marker = runtime_bin / ".verified-sha256"
    if marker.is_file() and marker.read_text() == digest and (runtime_bin / "bin" / "tela").is_file():
        return
    verify_archive()
    with tempfile.TemporaryDirectory(prefix="unpack-", dir=runtime) as temp:
        staged = pathlib.Path(temp) / version
        with tarfile.open(archive, "r:gz") as package:
            package.extractall(staged, filter="data")
        if not (staged / "bin" / "tela").is_file() or not (staged / "lib").is_dir():
            raise RuntimeError("Tela 官方发布包缺少运行文件。")
        (staged / ".verified-sha256").write_text(digest)
        if runtime_bin.exists():
            shutil.rmtree(runtime_bin)
        os.replace(staged, runtime_bin)

def parent_models():
    if settings["reuse"]:
        drive = pathlib.Path("/content/drive/MyDrive")
        return [drive / "ComfyUI_Cloud_2026/models", drive / "ComfyUI-Cloud/models"]
    return []

def pick_model(group, download, inspect_local=False, blackwell=False):
    required = group["required"]
    choices = [required, *(group["alternatives"] if blackwell and settings["reuse"] else [])]
    for model in choices:
        relative = model["relativePath"]
        stored = repo / "models" / relative
        if inspect_local and ok_file(local_models / relative, model["size"]):
            return model, local_models / relative, False
        if ok_file(stored, model["size"]):
            return model, stored, False
        for source in parent_models():
            prior = source / relative
            if ok_file(prior, model["size"]):
                return model, prior, True
    if not download:
        return required, None, False
    from huggingface_hub import hf_hub_download
    print("TELA_MODELS: " + required["relativePath"], flush=True)
    cached = pathlib.Path(hf_hub_download(
        repo_id=required["source"], revision=required["revision"], filename=required["remotePath"],
        local_dir=repo / ".hf-downloads" / required["source"].replace("/", "-"),
    ))
    if not ok_file(cached, required["size"]):
        raise RuntimeError("Hugging Face 文件大小与固定版本不匹配：" + required["remotePath"])
    stored = repo / "models" / required["relativePath"]
    stored.parent.mkdir(parents=True, exist_ok=True)
    os.replace(cached, stored)
    return required, stored, False

def copy_to_local(source, destination, size):
    if ok_file(destination, size):
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(destination.name + "." + uuid.uuid4().hex + ".partial")
    try:
        shutil.copyfile(source, temporary)
        if not ok_file(temporary, size):
            raise RuntimeError("拷入 NVMe 时模型大小发生变化：" + destination.name)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)

def repo_row(model, source, reused):
    relative = model["relativePath"]
    return {
        "key": model["key"], "relativePath": relative, "sizeGbHint": round(model["size"] / 1e9, 2),
        "inDriveOrSource": source is not None and source != local_models / relative,
        "inLocalRuntime": ok_file(local_models / relative, model["size"]), "reusedFromExistingDrive": reused,
    }

def emit_repo(rows):
    print("HAIRUIBO_TELA_REPO_JSON=" + json.dumps([{
        "key": "tela", "relativePath": "releases/" + version + "/" + archive.name, "sizeGbHint": 0.61,
        "inDriveOrSource": archive.is_file(), "inLocalRuntime": (runtime_bin / "bin/tela").is_file(),
    }, *rows]), flush=True)

def health():
    try:
        with urllib.request.urlopen("http://127.0.0.1:" + str(settings["port"]) + "/health", timeout=2) as response:
            return json.load(response)
    except (OSError, ValueError):
        return {}

def owned_pid():
    if not owned.is_file():
        return None
    try:
        data = json.loads(owned.read_text())
        proc = pathlib.Path("/proc") / str(int(data["pid"]))
        if proc.joinpath("exe").resolve(strict=True) == runtime_bin / "bin/tela":
            return data
    except (OSError, ValueError, KeyError):
        pass
    return None

def emit_ready(info):
    print("HAIRUIBO_TELA_DOCTOR_JSON=" + json.dumps(info), flush=True)
    print("TELA_READY", flush=True)
`;

function buildScript(root: string, settings: object, body: string): string {
  const json = JSON.stringify({
    root: validateDriveRoot(root),
    runtime: TELA_REMOTE_RUNTIME,
    models: TELA_REMOTE_MODELS,
    port: TELA_REMOTE_PORT,
    version: TELA_VERSION,
    release: TELA_RELEASE_ROOT,
    archive: TELA_LINUX_ARCHIVE,
    digest: TELA_LINUX_SHA256,
    ...settings,
  });
  return `settings = __import__("json").loads(${JSON.stringify(json)})\n${PYTHON_COMMON}\n${body}`;
}

export function buildTelaDrivePrepareScript(
  driveRoot: string,
  reuse: boolean,
  gpu: 'L4' | 'G4' = 'L4',
): string {
  const unique = new Map(
    [...modelsFor('fl2va', 'fast_8s_lora', gpu), ...modelsFor('ref2va', 'fast_8s_lora', gpu)].map(
      (entry) => [entry.required.key, entry],
    ),
  );
  return buildScript(
    driveRoot,
    { reuse, files: [...unique.values()] },
    String.raw`
_, arch = platform_gpu()
print("TELA_MODELS: 校验官方 Tela v0.5.1 发布包", flush=True)
fetch(settings["release"] + "/SHA256SUMS.txt", sum_list)
verify_archive(prepare=True)
rows = []
for group in settings["files"]:
    model, source, reused = pick_model(group, download=True, blackwell=arch.startswith("12."))
    rows.append(repo_row(model, source, reused))
emit_repo(rows)
`,
  );
}

export function buildTelaColdStartScript(options: {
  readonly driveRoot: string;
  readonly family: TelaModelFamily;
  readonly recipe: TelaRecipeId;
  readonly gpu: 'L4' | 'G4';
  readonly reuse: boolean;
  readonly recover?: boolean;
  readonly spark?: boolean;
}): string {
  const spark = options.spark ?? true;
  const model = options.family + ':' + options.recipe;
  return buildScript(
    options.driveRoot,
    {
      reuse: options.reuse,
      files: modelsFor(options.family, options.recipe, options.gpu),
      args: serveArguments(TELA_REMOTE_MODELS, options.family, options.recipe, TELA_REMOTE_PORT,
        undefined, undefined, spark),
      identity: model + (spark ? ':spark=on' : ':spark=off'),
      legacyIdentity: model + (spark ? ':spark' : ''),
      recover: options.recover === true,
    },
    String.raw`
gpu_name, arch = platform_gpu()
owned = runtime / "server.json"
current = owned_pid()
info = health()
allowed_identities = [settings["identity"]]
if settings["recover"]:
    allowed_identities.append(settings["legacyIdentity"])
if current and current["identity"] in allowed_identities and info.get("status") == "ok":
    emit_ready({"gpu": {"cc": int(arch.replace(".", "")), "name": gpu_name}})
    raise SystemExit()
if settings["recover"]:
    print("TELA_RUNTIME_GONE", flush=True)
    raise RuntimeError("原 Tela 运行时已停止或已切换模型，无法恢复已提交任务。")
if info and not current:
    raise RuntimeError("Tela 远程端口已被其他服务占用。")
if info.get("jobs_queued", 0) or info.get("jobs_in_progress", 0):
    raise RuntimeError("Tela 算力引擎仍在渲染，请等待当前队列完成。")
if current:
    os.kill(current["pid"], signal.SIGTERM)
    for attempt in range(100):
        if not owned_pid():
            break
        time.sleep(0.1)
    else:
        raise RuntimeError("无法安全停止上一个 Tela 进程。")
    owned.unlink(missing_ok=True)

print("TELA_MODELS: 正在同步本次任务所需的模型", flush=True)
install_runtime()
rows = []
text_quant = "w4a8"
for group in settings["files"]:
    model, source, reused = pick_model(group, download=False, inspect_local=True, blackwell=arch.startswith("12."))
    if source is None:
        raise RuntimeError("缺少模型 " + model["relativePath"] + "，请先点击「云盘模型库检查/一键预置」。")
    destination = local_models / model["relativePath"]
    copy_to_local(source, destination, model["size"])
    rows.append(repo_row(model, source, reused))
    if model["key"] == "encoder" and "nvfp4" in model["relativePath"]:
        text_quant = "nvfp4a8"
emit_repo(rows)

binary = runtime_bin / "bin/tela"
for name in ("cache", "output", "tmp"):
    (runtime / name).mkdir(mode=0o700, exist_ok=True)
env = {**os.environ, "TELA_CACHE": str(runtime / "cache"), "TELA_OUTPUT_DIR": str(runtime / "output"),
       "TMPDIR": str(runtime / "tmp")}
args = [str(binary), "doctor", "--json", "--models", str(local_models)]
result = subprocess.run(args, cwd=runtime_bin, env=env, capture_output=True, text=True, timeout=20)
doctor = json.loads(result.stdout)
if result.returncode or not doctor.get("ok"):
    raise RuntimeError("Tela doctor 校验失败：" + json.dumps(doctor))
print("TELA_SERVER: 正在启动 Tela", flush=True)
with (runtime / "server.log").open("wb") as output:
    server = subprocess.Popen([str(binary), *settings["args"], "--quant", "text=" + text_quant],
                              cwd=runtime_bin, env=env, stdin=subprocess.DEVNULL,
                              stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
try:
    owned.write_text(json.dumps({"pid": server.pid, "identity": settings["identity"]}))
    for attempt in range(180):
        if server.poll() is not None:
            with (runtime / "server.log").open("rb") as output:
                output.seek(max(0, output.seek(0, os.SEEK_END) - 4000))
                raise RuntimeError("Tela serve 提前退出：" + output.read().decode("utf-8", "replace"))
        if health().get("status") == "ok":
            emit_ready(doctor)
            break
        time.sleep(1)
    else:
        raise RuntimeError("Tela 服务启动后未通过 /health 探测。")
except BaseException:
    server.terminate()
    owned.unlink(missing_ok=True)
    raise
`,
  );
}
