"""Read-only GLB oral landmark diagnostic; no textures or credentials decoded."""
import json, struct, sys, numpy as np
from pathlib import Path
path=Path(sys.argv[1]);data=path.read_bytes();length=struct.unpack_from('<I',data,12)[0]
doc=json.loads(data[20:20+length]);binary=28+length
dtype={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}
def accessor(index):
    a=doc['accessors'][index];width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
    def rows(view,offset,count,component,columns):
        v=doc['bufferViews'][view];dt=np.dtype(dtype[component]);start=binary+v.get('byteOffset',0)+offset
        return np.ndarray((count,columns),dt,buffer=data,offset=start,strides=(v.get('byteStride',dt.itemsize*columns),dt.itemsize)).copy()
    result=rows(a['bufferView'],a.get('byteOffset',0),a['count'],a['componentType'],width) if 'bufferView' in a else np.zeros((a['count'],width),np.dtype(dtype[a['componentType']]))
    if 'sparse' in a:
        s=a['sparse'];i=s['indices'];v=s['values'];ids=rows(i['bufferView'],i.get('byteOffset',0),s['count'],i['componentType'],1).ravel()
        result[ids]=rows(v['bufferView'],v.get('byteOffset',0),s['count'],a['componentType'],width)
    return result
for mesh in doc['meshes']:
    if mesh.get('name') not in ['Head','GEO-Teeth']:continue
    p=mesh['primitives'][0];V=accessor(p['attributes']['POSITION']);names=mesh['extras']['targetNames'];D=accessor(p['targets'][names.index('AU26_B')]['POSITION'])
    if mesh['name']=='GEO-Teeth':
        upper=(np.linalg.norm(D,axis=1)<1e-7)&(np.abs(V[:,0])<.012)&(V[:,2]>.005)
        ids=np.flatnonzero(upper);order=ids[np.argsort(V[ids,1])]
        print(json.dumps({'mesh':mesh['name'],'upper_front_count':len(ids),'lowest_fixed_front_vertices_mm':(V[order[:24]]*1000).round(3).tolist(),'bounds_mm':[(V[ids].min(0)*1000).tolist(),(V[ids].max(0)*1000).tolist()]}))
    else:
        mouth=(np.abs(V[:,0])<.003)&(V[:,1]>-.065)&(V[:,1]<-.063)&(V[:,2]>.015)
        lip=accessor(p['targets'][names.index('AU25_B')]['POSITION'])
        print(json.dumps({'mesh':'Head','contact_samples_xyz_mm_AU25_dy_mm':np.column_stack((V[mouth]*1000,lip[mouth,1]*1000)).round(3).tolist()}))
