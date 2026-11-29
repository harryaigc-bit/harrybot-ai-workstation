"""Read-only image silhouette rows, with explicit skin-colour segmentation limits.
Blender -- REFERENCE.png PORTRAIT.png REPORT.json
"""
import bpy,numpy as np,json,sys
from pathlib import Path
args=sys.argv[sys.argv.index('--')+1:];reference,portrait,out=map(Path,args[:3]);hair=len(args)>3 and args[3]=='hair';rows=list(range(100,521,20)) if hair else list(range(740,961,20));report={'reference':str(reference),'portrait':str(portrait),'method':'Dark hair bounds at selected rows; no depth inference' if hair else 'RGB skin mask bounds at selected rows; ears excluded by row range; no depth inference','rows':[]}
arrays=[]
for file in [reference,portrait]:
 im=bpy.data.images.load(str(file.resolve()),check_existing=False);w,h=im.size;assert [w,h]==[1312,1199]
 a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);rgb=a.reshape(h,w,4)[::-1,:,:3];mask=rgb.max(2)<.24 if hair else (rgb[:,:,0]>rgb[:,:,1]*1.08)&(rgb[:,:,0]>rgb[:,:,2]*1.1);arrays.append(mask)
for y in rows:
 bounds=[]
 for mask in arrays:
  xs=np.nonzero(mask[y]& (np.arange(1312)>300)&(np.arange(1312)<1010))[0];bounds.append([int(xs.min()),int(xs.max())])
 report['rows'].append({'y':y,'reference':bounds[0],'model':bounds[1],'signed_error_px':(np.array(bounds[1])-bounds[0]).tolist()})
out.write_text(json.dumps(report,indent=2));print(json.dumps(report))
