"""Tests for the bpy-free trackside planner, on all ten circuit centrelines (run: pytest tools/blender -q)."""
import json
import math
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import trackside as ts  # noqa: E402

DATA = os.path.join(HERE, '..', 'tracks', 'data')
IDS = ['spa', 'monza', 'silverstone', 'suzuka', 'nurburgring', 'monaco', 'interlagos', 'cota', 'laguna', 'bathurst']


def load(tid):
    with open(os.path.join(DATA, tid + '.json'), encoding='utf-8') as f:
        d = json.load(f)
    return [(p[0], -p[1]) for p in d['pts']], float(d.get('widthM', 12))


TRACKS = {tid: load(tid) for tid in IDS}


# ---- today's wall runs, frozen: the physics walls in <id>.json come from these, so they must not move
def _tangents(pts, closed):
    n = len(pts); out = []
    for i in range(n):
        a = pts[(i - 1) % n] if closed or i > 0 else pts[i]
        b = pts[(i + 1) % n] if closed or i < n - 1 else pts[i]
        tx, ty = b[0] - a[0], b[1] - a[1]; L = math.hypot(tx, ty) or 1
        out.append((tx / L, ty / L))
    return out


def _offset(pts, d, closed=False):
    T = _tangents(pts, closed)
    return [(p[0] - t[1] * d, p[1] + t[0] * d) for p, t in zip(pts, T)]


def _old_wall_runs(pts, closed, d, width):
    off = _offset(pts, d, closed); keep = []
    n = len(pts)
    for i in range(n):
        ok = True
        p = off[i]
        for j in range(n):
            dj = abs(j - i); dj = min(dj, n - dj) if closed else dj
            if dj <= 15: continue
            q = pts[j]
            if abs(q[0] - p[0]) < width / 2 + 2 and abs(q[1] - p[1]) < width / 2 + 2 and math.hypot(q[0] - p[0], q[1] - p[1]) < width / 2 + 2: ok = False; break
        keep.append(ok)
    runs = []; cur = []
    order = list(range(n))
    if closed:
        if all(keep): return [(off, True)]
        start = keep.index(False); order = [(start + k) % n for k in range(n)]
    for i in order:
        if keep[i]: cur.append(off[i])
        elif cur: runs.append((cur, False)); cur = []
    if cur: runs.append((cur, False))
    return [(r, c) for r, c in runs if len(r) >= 3]


def min_dist(p, pts):
    return min(math.hypot(p[0] - q[0], p[1] - q[1]) for q in pts)


def s_of(pts):
    cum, total = ts.cumulative(pts, True)
    return cum, total


@pytest.mark.parametrize('tid', IDS)
def test_wall_runs_keep_off_the_road(tid):
    """No barrier (and so no physics wall) on the road: every point of every run at least width/2 + 2 m from the
    whole centreline, and every metre of its segments (a bridge over a fold included) at least width/2 + 1 m. (On the
    inside of a bend tighter than the barrier line the offset line folds back over the road.)"""
    pts, w = TRACKS[tid]; lim = w / 2 + 2
    for side in (1, -1):
        for run, c in ts.wall_runs(pts, True, side * (w / 2 + ts.WALL_GAP), w):
            for q in run: assert min_dist(q, pts) >= lim - 1e-6, (side, q, min_dist(q, pts))
            P = run + [run[0]] if c else run
            for a, b in zip(P, P[1:]):
                k = max(1, int(math.dist(a, b)))
                for t in range(1, k):
                    q = (a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k)
                    assert min_dist(q, pts) >= w / 2 + 1 - 1e-6, (side, q, min_dist(q, pts))


def _far_near(q, i, pts, r):
    """Whether q is within r of a centreline point more than 15 points from i (another part of the track)."""
    n = len(pts)
    return any(min(abs(j - i), n - abs(j - i)) > 15 and math.hypot(p[0] - q[0], p[1] - q[1]) < r for j, p in enumerate(pts))


@pytest.mark.parametrize('tid', IDS)
def test_wall_runs_leave_no_hole_a_car_fits_through(tid):
    """Between one barrier run and the next on a side the gap is under 1.9 m (a car's two 0.98 m collision circles
    cannot pass), unless another part of the road runs through the hole (a crossing or a close approach)."""
    pts, w = TRACKS[tid]; n = len(pts)
    for side in (1, -1):
        d = side * (w / 2 + ts.WALL_GAP); off = ts.offset_polyline(pts, d, True)
        runs = ts.wall_run_idx(pts, True, d, w)
        if len(runs) == 1 and runs[0][1]: continue
        for k, (r, _c) in enumerate(runs):
            a = r[-1] % n; b = runs[(k + 1) % len(runs)][0][0] % n
            gap = math.dist(off[a], off[b])
            if gap < 1.9: continue
            hole = [(a + 1 + m) % n for m in range((b - a - 1) % n)]
            assert any(_far_near(off[i], i, pts, w / 2 + 2) for i in hole), (side, a, b, round(gap, 2))


def folds_of(P, reach=2 * ts.FOLD_PTS):
    """Where the polyline crosses itself within `reach` pieces."""
    n = len(P) - 1; X = (ts.crossing(P[i], P[i + 1], P[j], P[j + 1]) for i in range(n) for j in range(i + 2, min(n, i + 1 + reach)))
    return [x for x in X if x]


@pytest.mark.parametrize('tid', IDS)
def test_wall_runs_unchanged_off_the_road(tid):
    """The physics walls are the old ones (before the barriers were drawn) less the stretches that came onto the road,
    the loops where the line folded over itself, the ends past where two of them cross, and points less than .35 m off
    what is left (pieces under a metre)."""
    pts, w = TRACKS[tid]; lim = w / 2 + 2
    for side in (1, -1):
        new = ts.wall_runs(pts, True, side * (w / 2 + ts.WALL_GAP), w)
        old = _old_wall_runs(pts, True, side * (w / 2 + 4.0), w)
        kept = {p for run, _c in new for p in run}; was = [p for run, _c in old for p in run]
        met = {q for run, c in new if not c for q in (run[0], run[-1])} & set(met_ends(tid)); assert kept - met <= set(was)
        lines = [(a, b) for run, c in new for a, b in zip(run, run[1:] + run[:c])]; X = [x for run, _c in old for x in folds_of(run)] + [*met]
        for p in was:
            if p in kept or min_dist(p, pts) < lim + 1.0 or any(math.dist(p, x) < ts.FOLD_END for x in X): continue
            assert min(off_piece(p, a, b) for a, b in lines) < .35, (side, p)


def met_ends(tid):
    """The points two of a circuit's barriers end on, on either side of the road."""
    pts, w = TRACKS[tid]; ends = [q for side in (1, -1) for run, c in ts.wall_runs(pts, True, side * (w / 2 + ts.WALL_GAP), w) if not c for q in (run[0], run[-1])]
    return sorted(q for q in set(ends) if ends.count(q) == 2)


@pytest.mark.parametrize('tid', IDS)
def test_no_barrier_ends_past_another(tid):
    """At the corners of Suzuka's crossing, and where the legs of a hairpin of Monaco's part, the ends of two barriers ran
    over each other, and the tips stood in the way of a car sliding along the other one: both stop where they cross."""
    pts, w = TRACKS[tid]; d = w / 2 + ts.WALL_GAP; was = []; now = []
    for side in (1, -1):
        off = ts.offset_polyline(pts, side * d, True)
        was += [(off[ix[e]], off[ix[m]]) for ix, c in ts.wall_run_idx(pts, True, side * d, w) if not c for e, m in ((0, 1), (-1, -2))]
        now += [(run[e], run[m]) for run, c in ts.wall_runs(pts, True, side * d, w) if not c for e, m in ((0, 1), (-1, -2))]
    X = sorted(x for i, p in enumerate(was) for q in was[:i] for x in [ts.crossing(*p, *q)] if x)
    assert len(X) == {'suzuka': 4, 'monaco': 1}.get(tid, 0) and met_ends(tid) == X
    assert not any(ts.crossing(*p, *q) for i, p in enumerate(now) for q in now[:i])


def off_piece(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)


@pytest.mark.parametrize('tid', IDS)
def test_no_barrier_folds_over_itself(tid):
    """On the inside of a bend tighter than the barrier line the line made loops, and a car sliding along the wall ran
    into them nose-on: twelve on seven circuits. None is left, over the joint of a closed one neither, nor a piece under a
    metre, to the .1 m of the game's file."""
    pts, w = TRACKS[tid]
    for side in (1, -1):
        for run, c in ts.wall_runs(pts, True, side * (w / 2 + ts.WALL_GAP), w):
            P = [(round(x, 1), round(y, 1)) for x, y in run + run[:c]]
            assert folds_of(P + P[1:ts.FOLD_PTS] if c else P) == [] and min(math.dist(a, b) for a, b in zip(P, P[1:])) >= 1


def test_unfold():
    # a corner whose line folds: the loop goes, and the points either side meet
    loop = [(0, 0), (3, 0), (6, 0), (7, 1.5), (5.5, 2), (5.5, -3), (5.5, -6)]
    assert folds_of(loop) and ts.unfold(loop) == [(0, 0), (3, 0), (5.5, -3), (5.5, -6)]
    # the end of a barrier between a hairpin's legs, its two sides crossed: all of it stays, turned round
    end = [(0, 0), (4, -1), (8, .5), (12, .8), (12, -.8), (8, -.5), (4, 1), (0, 2)]
    got = ts.unfold(end); assert folds_of(end) and folds_of(got) == [] and sorted(got) == sorted(end) and (got[0], got[-1]) == (end[0], end[-1])
    # a piece under a metre: of its two points the one that is missed less goes, but never an end; the rest is left alone
    assert ts.unfold([(0, 0), (3, 0), (3.5, .1), (6, 3)]) == [(0, 0), (3.5, .1), (6, 3)]
    assert ts.unfold([(0, 0), (.5, .4), (4, 0), (8, 0)]) == [(0, 0), (4, 0), (8, 0)] and ts.unfold(end[:3]) == end[:3]


@pytest.mark.parametrize('tid', IDS)
def test_barriers_on_wall_line(tid):
    pts, w = TRACKS[tid]
    for side in (1, -1):
        d = side * (w / 2 + ts.WALL_GAP)
        off = ts.offset_polyline(pts, d, True)
        runs = ts.wall_runs(pts, True, d, w)
        idx = ts.wall_run_idx(pts, True, d, w); met = met_ends(tid)
        assert [(len(ix), c) for ix, c in idx] == [(len(run), c) for run, c in runs]
        for (ix, c), (run, _c) in zip(idx, runs):
            for k, (i, q) in enumerate(zip(ix, run)): assert q == off[i] or not c and k in (0, len(ix) - 1) and q in met
            assert not c or ix[0] < 10 and ix == sorted(ix)          # a closed one begins at the start line


@pytest.mark.parametrize('tid', IDS)
def test_racing_line_on_tarmac(tid):
    pts, w = TRACKS[tid]
    line = ts.racing_line(pts, w)
    assert len(line) == len(pts)
    assert max(math.hypot(a[0] - b[0], a[1] - b[1]) for a, b in zip(line, pts)) <= w / 2 - 1 + 1e-6


def ks(pts):
    """The curvature the planner reads bends from (averaged over about 40 m)."""
    return ts._an(pts, True)['k']


def near_sharp(k, i, kmin, outside_of=None, reach=ts.GAP_PTS):
    """Point i is within `reach` points of a point sharper than kmin (and, given a side, on its outside)."""
    n = len(k)
    return any(abs(k[(i + q) % n]) > kmin and (outside_of is None or outside_of == -(1 if k[(i + q) % n] > 0 else -1)) for q in range(-reach, reach + 1))


@pytest.mark.parametrize('tid', IDS)
def test_racing_line_takes_the_apex(tid):
    pts, w = TRACKS[tid]
    line = ts.racing_line(pts, w); T = ts.tangents(pts, True)
    n = len(pts); k = ks(pts)
    i = max(range(n), key=lambda j: abs(k[j]))
    off = (line[i][0] - pts[i][0]) * -T[i][1] + (line[i][1] - pts[i][1]) * T[i][0]   # + is left of travel
    assert off * k[i] > 0 and abs(off) >= 0.5


@pytest.mark.parametrize('tid', IDS)
def test_kerbs_only_on_bends(tid):
    pts, w = TRACKS[tid]
    n = len(pts); spans = ts.bend_spans(pts, True, 1 / 150)
    assert spans
    for i0, i1, sign in spans:
        assert i0 < i1
        k = ks(pts)
        for i in range(i0, i1):
            assert near_sharp(k, i % n, 1 / 150)
        assert sign in (1, -1)


@pytest.mark.parametrize('tid', IDS)
def test_tyres_outside_tight_bends(tid):
    pts, w = TRACKS[tid]
    n = len(pts); cum, total = s_of(pts)
    kinds = set(); K = ks(pts)
    for i in range(n):
        for side in (1, -1):
            kind = ts.barrier_kind(pts, w, True, i, side)
            kinds.add(kind)
            if kind == 'tyres':
                assert near_sharp(K, i, ts.TYRES_K, side)
            if kind == 'wall':
                assert cum[i] <= ts.START_AHEAD or cum[i] >= total - ts.START_BEHIND
    assert 'armco' in kinds and 'wall' in kinds


@pytest.mark.parametrize('tid', IDS)
def test_runoff_gravel_outside_tight_bends(tid):
    pts, w = TRACKS[tid]
    K = ks(pts)
    for i in range(len(pts)):
        for side in (1, -1):
            if ts.runoff_kind(pts, True, i, side) == 'gravel':
                assert near_sharp(K, i, ts.GRAVEL_K, side)


@pytest.mark.parametrize('tid', IDS)
def test_scenery_clear_of_track(tid):
    pts, w = TRACKS[tid]
    trees = ts.trees(pts, w, True, seed=11)
    assert 600 <= len(trees) <= 1100                      # a dense belt round the circuit
    for x, y, species, h in trees:
        assert (species, 9 <= h <= 18) == ('a', True) or (species, 11 <= h <= 19) == ('b', True), (species, h)
        assert min_dist((x, y), pts) >= ts.TREE_CLEAR - 1e-6
    cum, total = s_of(pts)
    for s, side in ts.marshal_posts(pts, w, True):
        p, t = ts.point_at(pts, cum, total, s, True)
        d = side * (w / 2 + ts.WALL_GAP + ts.MARSHAL_BACK)
        q = (p[0] - t[1] * d, p[1] + t[0] * d)
        assert min_dist(q, pts) >= w / 2 + ts.WALL_GAP
    area = ts.start_area(pts, w, True)
    assert area['gantry'] is not None
    for name in ('stand', 'pits', 'pitlane'):
        band = area[name]
        if band is None: continue
        s0, s1, d0, d1 = band
        s = s0
        while s <= s1:
            p, t = ts.point_at(pts, cum, total, s, True)
            for d in (d0, d1):
                q = (p[0] - t[1] * d, p[1] + t[0] * d)
                assert min_dist(q, pts) >= w / 2 + ts.WALL_GAP - 1e-6, (name, s, d)
            s += 5.0


@pytest.mark.parametrize('tid', IDS)
def test_boards_before_bends(tid):
    pts, w = TRACKS[tid]
    n = len(pts); cum, total = s_of(pts)
    spans = ts.bend_spans(pts, True, 1 / 150)
    starts = {round(cum[i0 % n], 1): (i0, i1, sign) for i0, i1, sign in spans}
    boards = ts.braking_boards(pts, w, True)
    for s, side, label in boards:
        assert label in ('150', '100', '50')
        sb = (s + int(label)) % total
        match = [v for k, v in starts.items() if abs(((k - sb + total / 2) % total) - total / 2) < 1.0]
        assert match, (s, label)
        i0, i1, sign = match[0]
        assert max(abs(ks(pts)[i % n]) for i in range(i0, i1)) > ts.BOARD_K
        assert side == -sign
        x = sb - 160
        while x < sb - 5:
            p_i = ts.index_at(cum, total, x)
            assert abs(ks(pts)[p_i]) < ts.STRAIGHT_K
            x += 3.0


def test_deterministic():
    pts, w = TRACKS['monaco']
    assert ts.trees(pts, w, True, seed=11) == ts.trees(pts, w, True, seed=11)
    assert ts.racing_line(pts, w) == ts.racing_line(pts, w)


@pytest.mark.parametrize('tid', IDS)
def test_racing_line_keeps_a_wider_band_on_the_tarmac(tid):
    """The 4 m rubber band rides a line kept 2.1 m inside the edge."""
    pts, w = TRACKS[tid]
    line = ts.racing_line(pts, w, margin=2.1)
    assert max(math.hypot(a[0] - b[0], a[1] - b[1]) for a, b in zip(line, pts)) <= w / 2 - 2.1 + 1e-6
    assert ts.racing_line(pts, w) == ts.racing_line(pts, w, margin=1.2)


def _band_polygon(pts, band):
    cum, total = s_of(pts)
    s0, s1, d0, d1 = band; L, R = [], []; s = s0
    while s <= s1 + 1e-9:
        p, t = ts.point_at(pts, cum, total, s, True)
        L.append((p[0] - t[1] * d0, p[1] + t[0] * d0)); R.append((p[0] - t[1] * d1, p[1] + t[0] * d1)); s += 5.0
    return L + R[::-1]


def _in_poly(q, poly):
    x, y = q; c = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c


@pytest.mark.parametrize('tid', ['spa', 'monza', 'silverstone', 'suzuka', 'bathurst'])   # the long straights
def test_the_start_buildings_flank_the_line(tid):
    """As at the clone's start: from the grid the grandstand (left) and the pits (right) run on past the gantry."""
    pts, w = TRACKS[tid]
    cum, total = s_of(pts)
    area = ts.start_area(pts, w, True)
    for name in ('stand', 'pits', 'pitlane'):
        s0, s1, d0, d1 = area[name]
        assert s0 <= total - 60 and s1 >= total + 30, (name, s0 - total, s1 - total)


@pytest.mark.parametrize('tid', IDS)
def test_trees_keep_out_of_the_start_buildings(tid):
    pts, w = TRACKS[tid]
    area = ts.start_area(pts, w, True)
    polys = [_band_polygon(pts, area[n]) for n in ('stand', 'pits', 'pitlane') if area[n]]
    for x, y, sp, h in ts.trees(pts, w, True):
        r = h * ts.TREE_ASPECT[sp] / 2 + 1.0
        for poly in polys:
            assert not _in_poly((x, y), poly) and min(math.dist((x, y), q) for q in poly) >= r, (x, y)


@pytest.mark.parametrize('tid', IDS)
def test_start_buildings_are_not_squeezed_inside_a_tight_bend(tid):
    """A band on the inside of a bend narrows towards the bend's centre: its far edge stays within 0.6 of the radius."""
    pts, w = TRACKS[tid]
    cum, total = s_of(pts); n = len(pts)
    k = ks(pts)
    area = ts.start_area(pts, w, True)
    for name in ('stand', 'pits', 'pitlane'):
        if not area[name]: continue
        s0, s1, d0, d1 = area[name]; sg = 1 if d0 > 0 else -1; depth = max(abs(d0), abs(d1))
        s = s0
        while s <= s1:
            ki = k[ts.index_at(cum, total, s % total)]
            if ki * sg > 0: assert depth * abs(ki) <= 0.6 + 1e-9, (name, round(s - total), round(1 / abs(ki)))
            s += 5.0


def _true_runs(flags):
    """Lengths in points of the True runs of a cyclic flag list (all True: one run of n)."""
    n = len(flags)
    if all(flags): return [n]
    start = flags.index(False); out = []; L = 0
    for q in range(1, n + 1):
        if flags[(start + q) % n]: L += 1
        elif L: out.append(L); L = 0
    if L: out.append(L)
    return out


@pytest.mark.parametrize('tid', IDS)
def test_kerbs_go_on_real_bends_not_stubs(tid):
    """No kerb stubs on straights: a bend (kerb span) is at least 12 m long (the centreline is resampled every 3 m)."""
    pts, w = TRACKS[tid]
    for i0, i1, sign in ts.bend_spans(pts, True, ts.KERB_K):
        assert (i1 - i0) * 3.0 >= 12.0, (i0, i1)


@pytest.mark.parametrize('tid', IDS)
def test_tyre_walls_and_gravel_come_in_runs(tid):
    """Tyre walls and gravel beds run at least 20 m: no short stubs where the centreline wobbles."""
    pts, w = TRACKS[tid]; n = len(pts)
    for side in (1, -1):
        tyres = [ts.barrier_kind(pts, w, True, i, side) == 'tyres' for i in range(n)]
        gravel = [ts.runoff_kind(pts, True, i, side) == 'gravel' for i in range(n)]
        for runs in (_true_runs(tyres), _true_runs(gravel)):
            assert all(L * 3.0 >= 20.0 for L in runs), runs


@pytest.mark.parametrize('tid', IDS)
def test_start_fences_meet_across_the_line(tid):
    """The catch fence on each side of the start straight runs straight through the line: no gap at the seam."""
    pts, w = TRACKS[tid]; n = len(pts)
    for side in (1, -1):
        runs = [ix for ix, sd in ts.fence_runs(pts, w, True) if sd == side]
        assert any(any((ix[j] % n, ix[j + 1] % n) == (n - 1, 0) for j in range(len(ix) - 1)) for ix in runs), side


@pytest.mark.parametrize('tid', IDS)
def test_fences_keep_off_the_road(tid):
    """Every catch-fence point (1.5 m behind the barrier, 0.1 m along the start straight) is at least width/2 + 2 m
    from every part of the centreline, like the barriers."""
    pts, w = TRACKS[tid]; lim = w / 2 + 2; e = w / 2 + ts.WALL_GAP
    T = ts.tangents(pts, True); n = len(pts); cum, total = s_of(pts)
    for ix, side in ts.fence_runs(pts, w, True):
        for i in ix:
            s = cum[i % n]; win = s <= ts.START_AHEAD or s >= total - ts.START_BEHIND
            d = side * (e + (0.1 if win else 1.5)); p, t = pts[i % n], T[i % n]
            q = (p[0] - t[1] * d, p[1] + t[0] * d)
            assert min_dist(q, pts) >= lim - 1e-6, (side, i, q)


def test_on_grid_window_wraps_the_line():
    behind, ahead = ts.GRID_CLEAR
    total = 5000.0
    assert ts.on_grid(0.0, 1.5, total)
    assert ts.on_grid(total - 10.0, total - 8.5, total)
    assert ts.on_grid(total - 1.0, total + 0.5, total)
    assert not ts.on_grid(ahead + 1.0, ahead + 2.5, total)
    assert not ts.on_grid(total - behind - 3.0, total - behind - 1.5, total)
