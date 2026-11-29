import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { buildRemoteModelSyncScript } from './colab-models';

it.each(['vae/tiny.bin', 'weights/tiny.bin'])(
  'installs a preset file from %s and reuses it offline',
  (remotePath) => {
    const script = buildRemoteModelSyncScript({
      preset: 'minimax_h3_turbo',
      driveModelsDir: '',
      localModelsDir: '',
      comfyDir: '',
    });
    const exercise = `
import ast, contextlib, io, json, sys, tempfile, types
from pathlib import Path
case = json.loads(sys.stdin.read())
module = ast.parse(case["script"])
spec = {"category":"vae","filename":"tiny.bin","remotePath":case["remotePath"],"repoId":"test/repo","sizeBytes":8,"sizeGbHint":0.01}
with tempfile.TemporaryDirectory() as tmp:
    dest = Path(tmp, "models", "vae", "tiny.bin")
    dest.parent.mkdir(parents=True)
    dest.write_bytes(b"x")
    cfg = dict(preset="test", driveModelsDir="", localModelsDir=str(dest.parents[1]), comfyDir="", specs=[spec], syncToLocal=True, downloadMissing=True)
    for node in module.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "CFG":
            node.value = ast.parse(repr(cfg), mode="eval").body
    run = compile(ast.fix_missing_locations(module), "<model-sync>", "exec")
    calls = []
    def download(repo_id, filename, local_dir, force_download):
        assert force_download and filename == case["remotePath"]
        downloaded = Path(local_dir, filename)
        downloaded.parent.mkdir(parents=True, exist_ok=True)
        downloaded.write_bytes(b"complete")
        calls.append(filename)
        return str(downloaded)
    sys.modules["huggingface_hub"] = types.SimpleNamespace(hf_hub_download=download)
    for _ in range(2):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            exec(run, {})
        report = next(row.split("=", 1)[1] for row in output.getvalue().splitlines() if row.startswith("HAIRUIBO_MODELS_JSON="))
        assert json.loads(report)["readyForVideo"]
    assert calls == [case["remotePath"]] and dest.read_bytes() == b"complete"
`;
    const result = spawnSync('python', ['-B', '-c', exercise], {
      input: JSON.stringify({ script, remotePath }),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  },
);
