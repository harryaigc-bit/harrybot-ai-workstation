"""Deterministic UV rasterization of the same photo/fallback blend recipe.
Imported only by bake-reference-skin.py; no file access or scene mutations.
"""
import numpy as np

def sample(a,uv):
 h,w=a.shape[:2];q=np.clip(uv,0,1)*np.array([w,h])-.5;lo=np.floor(q).astype(int);t=q-lo
 hi=np.clip(lo+1,[0,0],[w-1,h-1]);lo=np.clip(lo,[0,0],[w-1,h-1])
 return (a[lo[:,1],lo[:,0]]*(1-t[:,0,None])+a[lo[:,1],hi[:,0]]*t[:,0,None])*(1-t[:,1,None])+(a[hi[:,1],lo[:,0]]*(1-t[:,0,None])+a[hi[:,1],hi[:,0]]*t[:,0,None])*t[:,1,None]

def raster(size,tri_vertices,tri_uv,photo_uv,blend,lid_mask,photo,confidence,fallback,authored):
 result=np.empty((size,size,3),np.float32)
 for start in range(0,size,64):
  yy,xx=np.mgrid[start:min(start+64,size),:size];uv=np.column_stack(((xx.ravel()+.5)/size,(yy.ravel()+.5)/size));result[start:start+yy.shape[0]]=sample(fallback,uv).reshape(yy.shape[0],size,3)
 written=0
 for ids,uv in zip(tri_vertices,tri_uv):
  q=uv*size-.5;lo=np.maximum(np.floor(q.min(0)).astype(int),0);hi=np.minimum(np.ceil(q.max(0)).astype(int),size-1)
  if np.any(hi<lo):continue
  matrix=np.column_stack((q[1]-q[0],q[2]-q[0]));det=np.linalg.det(matrix)
  if abs(det)<1e-10:continue
  yy,xx=np.mgrid[lo[1]:hi[1]+1,lo[0]:hi[0]+1];points=np.column_stack((xx.ravel(),yy.ravel()));bc=(points-q[0])@np.linalg.inv(matrix).T;bc=np.column_stack((1-bc.sum(1),bc));inside=(bc>=-1e-6).all(1)
  bc=bc[inside];points=points[inside]
  if not len(points):continue
  puv=bc@photo_uv[ids];uvs=(points+.5)/size
  amount=(bc@blend[ids])*sample(confidence,puv)[:,0];under_lid=(bc@lid_mask[ids])[:,None]
  under=sample(fallback,uvs)*(1-under_lid)+sample(authored,uvs)*under_lid
  colour=under*(1-amount[:,None])+sample(photo,puv)*amount[:,None]
  result[points[:,1],points[:,0]]=colour;written+=len(points)
 return result,{'method':'analytic UV triangle rasterization','size':size,'covered_texel_writes':written}
