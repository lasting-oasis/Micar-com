"""Loft the individual scan sections, build open wheel arches, fit body panels and glazing."""
from collections import defaultdict
import numpy as np
from scipy.interpolate import PchipInterpolator
from mesh import Surface, steps, xyz
from profiles import STATIONS

def ramp(value, start, end):
    x=np.clip((value-start)/max(.00001,end-start),0,1)
    return x*x*(3-2*x)

class Body:
    def __init__(self,spec,far=False):
        self.spec=spec;self.far=far
        self.L=spec['length'];self.H=spec['height'];self.frame=spec['frame']
        self.pickup=spec['style']=='truck';self.tall=spec['style'] in ('suv','truck','van','wagon')
        self.g=defaultdict(Surface)
        for key in ('width','deck','roof','roofwidth'):
            setattr(self,key,PchipInterpolator(STATIONS,spec[key]))
        self.floor=max(.102,min(.295,self.H*(.125 if self.tall else .083)))
        self.axles=spec['axles']
        self.flank=(0,.32,.53,.68,.80,.90,.965,.991,1,.991,.979)
        self.tw=spec['tyre']

    def wheel_x(self,axle):
        t,r=axle
        return float(self.width(t))-.026

    def bottom(self,t):
        b=self.floor+.018*(2*t-1)**4
        for at,r in self.axles:
            z=abs(t-at)*self.L;R=r+.033+.028*r
            arc=r+np.sqrt(np.maximum(0,R*R-z*z))
            edge=np.clip(1-(z-R)/.028,0,1)
            b=np.maximum(b,b+(arc-b)*edge)
        return b

    def z(self,t,x,y):
        # Bring the centre of each bumper forward of its corners. All fascia parts use this same surface.
        a=abs(x)/self.width(t);h=self.deck(t)
        nose=np.maximum(0,1-(t-STATIONS[0])/.105)**2
        tail=np.maximum(0,1-(STATIONS[-1]-t)/.09)**2
        # Recess the sill and the top edge of both bumpers around a fuller middle section.
        v=np.clip((y-self.floor)/(h-self.floor),0,1)
        crown=(.015-.038*(abs(v-.49)*2)**2) if self.spec['box'] else (.032-.116*(abs(v-.49)*2)**2.2)
        return self.L*(t-.5)+(tail-nose)*(.034*self.L*(1-a**2.7)+crown)

    def section(self,t):
        w=self.width(t);deck=self.deck(t);bottom=self.bottom(t)
        high=np.maximum(deck+(.014 if self.tall else .029),bottom+.055)
        if self.spec['mid']:
            high+=.038*np.exp(-((t-.75)/.125)**2)
        top=np.maximum(high-.129,bottom+.023)
        return [deck,deck+.003,deck-.005,deck+.39*(high-deck),high,high-.007,
                np.maximum(high-.042,bottom+.042),np.maximum(high-.082,bottom+.031),
                top,bottom+.41*(top-bottom),bottom],w

    def bed_weight(self,t):
        return ramp(t,self.frame[3]+.012,self.frame[3]+.036)*(1-ramp(t,.91,.94))

    def shell(self,t,k,sd):
        heights,w=self.section(t);idx=np.minimum(k.astype(int),len(heights)-2);mix=k-idx
        def interp(vals):
            return np.choose(idx,vals[:-1])*(1-mix)+np.choose(idx,vals[1:])*mix
        frac=interp(self.flank);y=interp(heights)
        taper=np.interp(k,[0,6,8,9,10],[0,0,.002,.024,.053])
        # Leave the wheel lips proud of the more deeply sculpted sill between the axles.
        sill_scale=np.clip((heights[0]-self.bottom(t))/(self.H*.48),.15,1)
        x=sd*w*(frac-taper*sill_scale)
        if self.pickup:
            y-=self.H*.218*(1-ramp(frac,.69,.83))*self.bed_weight(t)
        if self.spec['open']:
            y-=self.H*.17*(1-ramp(frac,.60,.83))*ramp(t,self.frame[1],self.frame[1]+.04)*(1-ramp(t,self.frame[2],self.frame[2]+.05))
        return xyz(x,y,self.z(t,x,y))

    def hood(self,t,frac,sd,offset=.004):
        k=np.interp(frac,self.flank[:8],np.arange(8))
        p=self.shell(t,k,sd);p[...,1]+=offset
        return p

    def side(self,t,q,sd,offset=0):
        # q=0 at the sill and q=1 at the shoulder, on the same sheet as the painted door.
        k=np.interp(q,[0,.20,.53,.77,1],[10,9.48,8.60,7.42,6])
        p=self.shell(t,k,sd);p[...,0]+=sd*offset
        return p

    def cabin(self,t,u,sd,offset=0):
        f0,f1,r1,r0=self.frame
        belt=self.deck(t)+.002
        height=np.maximum(.006,self.roof(t)-belt)*ramp(t,f0,f0+.037)*(1-ramp(t,r0-.04,r0))
        if self.spec['open']:
            # The screen remains at roadster height even where the source was scanned roof down.
            height=np.where(t<=f1,np.maximum(height,(self.H*.22)*ramp(t,f0,f1)),height)
        cabin_w=self.width(t)*(.935 if self.tall else .926)
        shoulder=np.clip(self.roofwidth(t),.65,.93)
        expo=np.clip(np.log(.40)/np.log(shoulder),2.6,9.7)
        y=belt+height*(1-u**expo)
        x=sd*(cabin_w*u+offset*u)
        y+=offset*(1-.52*u)
        return xyz(x,y,self.z(t,x,y))

    def fascia(self,dir,xfrac,v,offset):
        t=STATIONS[0] if dir==-1 else STATIONS[-1]
        x=xfrac*self.width(t)
        hi=self.deck(t)
        y=self.floor+.014+(hi-self.floor-.037)*v
        return xyz(x,y,self.z(t,x,y)+dir*offset)

    def make_shell(self):
        far=self.far
        ts=list(np.linspace(STATIONS[0],STATIONS[-1],32 if far else 63))
        for at,r in self.axles:
            R=(r+.033+.028*r)/self.L
            ts.extend(at+np.cos(np.linspace(0,np.pi,15 if far else 29))*R)
            ts.extend([at-R-.028/self.L,at+R+.028/self.L])
        if self.pickup:ts.extend([self.frame[3]+.012,self.frame[3]+.036,.91,.94])
        ts=np.unique(np.clip(ts,STATIONS[0],STATIONS[-1]))
        for sd in (-1,1):
            self.g['paint'].grid(ts,np.arange(len(self.flank)),lambda t,k:self.shell(t,k,sd),[sd,1,0])
            def ret(t,k):
                p=self.shell(t,np.full_like(t,10),sd)
                p[...,0]*=1-.3*k;p[...,1]-=.014*k;return p
            self.g['dark'].grid(ts,[0,1],ret,[0,-1,0])
            f0,f1,r1,r0=self.frame
            end=f1 if self.spec['open'] else r0
            self.g['paint'].grid(np.linspace(f0,end,20 if far else 44),steps(9 if far else 16),
                lambda t,u:self.cabin(t,u,sd),[sd,1,0])
        # A radial cap fills the exact same perimeter as the body; no light panel crosses an open bumper.
        for t,dir in ((STATIONS[0],-1),(STATIONS[-1],1)):
            ring=np.vstack([self.shell(np.full(11,t),np.arange(11),1),self.shell(np.full(11,t),np.arange(10,-1,-1),-1)])
            floor_y=float(self.bottom(t))
            ring=np.insert(ring,11,[[0,floor_y-.004,self.z(t,0,floor_y-.004)]],axis=0)
            ring=np.vstack([ring,ring[0]])
            def cap(k,r):
                idx=k.astype(int); px=ring[idx,0]*r;py=(.52*self.deck(t))*(1-r)+ring[idx,1]*r
                return xyz(px,py,self.z(t,px,py))
            self.g['paint'].grid(np.arange(len(ring)),steps(9 if far else 14),cap,[0,0,dir])

    def glazing(self):
        f0,f1,r1,r0=self.frame;far=self.far;open_top=self.spec['open']
        n=7 if far else 14
        for sd in (-1,1):
            # On the transversely curved roof, a rubber border separates each glass patch from its neighbours.
            def window(start,end,lo,hi):
                for mat,margin,offset in [('dark',.005,.006),('glass',0,.011)]:
                    def pane(u,v):
                        t=(start(u)-margin*.55)*(1-v)+(end(u)+margin*.55)*v
                        a=lo(v);b=hi(v);q=(a-margin*(a>0))*(1-u)+(b+margin)*u
                        return self.cabin(t,q,sd,offset)
                    self.g[mat].grid(steps(n),steps(n+2),pane,[sd,1,0])
            window(lambda u:f0+.018+.012*u*u,lambda u:f1-.009-.006*u*u,
                   lambda v:0,lambda v:.92-.18*v)
            if open_top:continue
            window(lambda u:r1+.008+.006*u*u,lambda u:r0-.015-.014*u*u,
                   lambda v:0,lambda v:.74+.145*v)
            anchors=[(f1+.004,f0+.050)]
            end=(r1-.012,r0-.048)
            if self.spec['doors']==4:
                split=f0+(r0-f0)*(.46 if self.pickup else .485)
                anchors.append((split+.008,split-.01))
            if self.spec['style'] in ('suv','van','wagon','hatchback') and r0-f0>.54:
                at=f0+(r0-f0)*.78; anchors.append((at-.012,at+.008))
            anchors.append(end)
            for i in range(len(anchors)-1):
                a,b=anchors[i:i+2]
                if b[0]-a[0]<.025:continue
                window(lambda u,a=a:a[0]*(1-u)+a[1]*u+.005,
                       lambda u,b=b:b[0]*(1-u)+b[1]*u-.005,
                       lambda v:.765,lambda v:.973)

    def utility_trim(self):
        pickup=self.pickup
        if not (pickup or self.tall):return
        for sd in (-1,1):
            if pickup or self.spec['box']:
                for axle,r in self.axles:
                    def flare(a,v):
                        angle=np.pi*a;R=r+.042+.047*v
                        t=axle+R*np.cos(angle)/self.L;y=r+R*np.sin(angle)
                        x=sd*(self.width(t)+.008-.025*v)
                        return xyz(x,y,self.z(t,x,y))
                    self.g['dark'].grid(steps(19 if self.far else 33),[0,1],flare,[sd,0,0])
            if self.spec['style'] in ('wagon','suv') and not self.spec['box']:
                f0,f1,r1,r0=self.frame
                def rail(u,v):
                    t=f1+.018+(r1-f1-.037)*u
                    p=self.cabin(t,.68+v*.025,sd,.019+.019*np.sin(u*np.pi))
                    return p
                self.g['dark'].grid(steps(17),[0,1],rail,[sd,1,0])
            if self.spec['donor']=='jeep-wrangler' and not self.far:
                for x in (.38,.61):
                    for q in (.44,.72):
                        self.g['dark'].grid([x,x+.016],[q,q+.04],lambda t,v:self.side(t,v,sd,.01),[sd,0,0])

    def details(self):
        f0,f1,r1,r0=self.frame
        for sd in (-1,1):
            def stripe(mat,t0,t1,q0,q1,width):
                def at(u,v):
                    t=t0+(t1-t0)*u; q=q0+(q1-q0)*u
                    dt=(t1-t0)*self.L;dy=(q1-q0)*self.H*.5
                    norm=max(.0001,np.hypot(dt,dy))
                    return self.side(t+(v-.5)*width*dy/norm/self.L,
                                     q-(v-.5)*width*dt/norm/(self.H*.5),sd,.004)
                self.g[mat].grid(steps(4 if self.far else 9),[0,1],at,[sd,0,0])
            front=max(self.axles[0][0]+self.axles[0][1]/self.L+.014,f0+.025)
            back=min(self.axles[1][0]-.025,r0-.05)
            if self.pickup:back=r0-.012
            divs=[front,back]
            if self.spec['doors']==4:divs.insert(1,front+(back-front)*.515)
            if not self.far:
                for i,(a,b) in enumerate(zip(divs,divs[1:])):
                    outline=[(a,.96),(a+.006,.71),(a+.015,.20),(a+.026,.11),(b-.027,.11),(b-.014,.19),(b-.001,.60),(b,.96)]
                    for A,B in zip(outline,outline[1:]):stripe('dark',A[0],B[0],A[1],B[1],.0048)
                    stripe('dark',b-.043,b-.014,.775,.782,.018)
                if self.pickup or self.spec['box']:
                    stripe('dark',front,back,.032,.032,.042)
                # The bonnet seams rise to the scuttle and stop ahead of the windscreen.
                def bonnet(u,v):
                    t=.077+(f0-.079)*u
                    frac=.48+.17*u+.039*np.sin(np.pi*u)+(v-.5)*.005
                    return self.hood(t,frac,sd,.008)
                self.g['dark'].grid(steps(20),[0,1],bonnet,[0,1,0])
            t=f0+.084;w=self.width(t);y=self.deck(t)+self.H*.057;z=self.z(t,sd*w,y)
            self.g['dark'].ellipsoid([sd*w*.965,y-.025,z],[.102,.024,.044],5,9)
            self.g['paint'].ellipsoid([sd*(w+.055),y+.013,z],[.096,.059,.104],6,12)
            if not self.far:self.g['dark'].ellipsoid([sd*(w+.06),y+.014,z+.067],[.076,.046,.046],5,10)
            if self.spec['mid']:
                # Intake cut line ahead of each rear haunch.
                def intake(u,v):
                    t=.635+.095*u+.024*v;q=.31+.35*v+.11*u
                    return self.side(t,q,sd,.006)
                self.g['dark'].grid(steps(9),steps(4),intake,[sd,0,0])
        if self.spec['donor'] in ('jeep-wrangler','ford-bronco','toyota-fj-cruiser','hummer-h3'):
            self.offroader()
        self.utility_trim()
        if self.pickup:self.bed()
        if self.spec['open']:self.interior()
        if self.spec['id'].startswith('rental-'):self.rental_kit()

    def offroader(self):
        for direction in (-1,1):
            # Molded bumpers have a separate projecting face and a top shelf.
            for sd in (-1,1):
                def bumper(u,v):
                    pos=self.fascia(direction,sd*.96*u,.11+.175*v,.065*(1-.30*u**4))
                    return pos
                self.g['dark'].grid(steps(13),steps(4),bumper,[0,0,direction])
                self.g['dark'].grid(steps(13),[0,1],lambda u,v:self.fascia(direction,sd*.96*u,.285,.064*(1-.30*u**4)*v),[0,1,0])
        if self.spec['donor'] in ('jeep-wrangler','ford-bronco','toyota-fj-cruiser'):
            y=self.H*.54;z=self.L*.482;r=self.axles[1][1]*.95
            def tread(a,v):
                return xyz(r*np.cos(a),y+r*np.sin(a),z+v*.19)
            self.g['dark'].grid(np.linspace(0,2*np.pi,24),[0,1],tread,lambda p:xyz(p[:,0],p[:,1]-y,0))
            for mat,outer,lift in [('dark',r,.19),('paint',r*.56,.196),('dark',r*.28,.202)]:
                self.g[mat].grid(np.linspace(0,2*np.pi,24),steps(4),
                    lambda a,v:xyz(v*outer*np.cos(a),y+v*outer*np.sin(a),z+lift),[0,0,1])

    def bed(self):
        start=self.frame[3]+.045
        for sd in (-1,1):
            self.g['dark'].grid(np.linspace(start,.905,13),np.linspace(0,.685,9),
                lambda t,u:self.hood(t,u,sd,.006),[0,1,0])
            if not self.far:
                for x in np.linspace(.08,.62,5):
                    self.g['paint'].grid(np.linspace(start+.008,.897,11),[x-.009,x+.009],lambda t,u:self.hood(t,u,sd,.012),[0,1,0])
            self.g['dark'].grid(np.linspace(start-.018,.924,16),[.83,.92],lambda t,u:self.hood(t,u,sd,.005),[0,1,0])

    def interior(self):
        _,f1,r1,_=self.frame
        for sd in (-1,1):
            self.g['dark'].grid(np.linspace(f1+.013,r1+.033,19),np.linspace(0,.78,12),
                                lambda t,u:self.hood(t,u,sd,.010),[0,1,0])
            t=f1+.61*(r1-f1);y=float(self.deck(t));w=float(self.width(t))
            self.g['dark'].ellipsoid([sd*w*.39,y-.015,self.L*(t-.5)],[.205,.206,.091],7,12)
            self.g['dark'].ellipsoid([sd*w*.39,y+.162,self.L*(t-.5)+.038],[.105,.094,.064],6,10)

    def rental_kit(self):
        # The street rentals keep the donor's proportions and have a wider track, splitter, and rear spoiler.
        for sd in (-1,1):
            self.g['dark'].grid(steps(13),[0,1],lambda u,v:self.fascia(-1,sd*(.05+.85*u),.044+.046*v,.018),[0,0,-1])
        t=min(.935,self.frame[-1]+.02);y=float(max(self.deck(t)+.10,self.roof(t)+.065));w=float(self.width(t));z=(t-.5)*self.L
        self.g['dark'].ellipsoid([0,y,z],[w*.88,.026,.104],6,15)
        for sd in (-1,1):self.g['dark'].ellipsoid([sd*.54*w,y-.055,z],[.02,.077,.042],5,8)
