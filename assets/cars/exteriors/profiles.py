"""Measure model-specific surfaces from the original catalog scans, in the game's axes."""
import json
import struct
from pathlib import Path

import DracoPy
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter

from references import DESIGNS, FACES, RENTALS, SPECIAL, traits

STATIONS = np.linspace(.035, .965, 37)
DEFAULT_FRAMES = {
    'sports': (.29,.445,.63,.842), 'coupe': (.31,.45,.665,.866),
    'sedan': (.267,.422,.705,.883), 'hatchback': (.235,.415,.773,.953),
    'wagon': (.275,.405,.822,.96), 'suv': (.27,.407,.809,.958),
    'truck': (.255,.373,.579,.625), 'van': (.17,.32,.865,.963),
}

def load_scan(path):
    data = path.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    gltf = json.loads(data[20:20 + size])
    body = next(n for n in gltf['nodes'] if n['name'] == 'body')
    clouds = []
    for prim in gltf['meshes'][body['mesh']]['primitives']:
        view = gltf['bufferViews'][prim['extensions']['KHR_draco_mesh_compression']['bufferView']]
        start = size + 28 + view.get('byteOffset', 0)
        mesh = DracoPy.decode(data[start:start + view['byteLength']])
        clouds.append(mesh.points)
    return json.loads(body['extras']['micar']), np.concatenate(clouds)

def series(values):
    values = np.asarray(values)
    ok = np.isfinite(values)
    if not ok.any():
        raise ValueError('Scan cross-section has no supported samples')
    return gaussian_filter1d(np.interp(STATIONS, STATIONS[ok], values[ok]), .75, mode='nearest')

def quant(points, pct):
    return np.quantile(points, pct) if len(points) else np.nan

def measured(path, spec):
    meta, points = load_scan(path)
    L, H = meta['length'], meta['height']
    x, y, z = points.T
    x = abs(x); z = (z - z.min()) / (z.max() - z.min())
    belt = np.clip(meta['belt_height'], H * .51, H * .74)
    roof, width, edge, roofwidth = [], [], [], []
    for t in STATIONS:
        here = abs(z - t) < .022
        # Exclude mirrors when measuring the shoulder; estimate the roof from the centre of the body.
        w = quant(x[here & (y > belt*.43) & (y < belt*1.03)], .975)
        w = w if np.isfinite(w) else meta['width']*.43
        h = quant(y[here & (x < .80*w)], .975)
        width.append(w); roof.append(h)
        edge.append(quant(y[here & (x > .91*w) & (x < 1.01*w)], .88))
        roofwidth.append(quant(x[here & (y > belt+.60*max(.07,h-belt))],.965))
    width, roof, edge = map(series,(width,roof,edge))
    # Mirrors and the cut scan wheel wells can occupy an entire slice. Reject these isolated
    # protrusions before fitting paint or window edges, while retaining long nose/haunch tapers.
    width = gaussian_filter1d(median_filter(width,5,mode='nearest'),1.1,mode='nearest')
    if not np.any(np.isfinite(roofwidth)):
        roofwidth = width*.8
    roofwidth = gaussian_filter1d(median_filter(np.clip(series(roofwidth) / width,.68,.92),5,mode="nearest"),2.0,mode="nearest")
    # Preserve the scan's belt contour but keep thin glass misclassified as paint out of the door.
    deck = np.minimum(roof, np.clip(.38*edge+.62*belt, belt*.77, belt*1.13))
    f0,f1,r1,r0 = DEFAULT_FRAMES[spec['style']]
    amplitude = np.maximum(roof-deck,0)
    peak = np.max(amplitude)
    strong = np.flatnonzero(amplitude > peak*.76)
    if peak > H*.12 and len(strong) >= 2:
        f1 = np.clip(STATIONS[strong[0]]+.018, f1-.09, f1+.10)
        r1 = np.clip(STATIONS[strong[-1]]-.014, r1-.10, r1+.10)
        weak = np.flatnonzero(amplitude > peak*.16)
        if len(weak):
            f0 = np.clip(STATIONS[weak[0]]-.044, f0-.095, f0+.09)
            r0 = np.clip(STATIONS[weak[-1]]+.038, r0-.10, min(.963,r0+.09))
    # The windscreen starts where the bonnet turns upward, which can be well above
    # the door belt on an upright off-roader. An absolute height threshold mistakes the hood for glass.
    hood_height = float(np.interp(.17,STATIONS,roof))
    rise = np.max(roof)-hood_height
    if rise > H*.105:
        rising = np.where((STATIONS>.145)&(STATIONS<.55))[0]
        def crossing(level):
            above = rising[roof[rising]>hood_height+rise*level]
            return STATIONS[above[0]] if len(above) else f1
        f0=np.clip(crossing(.16)-.030,.154,.38)
        f1=np.clip(crossing(.91)+.005,f0+.065,.535)
    if spec['box']:
        f0=max(f0,.26); f1=min(f1,f0+.142)
    if spec['style'] == 'truck':
        # The rear vertical break marks the back of the crew cab, ahead of the open bed.
        behind = np.where((STATIONS > .46) & (STATIONS < .76))[0]
        r0 = np.clip(STATIONS[behind[np.argmin(np.gradient(roof)[behind])]]+.025,.51,.71)
        r1 = r0-.047
    # Follow the actual bonnet and boot heights outside the passenger compartment.
    side_belt=gaussian_filter1d(median_filter(deck,7,mode='nearest'),2.1,mode='nearest')
    front_blend=np.clip((f1-STATIONS)/max(.045,f1-f0),0,1)
    rear_blend=np.clip((STATIONS-r1)/max(.045,r0-r1),0,1)
    hood=np.minimum(roof,np.interp(f0,STATIONS,roof))
    boot=np.minimum(roof,np.interp(r0,STATIONS,roof))
    deck=side_belt*(1-front_blend-rear_blend)+hood*front_blend+boot*rear_blend
    if spec['box']:roof=gaussian_filter1d(roof,1.05,mode='nearest')
    if path.stem in ('jeep-wrangler','ford-bronco','toyota-fj-cruiser','hummer-h3'):
        # Slab-sided utility hardtops have a short, nearly upright screen and a long flat roof.
        f0,f1,r1,r0=.303,.386,.873,.944
        panel=np.interp(STATIONS,[0,.09,.30,.43,.80,.94,1],[.60,.66,.68,.64,.64,.65,.65])*H
        deck=panel
        roof=deck+(H-deck)*np.interp(STATIONS,[0,f0,f1,.48,.82,r1,r0,1],[0,0,.985,1,1,.985,0,0])
        roofwidth=np.full_like(STATIONS,.90)
        # The scan ends on the spare rather than the bumper. The tailgate spans the full body.
        width=np.maximum(width,np.median(width)*np.interp(STATIONS,[.0,.75,.90,1.],[.75,.90,.975,.94]))
    axles = []
    for i,k in enumerate(('front','rear')):
        w = meta['wheels'][k]; default = (.20,.80)[i]
        at = w['z']/L+.5
        if not ((.135 < at < .275) if not i else (.717 < at < .89)):
            # Painted remnants of the real tyre generate dense outboard vertices near the ground.
            side = (x > np.median(width)*.75) & (y < H*.16) & (abs(z-default)<.088)
            at = np.median(z[side]) if np.sum(side)>15 else default
        radius = np.clip(w['r'],H*.135, min(.52,H*.307))
        axles.append([float(at),float(radius)])
    return dict(length=L,height=H,belt=float(belt),width=width,roof=roof,deck=deck,
                roofwidth=roofwidth,frame=[f0,f1,r1,r0],axles=axles,tyre=float(np.clip(meta['tyre_width'],.16,.34)))

def designed(model, spec):
    style,L,W,H,wb,nose,r,f0,f1,r1,r0=DESIGNS[model]
    t=STATIONS
    belt=H*({'sports':.59,'coupe':.60,'truck':.66,'suv':.64}.get(style,.625))
    w = np.interp(t,[0,.04,.095,.23,.49,.76,.91,.96,1],[.62,.86,.95,1,.97,1,.98,.91,.67])*W/2
    deck = belt*np.interp(t,[0,.07,.23,.4,.7,.86,1],[.67,.84,1,.996,1.015,1.04,.96])
    if style in ('truck','suv'):deck=belt*np.interp(t,[0,.075,.26,.67,1],[.9,.97,1,1,1])
    roof=deck+(H-belt)*np.interp(t,[0,f0,f1,(f1+r1)/2,r1,r0,1],[0,0,.90,1,.93,0,0])
    return dict(length=L,height=H,belt=belt,width=w,roof=roof,deck=deck,
                roofwidth=np.full_like(t,.89 if style in ('truck','suv') else .81),
                frame=[f0,f1,r1,r0],axles=[[nose/L,r],[(nose+wb)/L,r]],tyre=r*.68)

def profile(model, make, style, folder):
    donor=RENTALS.get(model, model)
    spec=traits(donor,make,style)
    shape=designed(donor,spec) if donor in DESIGNS else measured(folder/(donor+'.glb'),spec)
    if model in RENTALS:
        shape['width']*=1.035
        shape['tyre']*=1.08
    spec.update(shape)
    spec.update(id=model,make=make,donor=donor,face=SPECIAL.get(donor,FACES[make]))
    return spec
