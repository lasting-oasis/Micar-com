"""Seat swept headlamps on the upper front wings of low sports bodies."""
import numpy as np
from mesh import steps, xyz

def has_fender_lamps(spec):
    return ((spec['mid'] or spec['style']=='sports' or spec['donor']=='mazda-rx-8')
            and spec['face'][0] in ('spear','y','arc','jewel','ellipse'))

class NoseSurface:
    def __init__(self, body):
        pts,faces,_=body.g['paint'].arrays()
        tri=pts[faces]
        # Project the mesh onto a plane facing the approaching driver, tilted toward the sky.
        front=tri[np.max(tri[:,:,2],axis=1)<-.10*body.L]
        # The 812 Superfast lamp faces farther forward at the edge of its long, level bonnet.
        self.up=.28 if body.spec['donor']=='ferrari-812-superfast' else .72
        self.ahead=np.sqrt(1-self.up**2)
        self.tri=xyz(front[:,:,0], front[:,:,1]*self.ahead+front[:,:,2]*self.up,
                     front[:,:,2]*self.ahead-front[:,:,1]*self.up)
        self.bins={}
        for i,t in enumerate(self.tri):
            lo=np.floor(t[:,:2].min(0)*10).astype(int)
            hi=np.floor(t[:,:2].max(0)*10).astype(int)
            for x in range(lo[0],hi[0]+1):
                for y in range(lo[1],hi[1]+1):
                    self.bins.setdefault((x,y),[]).append(i)
        self.cache={}

    def depth_at(self,x,y):
        key=(round(x,6),round(y,6))
        if key in self.cache:return self.cache[key]
        ids=self.bins.get((int(np.floor(x*10)),int(np.floor(y*10))),[])
        if not ids:raise ValueError('Unseated fender lamp')
        a,b,c=self.tri[ids].transpose(1,0,2)
        den=(b[:,1]-c[:,1])*(a[:,0]-c[:,0])+(c[:,0]-b[:,0])*(a[:,1]-c[:,1])
        den[abs(den)<1e-12]=np.nan
        u=((b[:,1]-c[:,1])*(x-c[:,0])+(c[:,0]-b[:,0])*(y-c[:,1]))/den
        v=((c[:,1]-a[:,1])*(x-c[:,0])+(a[:,0]-c[:,0])*(y-c[:,1]))/den
        ok=(u>=-1e-5)&(v>=-1e-5)&(u+v<=1.00001)
        if not np.any(ok):raise ValueError('Fender lamp misses its wing')
        result=np.min((u*a[:,2]+v*b[:,2]+(1-u-v)*c[:,2])[ok])
        self.cache[key]=result
        return result

def add_fender_lamps(body):
    surface=NoseSurface(body)
    style=body.spec['face'][0]
    shallow_bonnet = body.spec['donor'] in ('ferrari-812-gts','ferrari-812-superfast','nissan-z')
    n=12 if body.far else 24
    for sd in (-1,1):
        def place(along,across,out):
            t=.035+(.083 if shallow_bonnet else .115)*along
            frac=.59+.23*along+.077*across
            hood=body.hood(t,frac,sd,0)
            x,y,z=np.moveaxis(hood,-1,0)
            v=y*surface.ahead+z*surface.up
            depth=np.fromiter((surface.depth_at(a,b) for a,b in zip(x.flat,v.flat)),float,count=x.size).reshape(x.shape)-out*(.38 if shallow_bonnet else 1.)
            return xyz(x,v*surface.ahead-depth*surface.up,v*surface.up+depth*surface.ahead)
        def housing(t,r):
            a=t*2*np.pi
            lon=(1+r*np.cos(a))*.5
            return place(lon,r*np.sin(a)*(1.18-.50*lon),.008)
        body.g['dark'].grid(steps(n+1),steps(7),housing,[0,surface.up,-surface.ahead])
        def projector(u,v):
            a=np.pi*2*u;rad=.65+.35*v
            return place(.224+.135*rad*np.cos(a),.47*rad*np.sin(a),.024)
        body.g['head_lenses'].grid(steps(n+1),steps(3),projector,[0,surface.up,-surface.ahead])
        def blade(u,v):
            return place(.315+.59*u,.42-.25*u+(v-.5)*.17,.026)
        body.g['head_lenses'].grid(steps(n),[0,1],blade,[0,surface.up,-surface.ahead])
        if style in ('y','arc'):
            body.g['head_lenses'].grid(steps(n//2),[0,1],
                lambda u,v:place(.55+.30*u,.33-.74*u+(v-.5)*.16,.026),[0,surface.up,-surface.ahead])
        else:
            for t in np.linspace(.43,.82,4):
                body.g['head_lenses'].grid([0,1],[0,1],
                    lambda u,v:place(t+.026*u,-.28+.24*v,.025),[0,surface.up,-surface.ahead])
