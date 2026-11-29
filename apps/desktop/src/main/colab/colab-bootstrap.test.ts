import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildRemoteComfyBootstrapScript } from './colab-parsers';

describe('Colab dependency recovery', () => {
  it('retries an interrupted installation and skips unchanged successful dependencies', () => {
    const script = buildRemoteComfyBootstrapScript({
      remotePort: 8188, remoteComfyDir: '', mountDrive: false,
      extraLaunchArgs: '', preStartScript: '', starterWorkflows: [],
    });
    const exercise = `
import ast, json, os, sys, tempfile, hashlib, shutil
from unittest.mock import Mock
script = json.loads(sys.stdin.read())
tree = ast.parse(script)
functions = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'ensure_comfy_dependencies']
assert len(functions) == 1, 'dependency recovery is missing'
calls = []
should_fail = True
def run(args, **kwargs):
    calls.append(args)
    if should_fail:
        raise RuntimeError('interrupted install')
subprocess = Mock(run=run)
exec(compile(ast.Module(body=functions, type_ignores=[]), '<dependency-check>', 'exec'))
with tempfile.TemporaryDirectory() as root:
    req = os.path.join(root, 'requirements.txt')
    with open(req, 'w') as f: f.write('example==1')
    try: ensure_comfy_dependencies(root)
    except RuntimeError: pass
    should_fail = False
    ensure_comfy_dependencies(root)
    ensure_comfy_dependencies(root)
    assert len(calls) == 2, calls
    with open(req, 'w') as f: f.write('example==2')
    ensure_comfy_dependencies(root)
    assert len(calls) == 3, calls
print('RECOVERY_OK')
`;
    const result = spawnSync('python', ['-B', '-c', exercise], {
      input: JSON.stringify(script), encoding: 'utf-8', windowsHide: true,
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('RECOVERY_OK');
  });
});
