"""Quantize only static hair attributes using KHR_mesh_quantization.

Python (numpy): SOURCE.glb FRESH_OUTPUT.glb
Head, poses, textures, indices and all other attributes stay byte-identical.
Uses a uniform local scale so the original normals remain valid.
"""
import sys,json,struct,hashlib
from pathlib import Path
import numpy as np
source,out=map(Path,sys.argv[1:]);assert not out.exists()
raw=source.read_bytes();magic,version,length=struct.unpack_from('<III',raw);assert magic==0x46546c67 and version==2 and length==len(raw)
off=12;chunks={}
while off<length:
 n,t=struct.unpack_from('<II',raw,off);chunks[t]=raw[off+8:off+8+n];off+=8+n
g=json.loads(chunks[0x4e4f534a]);binary=chunks[0x004e4942]
mesh_id=next(i for i,m in enumerate(g['meshes']) if m['name']=='GEO-Reference-Short-Strands');mesh=g['meshes'][mesh_id]
assert len(mesh['primitives'])==1 and not mesh['primitives'][0].get('targets')
primitive=mesh['primitives'][0];attrs=primitive['attributes'];nodes=[n for n in g['nodes'] if n.get('mesh')==mesh_id];assert len(nodes)==1;node=nodes[0];assert 'matrix' not in node
components={'VEC2':2,'VEC3':3,'VEC4':4};replacements={};old_views=set();original={}
for semantic in ['POSITION','NORMAL','TANGENT','TEXCOORD_0']:
 if semantic not in attrs:continue
 ai=attrs[semantic];a=g['accessors'][ai];assert a['componentType']==5126 and 'sparse' not in a
 vi=a['bufferView'];bv=g['bufferViews'][vi];k=components[a['type']];assert bv.get('byteStride',k*4)==k*4
 start=bv.get('byteOffset',0)+a.get('byteOffset',0);v=np.frombuffer(binary,dtype='<f4',count=a['count']*k,offset=start).reshape(-1,k).astype(float)
 original[semantic]=v;old_views.add(vi)
 if semantic=='POSITION':
  lower=v.min(0);extent=float(np.ptp(v,axis=0).max());q=np.rint((v-lower)/extent*65535).astype('<u2');restored=q.astype(float)/65535*extent+lower;ctype=5123
 elif semantic in ['NORMAL','TANGENT']:
  q=np.rint(np.clip(v,-1,1)*32767).astype('<i2');restored=q.astype(float)/32767;ctype=5122
 else:
  assert v.min()>=0 and v.max()<=1;q=np.rint(v*65535).astype('<u2');restored=q.astype(float)/65535;ctype=5123
 replacements[ai]=(semantic,q,ctype,restored)
other_views=set()
for i,a in enumerate(g['accessors']):
 if i not in replacements and 'bufferView' in a:other_views.add(a['bufferView'])
 if 'sparse' in a:
  other_views.add(a['sparse']['indices']['bufferView']);other_views.add(a['sparse']['values']['bufferView'])
for im in g.get('images',[]):
 if 'bufferView' in im:other_views.add(im['bufferView'])
assert not old_views&other_views,'Quantized attribute views are shared'
new_binary=bytearray();views=[];remap={}
def append(data,metadata):
 while len(new_binary)%4:new_binary.append(0)
 view={**metadata,'buffer':0,'byteOffset':len(new_binary),'byteLength':len(data)};new_binary.extend(data);views.append(view);return len(views)-1
for i,bv in enumerate(g['bufferViews']):
 if i in old_views:continue
 data=binary[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']];remap[i]=append(data,{k:v for k,v in bv.items() if k not in ['buffer','byteOffset','byteLength']})
for i,a in enumerate(g['accessors']):
 if i not in replacements and 'bufferView' in a:a['bufferView']=remap[a['bufferView']]
 if 'sparse' in a:
  for key in ['indices','values']:a['sparse'][key]['bufferView']=remap[a['sparse'][key]['bufferView']]
for im in g.get('images',[]):
 if 'bufferView' in im:im['bufferView']=remap[im['bufferView']]
errors={}
for ai,(semantic,q,ctype,restored) in replacements.items():
 a=g['accessors'][ai];a['bufferView']=append(q.tobytes(),{'target':34962});a.pop('byteOffset',None);a['componentType']=ctype;a['normalized']=True
 if semantic=='POSITION':a['min']=q.min(0).tolist();a['max']=q.max(0).tolist()
 else:a.pop('min',None);a.pop('max',None)
 errors[semantic]=float(np.abs(restored-original[semantic]).max())
assert errors['POSITION']<5e-6
# Compose the quantization transform within the existing object transform.
x,y,z,w=node.get('rotation',[0,0,0,1]);R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
scale=np.array(node.get('scale',[1,1,1]));translation=np.array(node.get('translation',[0,0,0]));node['translation']=(translation+R@(scale*lower)).tolist();node['scale']=(scale*extent).tolist()
for key in ['extensionsUsed','extensionsRequired']:
 g.setdefault(key,[])
 if 'KHR_mesh_quantization' not in g[key]:g[key].append('KHR_mesh_quantization')
g['bufferViews']=views;g['buffers']=[{'byteLength':len(new_binary)}]
js=json.dumps(g,separators=(',',':')).encode();js+=b' '*((-len(js))%4);new_binary+=b'\0'*((-len(new_binary))%4)
result=struct.pack('<III',0x46546c67,2,28+len(js)+len(new_binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(new_binary),0x004e4942)+new_binary
out.write_bytes(result)
report={'source':str(source.resolve()),'source_sha256':hashlib.sha256(raw).hexdigest(),'output':str(out.resolve()),'sha256':hashlib.sha256(result).hexdigest(),'input_bytes':len(raw),'output_bytes':len(result),'attribute_max_absolute_error':errors,'position_error_units':'metres before existing object transform','untouched':'head, all morph targets, textures, index buffers and all non-hair attributes copied verbatim','extension':'KHR_mesh_quantization'}
out.with_suffix('.quantization.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
