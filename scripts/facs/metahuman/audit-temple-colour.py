"""Read-only UV skin and scalp sampling for the temple transition."""
import bpy,numpy as np,json,sys
from pathlib import Path
source,out=map(Path,sys.argv[sys.argv.index('--')+1:]);bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
head=bpy.data.objects['Head'];me=head.data;V=np.array([v.co[:] for v in me.vertices]);N=np.array([v.normal[:] for v in me.vertices]);lv=np.array([l.vertex_index for l in me.loops]);uv=np.array([d.uv[:] for d in me.uv_layers[0].data]);count=np.maximum(np.bincount(lv,minlength=len(V)),1)
def sample(im):
 w,h=im.size;a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);a=a.reshape(h,w,4);xy=np.clip(np.rint(uv*[w-1,h-1]).astype(int),[0,0],[w-1,h-1]);rgb=a[xy[:,1],xy[:,0],:3]
 if im.colorspace_settings.name=='sRGB':rgb=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
 value=np.zeros_like(V)
 np.add.at(value,lv,rgb);return value/count[:,None]
mat=me.materials[0];im=next(n.image for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and 'basecolor' in n.image.name)
colour=sample(im);authored=sample(bpy.data.images['face_basecolor.jpg']);ao=sample(bpy.data.images['scalp_hair_occlusion'])[:,0]
np.savez_compressed(out,V=V,N=N,colour=colour,authored=authored,ao=ao)
report={}
for side,sign in [('left',1),('right',-1)]:
 for y0,y1,label in [(-.02,.005,'front'),(.005,.025,'transition'),(.025,.050,'side')]:
  mask=(V[:,0]*sign>.035)&(V[:,0]*sign<.065)&(V[:,1]>y0)&(V[:,1]<y1)&(V[:,2]>-.015)&(V[:,2]<.030)&(ao>.8)
  report[side+'_'+label]={'n':int(mask.sum()),'current':np.median(colour[mask],axis=0).tolist(),'authored':np.median(authored[mask],axis=0).tolist()}
out.with_suffix('.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
