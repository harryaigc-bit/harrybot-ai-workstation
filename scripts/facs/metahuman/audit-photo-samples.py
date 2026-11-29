"""Read-only compare fixed-camera skin texels, projection UV and source pixels."""
import bpy,numpy as np,json,sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
source=Path(sys.argv[sys.argv.index('--')+1]);bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];me=head.data;me.calc_loop_triangles();V=np.array([v.co[:] for v in me.vertices]);T=np.array([t.vertices[:] for t in me.loop_triangles]);tree=BVHTree.FromPolygons(V.tolist(),T.tolist(),all_triangles=True)
C=np.array(bpy.context.scene.camera.location);f=1312*85/36;uv=me.uv_layers['DiffuseUV'];project=me.uv_layers['UV_ReferencePhoto'];mat=me.materials[0]
im=next(n.image for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and 'basecolor' in n.image.name)
px=np.empty(im.size[0]*im.size[1]*4,np.float32);im.pixels.foreach_get(px);px=px.reshape(im.size[1],im.size[0],4)
def point(u,v):
 direction=Vector(((u-656)/f,1,(599.5-v)/f));p,n,i,dist=tree.ray_cast(Vector(C),direction.normalized());tr=me.loop_triangles[i];a,b,c=V[T[i]];w=np.linalg.lstsq(np.column_stack((b-a,c-a)),np.array(p)-a,rcond=None)[0];w=np.r_[1-w.sum(),w]
 q=w@np.array([uv.data[j].uv[:] for j in tr.loops]);qp=w@np.array([project.data[j].uv[:] for j in tr.loops]);ij=np.clip(np.rint(q*np.array(im.size)).astype(int),0,np.array(im.size)-1)
 view=C-np.array(p);view/=np.linalg.norm(view);facing=float(np.dot(n,view))
 vertex_info=[]
 for vi in T[i]:
  delta=C-V[vi];length=np.linalg.norm(delta);delta/=length;hit,_,_,_=tree.ray_cast(Vector(C),Vector(-delta),float(length+.002))
  vertex_info.append({'id':int(vi),'facing':float(np.dot(me.vertices[vi].normal,delta)),'visibility_error_mm':float(np.linalg.norm(np.array(hit)-V[vi])*1000)})
 return {'pixel':[u,v],'position':list(p),'uv':q.tolist(),'reference_uv_pixel':[float(qp[0]*1312),float((1-qp[1])*1199)],'stored_srgb':px[ij[1],ij[0],:3].tolist(),'facing':facing,'triangle':int(i),'vertex_info':vertex_info}
report={'source':str(source),'image':im.name,'image_size':list(im.size),'points':[point(u,v) for u,v in [(485,465),(505,450),(530,458),(550,465),(580,475),(755,460),(825,460),(510,400),(600,680),(860,860),(850,880),(825,910),(810,930)]]}
print('SAMPLES '+json.dumps(report))
