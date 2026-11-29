"""Package and verify the chin/inner-lip delta against the previous AU26 snapshot.

Never writes model binaries, profiles, Git index, or previous snapshots.
"""
from pathlib import Path
import difflib
import hashlib
import json
import shutil
import subprocess

root = Path(__file__).resolve().parents[3]
artifact = root / 'docs/m14/facs-chin-oral-repair-20261106'
artifact.mkdir(parents=True, exist_ok=True)
baseline = root / '.tmp/m14/facs-au26-wide-patch-check-20261106'
snapshot = root / '.tmp/m14/facs-chin-oral-patch-check-20261106'
assert not snapshot.exists(), 'Use a new verification directory; preserve old evidence.'
files = ['apps/desktop/src/renderer/facs/' + f for f in (
    'facial-deformation.ts', 'portrait-materials.ts', 'facial-deformation.test.ts',
    'facs-runtime-controller.test.ts', 'portrait-materials.test.ts')]
parts = []
for relative in files:
    old = (baseline / relative).read_text(encoding='utf-8')
    new = (root / relative).read_text(encoding='utf-8')
    target = snapshot / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(old, encoding='utf-8', newline='\n')
    parts.append(f'diff --git a/{relative} b/{relative}\n' + ''.join(difflib.unified_diff(
        old.splitlines(keepends=True), new.splitlines(keepends=True),
        fromfile='a/' + relative, tofile='b/' + relative)))
patch = artifact / 'chin-oral-repair.patch'
patch.write_text(''.join(parts), encoding='utf-8', newline='\n')
directory = '--directory=' + snapshot.relative_to(root).as_posix()
for args in [('apply', '--check', directory, str(patch)), ('apply', directory, str(patch))]:
    subprocess.run(['git', *args], cwd=root, check=True, capture_output=True)
for relative in files:
    assert (snapshot / relative).read_text(encoding='utf-8') == (root / relative).read_text(encoding='utf-8')
labels = [f'mh-chin-oral-installed-accepted-{v}' for v in (0, 25, 50, 75, 100)] + [
    'mh-chin-oral-candidate-accepted-0', 'mh-chin-oral-candidate-accepted-100',
    'mh-chin-oral-smile-accepted', 'mh-chin-oral-au27-accepted']
cases = []
for label in labels:
    report = json.loads((root / '.tmp/m14/facs-diagnosis/visual-baseline' / label / 'report.json').read_text(encoding='utf-8'))
    oral = report['oralGeometry']
    assert report['result'] == 'CAPTURED' and not report['browserErrors'], label
    assert oral['reversedNeckTriangles'] == oral['reversedFlankTriangles'] == 0, label
    cases.append({k: report.get(k) for k in ('label', 'asset', 'result', 'browserErrors', 'portraitWeights', 'oralGeometry', 'facialResponse')})
verification = {
    'base': 'Verified AU26 wide-field snapshot; apply after Phase 2 and au26-wide-field.patch, not directly to HEAD',
    'head': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
    'commit_created': False, 'patch_sha256': hashlib.sha256(patch.read_bytes()).hexdigest(),
    'files': files, 'patch_check': True, 'round_trip_matches': True, 'cases': cases,
}
for stem in ('renderer-tests', 'typecheck', 'candidate-tests', 'build'):
    shutil.copyfile(root / f'.tmp/m14/facs-diagnosis/chin-oral-{stem}.log', artifact / f'{stem}.log')
(artifact / 'verification.json').write_text(json.dumps(verification, indent=2), encoding='utf-8')
print(json.dumps({'sha256': verification['patch_sha256'], 'bytes': patch.stat().st_size, 'cases': [
    {'label': c['label'], 'chinMm': c['oralGeometry']['chinDeltaMm'],
     'heightMm': c['oralGeometry']['mouthHeightMm'], 'flips': [c['oralGeometry']['reversedNeckTriangles'], c['oralGeometry']['reversedFlankTriangles']]}
    for c in cases]}, indent=2))
