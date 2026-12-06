"""Indexed surfaces and the small subset of binary glTF used by the simulator."""
import json
import struct
from collections import defaultdict

import DracoPy
import numpy as np

def xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x,y,z),axis=-1)

def steps(n):
    return np.linspace(0,1,n)

class Surface:
    def __init__(self):
        self.positions = []
        self.faces = []
        self.count = 0

    def grid(self, us, vs, fn, outward):
        u,v = np.meshgrid(us,vs,indexing='ij')
        pos = fn(u,v).reshape(-1,3)
        rows = np.arange(len(pos)).reshape(u.shape)
        a,b,c,d = (rows[:-1,:-1],rows[1:,:-1],rows[1:,1:],rows[:-1,1:])
        faces=np.concatenate((np.stack((a,b,c),-1).reshape(-1,3),np.stack((a,c,d),-1).reshape(-1,3)))
        vertices=pos[faces]
        normals=np.cross(vertices[:,1]-vertices[:,0],vertices[:,2]-vertices[:,0])
        keep=np.linalg.norm(normals,axis=1)>1e-10
        expected=outward(vertices.mean(axis=1)) if callable(outward) else np.asarray(outward)
        if np.sum(normals*expected)<0: faces=faces[:,::-1]
        self.faces.append(faces[keep]+self.count)
        self.positions.append(pos)
        self.count+=len(pos)

    def arrays(self):
        p=np.concatenate(self.positions); faces=np.concatenate(self.faces)
        _,idx,inv=np.unique(np.round(p,6),axis=0,return_index=True,return_inverse=True)
        p=p[idx];faces=inv[faces];tri=p[faces]
        vectors=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        n=np.zeros_like(p)
        for i in range(3):np.add.at(n,faces[:,i],vectors)
        n/=np.maximum(1e-10,np.linalg.norm(n,axis=1))[:,None]
        return p,faces,n

    def ellipsoid(self, centre, radii, rings=8, sides=14):
        def point(u,v):
            lat=u*np.pi;lon=v*np.pi*2
            return centre+xyz(radii[0]*np.sin(lat)*np.cos(lon),radii[1]*np.cos(lat),radii[2]*np.sin(lat)*np.sin(lon))
        self.grid(steps(rings),steps(sides+1),point,lambda p:p-centre)

class Asset:
    def __init__(self):
        self.doc={'asset':{'version':'2.0','generator':'MiCar exterior studio'},'extensionsRequired':['KHR_draco_mesh_compression'],
                  'extensionsUsed':['KHR_draco_mesh_compression'],'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],
                  'materials':[{'name':n} for n in ('paint','glass','dark')],'bufferViews':[],'accessors':[]}
        self.binary=bytearray()

    def primitive(self,surface,material):
        p,f,n=surface.arrays()
        enc=DracoPy.encode(p.astype(float),f.astype('uint32'),normals=n.astype(float),quantization_bits=14,normal_quantization_bits=10,compression_level=7)
        decoded=DracoPy.decode(enc);doc=self.doc
        view=len(doc['bufferViews']);a=len(doc['accessors'])
        doc['bufferViews'].append({'buffer':0,'byteOffset':len(self.binary),'byteLength':len(enc)})
        self.binary.extend(enc);self.binary.extend(b'\0'*(-len(self.binary)%4))
        doc['accessors'].extend([{'componentType':5126,'count':len(decoded.points),'type':'VEC3','min':decoded.points.min(0).tolist(),'max':decoded.points.max(0).tolist()},
            {'componentType':5126,'count':len(decoded.points),'type':'VEC3'},
            {'componentType':5123 if len(decoded.points)<65536 else 5125,'count':decoded.faces.size,'type':'SCALAR'}])
        attrs={('POSITION','NORMAL')[v['attribute_type']]:v['unique_id'] for v in decoded.attributes}
        return {'attributes':{'POSITION':a,'NORMAL':a+1},'indices':a+2,'material':material,'mode':4,
                'extensions':{'KHR_draco_mesh_compression':{'bufferView':view,'attributes':attrs}}}

    def node(self,name,primitives,extras=None):
        doc=self.doc
        node={'name':name,'mesh':len(doc['meshes'])}
        if extras:node['extras']={'micar':json.dumps(extras,separators=(',',':'))}
        doc['scenes'][0]['nodes'].append(len(doc['nodes']));doc['nodes'].append(node)
        doc['meshes'].append({'name':name,'primitives':primitives})

    def lod(self,surfaces,far,extras):
        self.node('far' if far else 'body',[self.primitive(surfaces[name],i) for i,name in enumerate(('paint','glass','dark'))],None if far else extras)
        for name in ('head_lenses','tail_lenses','reverse_lenses'):
            self.node(('far_' if far else '')+name,[self.primitive(surfaces[name],2)])

    def bytes(self):
        self.doc['buffers']=[{'byteLength':len(self.binary)}]
        doc=json.dumps(self.doc,separators=(',',':')).encode()
        doc+=b' '*(-len(doc)%4)
        return b'glTF'+struct.pack('<IIII',2,28+len(doc)+len(self.binary),len(doc),0x4e4f534a)+doc+struct.pack('<II',len(self.binary),0x004e4942)+self.binary
