"""The walls cars run into, without the folds the drawn barriers still have.

The barrier line stands 4 m off the road's edge. On the inside of a bend tighter than that the line folds over itself, in
a loop that sticks out towards the road: a car sliding along the wall was stopped there nose-on. The builder leaves the
folds out now (trackside.unfold), but the circuits' models in apps/sim/public/strip/tracks were built before that, so
their barriers are drawn with them. This takes the loops out of the walls in the game's files, and so that nobody
drives through more than SEEN metres of a barrier that is drawn there, it leads the wall round the rest of the loop.

    python3 tools/tracks/walls.py            # cleans `walls` in every apps/sim/public/strip/tracks/<id>.json
    python3 tools/tracks/walls.py monza spa  # in some
    python3 tools/tracks/walls.py --check    # writes nothing; exits 1 when a wall crosses itself or has a piece under 1 m

Nothing else in the file changes, and a circuit exported again (export_strip.py checks the same) needs none of it.
"""
import json
import os
import sys

from surfaces import IDS, PUBLIC, ts

SEEN = 0.4      # a drawn barrier may stand this far out of the wall that is felt, m
RAMP = 4.5      # the wall goes out to a loop, and back, at 1 in this: a car is led round it
PIECE = 1.0     # a wall's pieces are at least this long, m


def round_it(P, i, j, x):
    """What stands in a loop's place (trackside.unfold): the loop's outline, SEEN further in, between points of the wall
    far enough before and after it. Of a loop that sticks out less than that only the corner is left."""
    out = [(ts.dist(p, x), p) for p in P[j:i:-1]]; reach = RAMP * max(0.0, max(h for h, _ in out) - SEEN); a, b = i, j + 1
    while a > 0 and ts.dist(P[a], x) < reach: a -= 1
    while b < len(P) - 1 and ts.dist(P[b], x) < reach: b += 1
    L = [P[a]] + [[u + (v - u) * (1 - SEEN / h) for u, v in zip(x, p)] for h, p in out if h > SEEN] + [P[b]]
    if len(L) == 2: L.insert(1, x)
    tip = max(out)[1]; side = lambda p, q, r: (r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0]); way = side(P[a], tip, P[b]); k = 1
    while k < len(L) - 1:                       # no hollow in it for a car's nose
        if side(*L[k - 1:k + 2]) * way > 0: k += 1
        elif len(L) > 3: del L[k]; k = max(1, k - 1)
        else: break
    return a + 1, b, [[round(q, 1) for q in p] for p in L[1:-1]]

def middle(P, k):
    """A piece too short to keep becomes one point: neither end moves by more than half of it. The ends of an open wall stay."""
    n = len(P) - 1; m = [round((u + v) / 2, 1) for u, v in zip(P[k], P[k + 1])]; ring = P[0] == P[n]
    if 0 < k < n - 1 or ring: P[k:k + 2] = [m]
    else: del P[1 if k == 0 else k]
    if ring and k in (0, n - 1): P[0] = P[-1] = m

def clean(wall): return ts.unfold(wall, round_it, middle, PIECE)

def faults(wall):
    """What is wrong with a wall: where it crosses itself, and its pieces under 1 m."""
    n = len(wall) - 1; out = []
    for i in range(n):
        if ts.dist(wall[i], wall[i + 1]) < PIECE: out.append('a piece under 1 m at %s' % (wall[i],))
        for j in range(i + 2, min(n, i + 1 + 2 * ts.FOLD_PTS)):
            if ts.crossing(wall[i], wall[i + 1], wall[j], wall[j + 1]): out.append('it crosses itself at %s' % (wall[i],))
    return out

def main(args):
    check = '--check' in args; ids = [a for a in args if not a.startswith('-')] or IDS; bad = 0
    for tid in ids:
        path = os.path.join(PUBLIC, tid + '.json')
        with open(path, encoding='utf-8') as f: was = f.read()
        d = json.loads(was)
        if not check: d['walls'] = [clean(w) for w in d['walls']]
        left = [(k, e) for k, w in enumerate(d['walls']) for e in faults(w)]; bad += len(left)
        txt = json.dumps(d, separators=(',', ':')) + '\n'
        if not check and txt != was:
            with open(path, 'w', encoding='utf-8', newline='\n') as f: f.write(txt)
        print('%-12s %s%s' % (tid, 'as it was' if txt == was else 'cleaned', ''.join('\n   wall %d: %s' % e for e in left)))
    return 1 if bad else 0


if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
