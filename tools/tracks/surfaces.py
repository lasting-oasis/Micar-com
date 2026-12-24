"""What lies beside each circuit's road, for the wheels: the kerbs and the gravel the builder draws (tools/blender/
build_strip.py), as ranges along the centreline the game loads. Everything else beside the road is grass.

    python3 tools/tracks/surfaces.py            # writes `ground` into every apps/sim/public/strip/tracks/<id>.json
    python3 tools/tracks/surfaces.py monza spa  # into some
    python3 tools/tracks/surfaces.py --check    # writes nothing; exits 1 when a file is not what the builder draws

`ground` is {kerb: [left, right], gravel: [left, right]} of travel, each a list of [from, to] in metres along
`centre.pts`; a range that ends at a smaller number than it starts at runs over the start line. Nothing else in the file
changes. export_strip.py calls ground_of() too, so a circuit exported again keeps its ground.
apps/sim/src/world/surface.ts reads it.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'blender'))
import trackside as ts  # noqa: E402

DATA = os.path.join(HERE, 'data')
PUBLIC = os.path.join(HERE, '..', '..', 'apps', 'sim', 'public', 'strip', 'tracks')
IDS = ['spa', 'monza', 'silverstone', 'suzuka', 'nurburgring', 'monaco', 'interlagos', 'cota', 'laguna', 'bathurst']


def load(tid):
    """The centreline the builder draws from, in Blender's x/y, and the road's width."""
    with open(os.path.join(DATA, tid + '.json'), encoding='utf-8') as f: d = json.load(f)
    return [(p[0], -p[1]) for p in d['pts']], float(d.get('widthM', 12))

def runs(flags, cum, total):
    """Where the flags hold, as [from, to]: each run reaches to the next one's first point, as the strips are drawn."""
    n = len(flags)
    if all(flags): return [[0.0, total]]
    if not any(flags): return []
    start = flags.index(False); out = []; q = 0
    while q < n:
        i = (start + q) % n
        if not flags[i]: q += 1; continue
        while q < n and flags[(start + q) % n]: q += 1
        out.append([cum[i], cum[(start + q) % n]])
    return out

def drawn(pts, width):
    """The builder's kerbs and gravel, left then right of travel, in metres along its own centreline."""
    cum, total = ts.cumulative(pts, True); kerb = [[], []]
    for s0, s1, side, _ in ts.kerb_blocks(pts, width):
        r = kerb[0 if side > 0 else 1]
        if r and abs(r[-1][1] - s0) < 1e-6: r[-1][1] = s1
        else: r.append([s0, s1])
    gravel = [runs([ts.runoff_kind(pts, True, i, side) == 'gravel' for i in range(len(pts))], cum, total) for side in (1, -1)]
    return {'kerb': kerb, 'gravel': gravel}

def ground_of(pts, width, published):
    """The same, along the centreline of the game's file: it is sampled again, rounded and up to 14 points shorter, so
    each end moves to the nearest point of that line (looked for within 60 m along: a circuit passes close to itself)."""
    cum, total = ts.cumulative(pts, True); line = [(p[0], -p[1]) for p in published]; n = len(line); far, length = ts.cumulative(line, True)
    def along(s):
        p, _ = ts.point_at(pts, cum, total, s, True); near = s % total; best = (math.inf, 0.0)
        for i, a in enumerate(line):
            off = abs(far[i] - near)
            if min(off, length - off) > 60: continue
            b = line[(i + 1) % n]; ex, ey = b[0] - a[0], b[1] - a[1]; L2 = ex * ex + ey * ey or 1.0
            t = max(0.0, min(1.0, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2))
            best = min(best, ((a[0] + ex * t - p[0]) ** 2 + (a[1] + ey * t - p[1]) ** 2, far[i] + t * math.sqrt(L2)))
        return round(best[1], 2)
    return {kind: [[[along(a), along(b)] for a, b in side] for side in sides] for kind, sides in drawn(pts, width).items()}

def main(args):
    check = '--check' in args; ids = [a for a in args if not a.startswith('-')] or IDS; stale = []; added = 0
    for tid in ids:
        path = os.path.join(PUBLIC, tid + '.json')
        with open(path, encoding='utf-8') as f: was = f.read()
        d = json.loads(was); old = d.pop('ground', None); bare = json.dumps(d, separators=(',', ':')) + '\n'
        g = ground_of(*load(tid), d['centre']['pts']); out = {}
        for k, v in d.items():
            out[k] = v
            if k == 'centre': out['ground'] = g
        txt = json.dumps(out, separators=(',', ':')) + '\n'; added += len(txt) - len(bare)
        if old != g: stale.append(tid)
        if not check and txt != was:
            with open(path, 'w', encoding='utf-8', newline='\n') as f: f.write(txt)
        print('%-12s kerbs %2d + %2d, gravel %2d + %2d, %4d bytes%s' % (tid, *(len(s) for k in ('kerb', 'gravel') for s in g[k]), len(txt) - len(bare), '' if old == g else ('  STALE' if check else '  written')))
    print('%d bytes for %d circuits' % (added, len(ids)))
    return 1 if check and stale else 0


if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
