"""What is on top at random points between the walls of every circuit, read from the polygons the builder draws and not
from the rules that place them: the answers apps/sim/src/world/surface.test.ts holds the game's ground against.

    python3 tools/tracks/ground_samples.py      # writes apps/sim/src/world/surface.samples.json

{circuit: {ground: [x, z, x, z, ...]}}, 1,200 points a circuit in the circuit's own metres: half of them anywhere across
the road and its verges, half close to the road's edge. Points in the 5 cm seam beside the asphalt are left out.
"""
import json
import os
import random
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'blender'))
for name in ('bpy', 'mathutils', 'mathutils.geometry'): sys.modules.setdefault(name, types.ModuleType(name))
sys.modules['mathutils'].Vector = lambda v: v
sys.modules['mathutils.geometry'].interpolate_bezier = lambda *a: []
import build_strip as bs  # noqa: E402
import surfaces  # noqa: E402

OUT = os.path.join(HERE, '..', '..', 'apps', 'sim', 'src', 'world', 'surface.samples.json')
KIND = {'trk_asphalt': 'asphalt', 'trk_kerb_red': 'kerb', 'trk_kerb_white': 'kerb', 'trk_gravel': 'gravel', 'trk_grass': 'grass', 'trk_grass_mow': 'grass'}
CELL = 8.0


def inside(p, t):
    def turn(a, b): return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    d = [turn(t[0], t[1]), turn(t[1], t[2]), turn(t[2], t[0])]
    return min(d) >= 0 or max(d) <= 0

def sample(tid, count=1200, seed=7):
    pts, width = surfaces.load(tid); B = bs.scenery(tid, pts, width); grid = {}
    for m, kind in KIND.items():
        if m not in B.parts: continue
        v, faces, _ = B.parts[m]
        for face in faces:
            q = [v[i] for i in face]; z = sum(c[2] for c in q) / len(q)
            for k in range(1, len(q) - 1):
                t = [q[0][:2], q[k][:2], q[k + 1][:2]]; xs, ys = [c[0] for c in t], [c[1] for c in t]
                for i in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
                    for j in range(int(min(ys) // CELL), int(max(ys) // CELL) + 1): grid.setdefault((i, j), []).append((t, z, kind))
    rnd = random.Random(seed); n = len(pts); T = bs.tangents(pts, True); half = width / 2; out = {}; found = 0
    while found < count:
        i = rnd.randrange(n); u = rnd.random(); a, b = pts[i], pts[(i + 1) % n]
        d = rnd.uniform(-half - 3.95, half + 3.95) if rnd.random() < .5 else rnd.choice((-1, 1)) * rnd.uniform(half - .6, half + 1.6)
        p = (round(a[0] + (b[0] - a[0]) * u - T[i][1] * d, 2), round(a[1] + (b[1] - a[1]) * u + T[i][0] * d, 2)); top = None
        for t, z, kind in grid.get((int(p[0] // CELL), int(p[1] // CELL)), ()):
            if (top is None or z > top[0]) and inside(p, t): top = (z, kind)
        if top: out.setdefault(top[1], []).extend([p[0], -p[1]]); found += 1
    return {k: out[k] for k in ('asphalt', 'kerb', 'gravel', 'grass') if k in out}


if __name__ == '__main__':
    data = {}
    for tid in surfaces.IDS: data[tid] = sample(tid); print(tid, {k: len(v) // 2 for k, v in data[tid].items()})
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f: f.write('{\n' + ',\n'.join('%s:%s' % (json.dumps(k), json.dumps(v, separators=(',', ':'))) for k, v in data.items()) + '\n}\n')
    print(os.path.getsize(OUT), 'bytes')
