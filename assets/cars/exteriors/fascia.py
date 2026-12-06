"""Lamp housings, working lenses, grille apertures and trim on the front and rear cap."""
import numpy as np
from mesh import steps

class Fascia:
    def __init__(self, body, direction):
        self.body=body
        self.dir=direction
        self.normal=[0,0,direction]
        self.far=body.far
        self.lens='head_lenses' if direction<0 else 'tail_lenses'

    def point(self,x,y,offset):
        if self.dir==1 and self.body.spec['donor'] in ('jeep-wrangler','ford-bronco','toyota-fj-cruiser'):
            # Their tailgate-mounted spare occupies the centre. Fit the clusters to the rear corners.
            x=np.sign(x)*(.53+.43*abs(x))
        return self.body.fascia(self.dir,x,y,offset)

    def patch(self, material, points, offset=.007):
        pts=np.asarray(points,float)
        centre=pts.mean(axis=0)
        # Tessellate the outline as well as its interior, so a long light strip follows the bumper.
        loop=[]
        for a,b in zip(pts,np.roll(pts,-1,axis=0)):
            n=max(1,int(np.ceil(np.linalg.norm(b-a)/(.10 if self.far else .057))))
            loop.extend(a+(b-a)*i/n for i in range(n))
        loop=np.vstack([loop,loop[0]])
        def at(k,r):
            p=centre+(loop[k.astype(int)]-centre)*r[...,None]
            return self.point(p[...,0],p[...,1],offset)
        self.body.g[material].grid(np.arange(len(loop)),steps(5 if self.far else 7),at,self.normal)

    def strip(self, material, sd, path, thick, offset=.015):
        pieces=np.asarray(path,float)
        # Offset in the fascia plane so tall segments keep the same apparent thickness as horizontal ones.
        w=float(self.body.width(.035 if self.dir<0 else .965))
        h=float(self.body.deck(.035 if self.dir<0 else .965))-self.body.floor
        for a,b in zip(pieces,pieces[1:]):
            dx,dy=(b-a)*[w,h]
            length=max(.0001,np.hypot(dx,dy))
            n=np.array([-dy/w,dx/h])*thick/(2*length)
            self.patch(material,[(x*sd,y) for x,y in [a+n,b+n,b-n,a-n]],offset)

    def oval(self, material, sd, cx, cy, rx, ry, inner=0, offset=.015):
        def at(theta,r):
            rad=inner+(1-inner)*r
            return self.point(sd*(cx+rx*rad*np.cos(theta)),cy+ry*rad*np.sin(theta),offset)
        self.body.g[material].grid(np.linspace(0,2*np.pi,17 if self.far else 25),steps(3),at,self.normal)

    def head(self,style):
        for sd in (-1,1):
            if style in ('round','oval','quad','ellipse','twin'):
                pairs=style in ('quad','twin')
                groups=[(.54,.112),(.797,.091)] if pairs else [(.697,.153)]
                for x,r in groups:
                    wid=r if style!='ellipse' else r*1.19
                    h=.202 if style in ('round','quad') else .151
                    self.oval('dark',sd,x,.662,wid,h,offset=.009)
                    self.oval(self.lens,sd,x,.662,wid*.88,h*.88,.79,.019)
                    self.oval(self.lens,sd,x,.661,wid*.32,h*.33,offset=.019)
                continue
            if style=='vertical':
                self.patch('dark',[(sd*x,y) for x,y in [(.47,.80),(.88,.82),(.88,.25),(.795,.32),(.765,.65),(.47,.65)]])
                self.strip(self.lens,sd,[(.50,.751),(.83,.754),(.834,.32)],.026)
                continue
            outer=[(.40,.706),(.77,.83),(.907,.823),(.893,.57),(.695,.566),(.45,.628)]
            if style in ('square','pixel','split','c'):
                outer=[(.415,.83),(.88,.83),(.90,.505),(.43,.506)]
            if style in ('spear','y','arc'):
                outer=[(.425,.508),(.655,.687),(.89,.877),(.877,.66),(.665,.563)]
            if style=='jewel':outer=[(.365,.70),(.894,.84),(.881,.58),(.47,.596)]
            self.patch('dark',[(sd*x,y) for x,y in outer],.009)
            if style in ('jewel','triple','pixel'):
                for x in np.linspace(.51,.817,4 if style!='triple' else 3):
                    y=.685+(.097*(x-.51) if style!='pixel' else 0)
                    if style=='pixel':
                        self.patch(self.lens,[(sd*(x+a),y+b) for a,b in [(-.025,-.048),(.025,-.048),(.025,.048),(-.025,.048)]],.018)
                    else:self.oval(self.lens,sd,x,y,.033,.043,offset=.018)
                self.strip(self.lens,sd,[(.46,.627),(.77,.64),(.845,.72)],.012)
                continue
            paths={
                'blade':[[(.46,.67),(.69,.704),(.863,.776)]],
                'double':[[(.48,.71),(.84,.785)],[(.52,.633),(.84,.692)]],
                'j':[[(.48,.721),(.79,.75),(.83,.638),(.755,.604)]],
                'check':[[(.475,.704),(.616,.637),(.854,.763)]],
                'hook':[[(.445,.676),(.766,.766),(.851,.766),(.792,.590)]],
                'y':[[(.48,.557),(.698,.664),(.85,.817)],[(.70,.665),(.849,.688)]],
                'spear':[[(.495,.557),(.698,.65),(.846,.797)]],
                'arc':[[(.53,.58),(.625,.656),(.755,.746),(.845,.742)]],
                'hammer':[[(.46,.687),(.845,.721)],[(.75,.62),(.748,.786)]],
                'c':[[(.46,.76),(.837,.76),(.839,.578),(.652,.578)]],
                'square':[[(.48,.758),(.831,.758),(.831,.576),(.48,.576),(.48,.758)]],
                'split':[[(.45,.767),(.842,.767)],[(.55,.591),(.801,.591)]],
            }
            for path in paths[style]:self.strip(self.lens,sd,path,.019 if style=='double' else .026)
            if style not in ('y','spear','arc'):
                self.oval(self.lens,sd,.675,.678,.042,.043,offset=.020)

    def grille(self,style):
        if self.body.spec['electric'] and style not in ('split','tall-split','spindle','single'):style='blank'
        def aperture(sd,points):
            self.patch('dark',[(sd*x,y) for x,y in points],.006)
        # Lower air inlet and the bumper's outboard air curtains.
        for sd in (-1,1):
            aperture(sd,[(0,.105),(.55,.105),(.48,.236),(0,.239)])
            aperture(sd,[(.61,.157),(.837,.169),(.885,.351),(.68,.314)])
            if not self.far:
                self.strip('paint',sd,[(.67,.224),(.817,.239)],.009,.011)
        if style=='intakes':
            # Broad openings above the splitter wrap around the cheeks of the low front bumper.
            # The painted horizontal blades on the 458 and central bridge on the RX-8 remain separate.
            donor=self.body.spec['donor']
            for sd in (-1,1):
                if donor.startswith('ferrari-458'):
                    outline=[(.035,.17),(.54,.16),(.88,.31),(.86,.61),(.70,.65),(.44,.51),(.035,.49)]
                    blade=[(.13,.35),(.46,.36),(.75,.49)]
                elif donor.startswith(('lamborghini','mclaren','ford-gt')):
                    outline=[(.19,.16),(.74,.17),(.895,.34),(.83,.68),(.65,.56),(.52,.48),(.27,.40)]
                    blade=[(.34,.29),(.58,.335),(.77,.49)]
                else:
                    outline=[(.015,.20),(.45,.20),(.60,.32),(.51,.57),(.34,.61),(.018,.60)]
                    blade=[(.075,.31),(.41,.31),(.50,.37)]
                    aperture(sd,[(.65,.24),(.86,.26),(.91,.53),(.77,.52)])
                aperture(sd,outline)
                self.strip('paint',sd,blade,.020,.014)
            return
        if style=='blank':return
        if style=='slots':
            for cx in np.linspace(-.36,.36,7):
                self.patch('dark',[(cx-.032,.44),(cx-.032,.803),(cx+.032,.803),(cx+.032,.44)])
            return
        bounds={
            'wide':(0,.50,.15,.42),'intakes':(0,.42,.14,.36),'slot':(0,.46,.55,.68),
            'mesh':(0,.44,.35,.806),'hex':(0,.48,.32,.774),'single':(0,.48,.205,.824),
            'cross':(0,.49,.31,.81),'bars':(0,.48,.35,.82),'oval':(0,.425,.38,.78),
            'vertical':(0,.406,.32,.845),'vee':(0,.46,.31,.735),'spindle':(0,.46,.15,.82),
            'shield':(0,.445,.31,.789),'wing':(0,.48,.45,.737),'triangle':(0,.235,.22,.819),
            'split':(.028,.384,.48,.80),'tall-split':(.027,.345,.20,.837),
        }
        x0,x1,low,high=bounds[style];mid=(low+high)/2
        outer=[(x0,low),(x1*.81,low),(x1,mid),(x1*.90,high),(x0,high)]
        if style=='triangle':outer=[(0,low),(x1*.38,mid),(x1,high),(0,high)]
        if style=='spindle':outer=[(0,low),(x1,low),(x1*.71,mid),(x1,high),(0,high)]
        if style in ('shield','vee'):outer=[(0,low),(x1*.72,low+.12),(x1,high-.025),(x1*.84,high),(0,high)]
        if style=='vertical':outer=[(0,low),(x1,low),(x1,high),(0,high)]
        for sd in (-1,1):
            aperture(sd,outer)
            if style in ('split','tall-split','vertical','triangle'):
                for x in np.linspace(x0+.038,x1*.77,4 if self.far else 7):
                    y0=low+.028 if style!='triangle' else low+(high-low)*x/x1+.018
                    if y0<high-.028:self.strip('paint',sd,[(x,y0),(x,high-.025)],.007,.012)
            else:
                for v in ([.48] if style in ('slot','intakes','wide') else [.28,.54,.78]):
                    y=low+(high-low)*v
                    self.strip('paint',sd,[(x0,y),(x1*.71,y+.005)],.022 if style=='cross' else .008,.012)

    def tail(self,style):
        for sd in (-1,1):
            if style in ('rings','ellipse'):
                for x in ([.48,.754] if style=='rings' else [.69]):
                    self.oval('dark',sd,x,.68,.118,.152,offset=.007)
                    self.oval(self.lens,sd,x,.68,.099,.125,.59,.018)
            elif style in ('vertical','tribar'):
                n=3 if style=='tribar' else 1
                for x in np.linspace(.55,.825,n) if n>1 else [.825]:
                    self.strip('dark',sd,[(x-.032,.47),(x+.015,.846)],.073,.007)
                    self.strip(self.lens,sd,[(x-.028,.494),(x+.011,.819)],.042,.018)
            else:
                connected=style in ('line','track','double')
                inner=0 if connected else .406
                housing=[(inner,.590),(.665,.592),(.89,.55),(.886,.82),(.68,.785),(inner,.742)]
                self.patch('dark',[(sd*x,y) for x,y in housing],.008)
                paths={
                    'line':[[(0,.681),(.65,.684),(.861,.723)]],
                    'track':[[(0,.716),(.85,.756),(.85,.63),(.52,.635),(0,.63)]],
                    'double':[[(0,.714),(.86,.759)],[(0,.643),(.85,.666)]],
                    'paired':[[(.45,.65),(.594,.65),(.59,.73),(.45,.73),(.45,.65)],[(.66,.66),(.838,.65),(.838,.736),(.66,.736),(.66,.66)]],
                    'y':[[(.45,.668),(.70,.679),(.864,.757)],[(.70,.679),(.86,.604)]],
                    'c':[[(.476,.723),(.848,.748),(.851,.606),(.66,.642)]],
                    'hook':[[(.44,.692),(.704,.716),(.843,.751),(.846,.614)]],
                    'check':[[(.45,.665),(.651,.646),(.855,.758)]],
                    'wing':[[(.44,.65),(.651,.681),(.86,.749)]],
                    'arc':[[(.452,.655),(.58,.701),(.73,.719),(.845,.69)]],
                    'x':[[(.51,.637),(.818,.744)],[(.51,.735),(.818,.629)]],
                    'blocks':[[(.48,.695),(.83,.709)]],
                }
                if style in ('pixel','segmented'):
                    for x in np.linspace(.48,.833,5):self.strip(self.lens,sd,[(x,.65),(x+.014,.742)],.023)
                else:
                    for path in paths[style]:self.strip(self.lens,sd,path,.041 if style=='blocks' else .024)
            self.strip('reverse_lenses',sd,[(.48,.485),(.605,.491)],.021,.016)
            self.strip('dark',sd,[(.20,.175),(.81,.195)],.051,.008)
