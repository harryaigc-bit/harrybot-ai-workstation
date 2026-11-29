"""Emit the complete FACS runtime patch and prove it applies to a HEAD snapshot.
Only the explicit source whitelist below is read. No profiles or assets copied.
"""
from pathlib import Path
import subprocess, difflib, json

root=Path(__file__).resolve().parents[3]
prefix='apps/desktop/src/renderer/facs/'
files=[prefix+p for p in [
    'HeadPreview.tsx','facs-runtime-controller.ts','head-preview-controller.ts','head-preview-runtime.ts',
    'facs-runtime-controller.test.ts','ui-contract/workspace.test.ts',
    'facial-deformation.ts','facial-deformation.test.ts','facial-response.ts','facial-response.test.ts',
    'portrait-materials.ts','portrait-materials.test.ts',
]]
def git(*args,check=True):
    return subprocess.run(['git',*args],cwd=root,capture_output=True,check=check)
artifact=root/'docs/m14/facs-phase2-hotfix-20261106';artifact.mkdir(parents=True,exist_ok=True)
snapshot=root/'.tmp/m14/facs-phase2-patch-check-20261106';assert not snapshot.exists()
snapshot.mkdir(parents=True)
parts=[]
for relative in files:
    old=git('show','HEAD:'+relative,check=False)
    if old.returncode==0:
        target=snapshot/relative;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(old.stdout)
        parts.append(git('diff','--no-ext-diff','--no-color','HEAD','--',relative).stdout.decode('utf-8'))
    else:
        content=(root/relative).read_text(encoding='utf-8')
        parts.append(f'diff --git a/{relative} b/{relative}\nnew file mode 100644\n'+''.join(difflib.unified_diff([],content.splitlines(keepends=True),fromfile='/dev/null',tofile='b/'+relative)))
patch=artifact/'facs-runtime-phase2.patch';patch.write_text(''.join(parts),encoding='utf-8',newline='\n')
directory='--directory='+snapshot.relative_to(root).as_posix()
git('apply','--check',directory,str(patch))
git('apply',directory,str(patch))
for relative in files:
    assert (snapshot/relative).read_text(encoding='utf-8')==(root/relative).read_text(encoding='utf-8'),relative
report={'base_commit':git('rev-parse','HEAD').stdout.decode().strip(),'patch':str(patch),'file_count':len(files),'applies_to_head_snapshot':True,'round_trip_matches_working_sources':True,'snapshot':str(snapshot),'files':files}
(artifact/'patch-validation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
