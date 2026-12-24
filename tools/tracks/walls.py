"""The walls cars run into, without the folds and the crossed ends the drawn barriers still have.

The barrier line stands 4 m off the road's edge. On the inside of a bend tighter than that the line folds over itself, in
a loop that sticks out towards the road, and where two roads cross, or a hairpin's legs part, the ends of two barriers run
over each other: a car sliding along the wall was stopped there nose-on. The builder leaves both out now (unfold and
wall_runs in trackside.py), but the circuits' models in apps/sim/public/strip/tracks were built before that, so their
barriers are drawn with them. This takes them out of the walls in the game's files, and so that nobody drives through more
than SEEN metres of a barrier that is drawn there, it leads the wall round what still stands out.

    python3 tools/tracks/walls.py            # cleans `walls` in every apps/sim/public/strip/tracks/<id>.json
    python3 tools/tracks/walls.py monza spa  # in some
    python3 tools/tracks/walls.py --check    # writes nothing; exits 1 when a wall crosses itself or another, a corner's tip stands out or a piece is under 1 m

Nothing else in the file changes, and a circuit exported again (export_strip.py checks the same) needs none of it.
"""
import json
import math
import os
import sys

from surfaces import IDS, PUBLIC, ts

SEEN = 0.4      # a drawn barrier may stand this far out of the wall that is felt, m
RAMP = 4.7      # the wall goes out to a loop, and back, at 1 in this or less: a car's nose slides past such a joint (BEND in contact.ts)
REACH = 12.0    # where the wall bends itself, no ramp begins further off than this for it, m
PIECE = 1.0     # a wall's pieces are at least this long, m


def way(p, q): return math.atan2(q[1] - p[1], q[0] - p[0])
def turn(p, q, r): return math.remainder(way(q, r) - way(p, q), math.tau)

def round_it(P, i, j, x):
    """What stands in a loop's place (trackside.unfold): the loop's outline, SEEN further in, with a ramp on either side
    from a point of the wall. Of a loop that sticks out less than that only the corner is left."""
    out = [[u + (v - u) * (1 - SEEN / ts.dist(p, x)) for u, v in zip(x, p)] for p in P[j:i:-1] if ts.dist(p, x) > SEEN] or [list(x)]
    tip = max(P[i + 1:j + 1], key=lambda p: ts.dist(p, x)); away = math.copysign(1, turn(P[i], tip, P[j + 1]))      # the corner turns away from the road
    def foot(k, step):
        """The first point from which the ramp is flat enough, or else the one it turns least at; not where the wall itself stands further out."""
        least, best = 9.0, k
        while 0 < k < len(P) - 1 and ts.dist(P[k], x) < REACH:
            into = max(step * away * turn(P[k + step], P[k], p) for p in out)
            if into < 0 and least < 9: break
            if into < least - .05: least, best = into, k
            if into < 1 / RAMP: break
            k += step
        return best
    a, b = foot(i, -1), foot(j + 1, 1); L = [P[a]] + out + [P[b]]; k = 1
    while k < len(L) - 1:                       # no hollow in it for a car's nose
        if turn(*L[k - 1:k + 2]) * away > 0: k += 1
        elif len(L) > 3: del L[k]; k = max(1, k - 1)
        else: break
    k = 1
    while k < len(L) - 2:                       # two tips too near each other for a piece: the ramps run on to where they meet
        if ts.dist(L[k], L[k + 1]) >= ts.MIN_PIECE: k += 1
        else: L[k:k + 2] = [ts.crossing(L[k - 1], ts.on(L[k - 1], L[k]), L[k + 2], ts.on(L[k + 2], L[k + 1])) or ts.lerp(L[k], L[k + 1], .5)]
    return a + 1, b, [[round(q, 1) for q in p] for p in L[1:-1]]

def middle(P, k):
    """A piece too short to keep becomes one point: neither end moves by more than half of it. The ends of an open wall stay."""
    n = len(P) - 1; m = [round((u + v) / 2, 1) for u, v in zip(P[k], P[k + 1])]; ring = P[0] == P[n]
    if 0 < k < n - 1 or ring: P[k:k + 2] = [m]
    else: del P[1 if k == 0 else k]
    if ring and k in (0, n - 1): P[0] = P[-1] = m

def line(P, **o): return ts.unfold(P, round_it, middle, PIECE, **o)

def ring(w):
    """A closed wall may begin and end in a fold: it is cleaned round from where it is straightest."""
    n = len(w) - 1; bend = [abs(turn(w[i - 1 if i else n - 1], w[i], w[i + 1])) for i in range(n)]; near = range(-ts.FOLD_PTS, ts.FOLD_PTS + 1)
    k = min(range(n), key=lambda i: (round(sum(bend[(i + m) % n] for m in near), 6), w[i])); got = line(w[k:-1] + w[:k + 1])
    k = next(got.index(p) for p in w if p in got); return got[k:-1] + got[:k + 1]

def clean(walls):
    """A circuit's walls without their folds, and with one corner where two ends ran over each other: both end on its tip."""
    walls = [ring(w) if w[0] == w[-1] else line(w) for w in walls]; ends = [(w, e) for w in walls if w[0] != w[-1] for e in (1, 0)]
    for n, (w, e) in enumerate(ends):
        for v, f in ends[n + 1:]:
            k = min(ts.FOLD_PTS // 2 + 1, len(w) // 2, len(v) // 2); A = w[-k:] if e else w[k - 1::-1]; B = v[:-k - 1:-1] if f else v[:k]      # out along the one, in along the other
            if not any(ts.crossing(*p, *q) for p in zip(A, A[1:]) for q in zip(B, B[1:])): continue
            P = line(A + B, end=99); t = min(range(1, len(P) - 1), key=lambda i: ts.dist(P[i], B[0])); A = P[:t + 1]; B = P[t:]
            if e: w[-k:] = A
            else: w[:k] = A[::-1]
            if f: v[-k:] = B[::-1]
            else: v[:k] = B
    return walls

def faults(walls):
    """What is wrong with a circuit's walls, as (which, what): pieces under 1 m, tips that stand out past their corner
    (trackside.spur), and where one crosses itself or another, every piece held against every other of them all."""
    S = sorted((min(w[i][0], w[i + 1][0]), k, i) for k, w in enumerate(walls) for i in range(len(w) - 1)); out = []
    for n, (_, k, i) in enumerate(S):
        a, b = walls[k][i:i + 2]; m = n + 1
        if ts.dist(a, b) < PIECE: out.append((k, 'a piece under 1 m at %s' % (a,)))
        while m < len(S) and S[m][0] <= max(a[0], b[0]):
            _, l, j = S[m]; c, d = walls[l][j:j + 2]; m += 1
            if c not in (a, b) and d not in (a, b) and ts.crossing(a, b, c, d): out.append((k, 'it crosses %s at %s' % ('itself' if l == k else 'wall %d' % l, a)))
    for k, w in enumerate(walls):
        P = w[-3:-1] + w + w[1:3] if w[0] == w[-1] else w
        out += [(k, 'a tip stands out at %s' % (P[i],)) for i in (range(2, len(w) + 1) if P is not w else range(len(w))) if ts.spur(P, i)]
    return out

def main(args):
    check = '--check' in args; ids = [a for a in args if not a.startswith('-')] or IDS; bad = 0
    for tid in ids:
        path = os.path.join(PUBLIC, tid + '.json')
        with open(path, encoding='utf-8') as f: was = f.read()
        d = json.loads(was)
        if not check: d['walls'] = clean(d['walls'])
        left = faults(d['walls']); bad += len(left)
        txt = json.dumps(d, separators=(',', ':')) + '\n'
        if not check and txt != was:
            with open(path, 'w', encoding='utf-8', newline='\n') as f: f.write(txt)
        print('%-12s %s%s' % (tid, 'as it was' if txt == was else 'cleaned', ''.join('\n   wall %d: %s' % e for e in left)))
    return 1 if bad else 0


if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
