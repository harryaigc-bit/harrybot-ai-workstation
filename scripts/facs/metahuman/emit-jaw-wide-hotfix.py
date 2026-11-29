"""Package the AU26 delta against the verified Phase 2 source snapshot.

Reads only the five source files and isolated review reports below. Does not
change models, profiles, the Git index, or the earlier patch snapshot.
"""
from pathlib import Path
import difflib
import hashlib
import json
import shutil
import subprocess

root = Path(__file__).resolve().parents[3]
artifact = root / 'docs/m14/facs-au26-wide-field-20261106'
artifact.mkdir(parents=True, exist_ok=True)
baseline = root / '.tmp/m14/facs-phase2-patch-check-20261106'
snapshot = root / '.tmp/m14/facs-au26-wide-patch-check-20261106'
assert not snapshot.exists(), 'Use a new verification directory; never delete an existing snapshot.'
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
patch = artifact / 'au26-wide-field.patch'
patch.write_text(''.join(parts), encoding='utf-8', newline='\n')
directory = '--directory=' + snapshot.relative_to(root).as_posix()
for args in [('apply', '--check', directory, str(patch)), ('apply', directory, str(patch))]:
    subprocess.run(['git', *args], cwd=root, check=True, capture_output=True)
for relative in files:
    assert (snapshot / relative).read_text(encoding='utf-8') == (root / relative).read_text(encoding='utf-8'), relative
verification = {
    'base': 'Verified Phase 2 snapshot; apply AFTER facs-runtime-phase2.patch, not directly to HEAD',
    'patch_sha256': hashlib.sha256(patch.read_bytes()).hexdigest(),
    'files': files, 'patch_check': True, 'round_trip_matches': True, 'cases': []}
labels = ['mh-phase2-final-audit', 'mh-phase2-installed-final'] + [
    f'mh-jaw-wide-installed-final-{v}' for v in (0, 25, 50, 75, 100)] + [
    'mh-jaw-wide-candidate-final', 'mh-jaw-wide-smile-final', 'mh-jaw-wide-au27-final']
for label in labels:
    report = json.loads((root / '.tmp/m14/facs-diagnosis/visual-baseline' / label / 'report.json').read_text(encoding='utf-8'))
    oral = report['oralGeometry']
    verification['cases'].append({
        'label': label, 'result': report['result'], 'asset': report['asset'],
        'browserErrors': report['browserErrors'], 'weights': report.get('portraitWeights'),
        'oralGeometry': oral,
        'cornerDropMm': {side: 1000 * (oral['neutral'][side][1] - oral['posed'][side][1]) for side in ('left','right')},
    })
for stem in ('renderer-tests', 'typecheck', 'candidate-tests', 'build'):
    shutil.copyfile(root / f'.tmp/m14/facs-diagnosis/jaw-wide-{stem}.log', artifact / f'{stem}.log')
(artifact / 'verification.json').write_text(json.dumps(verification, indent=2), encoding='utf-8')
print(json.dumps({'patch': str(patch), 'sha256': verification['patch_sha256'], 'cases': [
    {'label': c['label'], 'chinMm': c['oralGeometry']['chinDeltaMm'],
     'heightMm': c['oralGeometry']['mouthHeightMm'], 'cornersMm': c['cornerDropMm'],
     'flips': [c['oralGeometry']['reversedNeckTriangles'], c['oralGeometry'].get('reversedFlankTriangles')]}
    for c in verification['cases']]}, indent=2))
