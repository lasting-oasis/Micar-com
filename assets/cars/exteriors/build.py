"""Build the catalog's static near/far GLBs. Input scans are the immutable pre-rebuild assets."""
import argparse
import json
import os
import re
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from body import Body
from fascia import Fascia
from fender_lamps import add_fender_lamps, has_fender_lamps
from mesh import Asset
from profiles import profile
from references import DESIGNS, RENTALS

ROOT=Path(__file__).resolve().parents[3]
SIM=ROOT/'apps/sim'

def catalog():
    rows={}
    for names,group in json.loads((SIM/'src/carModels.json').read_text()).items():
        make=names.split('|')[0]
        for entry in group:
            model,style,_=entry.split('|')
            slug=re.sub('[^a-z0-9]+','-',(make+'-'+model).lower()).strip('-')
            rows[slug]=(make,style)
    for slug,(style,*_) in DESIGNS.items():
        make={'bmw':'BMW','chevrolet':'Chevrolet','toyota':'Toyota','ford':'Ford','honda':'Honda'}[slug.split('-')[0]]
        rows[slug]=(make,style)
    for slug,donor in RENTALS.items():rows[slug]=rows[donor]
    if len(rows)!=380:raise ValueError(f'Unexpected roster size {len(rows)}')
    return rows

def build_one(job):
    slug,make,style,source,out=job
    if slug=='porsche-911':
        # Owner-reviewed model in PR #49; preserve its handmade geometry byte-for-byte.
        encoded=(source/(slug+'.glb')).read_bytes()
    else:
        spec=profile(slug,make,style,source);asset=Asset()
        for far in (False,True):
            body=Body(spec,far);body.make_shell();body.glazing();body.details()
            head,grille,tail=spec['face']
            nose=Fascia(body,-1);nose.grille(grille)
            if has_fender_lamps(spec):
                add_fender_lamps(body)
            else:
                nose.head(head)
            Fascia(body,1).tail(tail)
            wheels={}
            for name,(t,r) in zip(('front','rear'),body.axles):
                wheels[name]={'z':round((t-.5)*body.L,5),'r':round(r,5),'y':round(r,5),'x_out':round(body.wheel_x((t,r)),5)}
            extras=dict(id=slug,category=style,units='metres, glTF axes, nose toward -Z, ground at y=0',
                        length=round(body.L,5),width=round(2*(max(spec['width'])+.14),5),
                        height=round(body.H,5),belt_height=round(spec['belt'],5),tyre_width=round(body.tw,5),
                        wheels=wheels,reference=spec['donor'])
            asset.lod(body.g,far,extras)
        encoded=asset.bytes()
    # A killed build leaves completed assets valid. --only or --make can resume a batch.
    out.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=out,delete=False) as f:
        f.write(encoded);temp=f.name
    os.chmod(temp,0o644)
    os.replace(temp,out/(slug+'.glb'))
    return slug

def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--source',required=True,type=Path,help='public/cars directory from commit 8d9aedf')
    args.add_argument('--output',type=Path,default=SIM/'public/cars');args.add_argument('--only',nargs='+')
    args.add_argument('--make',action='append');args.add_argument('--workers',type=int,default=4)
    cfg=args.parse_args()
    if cfg.source.resolve()==cfg.output.resolve():raise ValueError('Keep the immutable scan input separate from the output')
    rows=catalog()
    ids=cfg.only or list(rows)
    jobs=[(slug,*rows[slug],cfg.source,cfg.output) for slug in ids if not cfg.make or rows[slug][0] in cfg.make]
    with ProcessPoolExecutor(max_workers=cfg.workers) as pool:
        for slug in pool.map(build_one,jobs):print(slug,flush=True)

if __name__=='__main__':main()
