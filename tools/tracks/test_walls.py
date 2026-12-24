"""The walls of the game's circuits have no folds, and what is drawn of them is not driven through (run: pytest tools/tracks -q)."""
import json
import math
import os
import sys
from types import SimpleNamespace as Ob

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import surfaces as sf  # noqa: E402
import walls as wl  # noqa: E402
from test_surfaces import Thing, exported  # noqa: E402

ts = sf.ts


def file(tid):
    with open(os.path.join(sf.PUBLIC, tid + '.json'), encoding='utf-8') as f: return json.load(f)


@pytest.mark.parametrize('tid', sf.IDS)
def test_no_wall_crosses_a_wall_or_has_a_piece_under_a_metre(tid):
    """Every piece against every other of all the walls: over a ring's joint, at the ends, and one wall against another."""
    walls = file(tid)['walls']; assert wl.faults(walls) == [] and wl.clean(walls) == walls       # and there is nothing left to clean


@pytest.mark.parametrize('tid', sf.IDS)
def test_the_walls_of_the_next_build_are_left_as_they_are(tid):
    """The builder's own plan has no folds and no ends that cross: a circuit built and exported again gets the walls it is drawn with."""
    pts, width = sf.load(tid)
    walls = [[[round(x, 1), round(-y, 1)] for x, y in run + run[:c]] for side in (1, -1) for run, c in ts.wall_runs(pts, True, side * (width / 2 + ts.WALL_GAP), width)]
    assert wl.faults(walls) == [] and wl.clean(walls) == walls


# a car comes along y = 0 with the road on its left (+y) round a corner to the right, at x = 12
FAR = [[x, 0] for x in range(-27, 12, 3)]
AFTER = [[12.1, -2], *([12.2, -y] for y in range(5, 39, 3))]
FLAT = [[7.6 - 2.8 * k, round(-1.2 - 1.2 * k, 1)] for k in range(12)]               # as where a hairpin's legs part
BACK = {12.2: [*([x, -41] for x in range(10, -30, -3)), *([-29, -y] for y in range(38, 1, -3))], FLAT[-1][0]: [[-26, -13], [-28, -10], [-29, -7], [-29, -4]]}      # and round to where it began


def checked(tmp_path, monkeypatch, walls):
    """What the tool makes of these walls: its check has to mind them before, and not after."""
    path = tmp_path / 'monza.json'; path.write_text(json.dumps({'walls': walls}), encoding='utf-8')
    monkeypatch.setattr(wl, 'PUBLIC', str(tmp_path)); assert wl.main(['--check', 'monza']) == 1, 'the check does not see it'
    assert wl.main(['monza']) == 0 and wl.main(['--check', 'monza']) == 0
    return json.loads(path.read_text(encoding='utf-8'))['walls']

def round_from(got, last):
    """A ring, or one side of it, as the car meets it: from the first of FAR to the last of the points after the corner."""
    if got[0] == got[-1]: k = got.index(FAR[0]); got = got[k:-1] + got[:k]
    assert got[:4] == FAR[:4]; return got[:got.index(last) + 1]

def leads_round(got, tips):
    """No tip that is drawn stands more than SEEN out of the wall (and what the file's .1 m makes of that), and a car's nose slides past the corner from either side."""
    out = lambda p: min(math.dist(p, (a[0] + (b[0] - a[0]) * t / 50, a[1] + (b[1] - a[1]) * t / 50)) for a, b in zip(got, got[1:]) for t in range(51))
    assert max(out(p) for p in tips) <= wl.SEEN + .1
    way = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(got, got[1:])]
    assert max(math.remainder(v - u, 2 * math.pi) for u, v in zip(way, way[1:])) <= math.acos(.978) + .03         # BEND of contact.ts


# .7 and 1.8 m out, and one with two tips too near each other for a piece between them
LOOPS = [[(12, .3), (12.7, .6), (12.3, .9)], [(12.9, .2), (13.6, 1.0), (11.9, 1.8)], [(12.6, .1), (12.9, 1.1), (12.1, 1.2)]]

@pytest.mark.parametrize('loop', LOOPS)
def test_a_fold_is_gone_round(tmp_path, monkeypatch, loop):
    got, = checked(tmp_path, monkeypatch, [FAR + [list(p) for p in loop] + AFTER]); leads_round(round_from(got, AFTER[-1]), loop)


@pytest.mark.parametrize('loop', LOOPS)
def test_a_fold_is_found_wherever_the_ring_begins(tmp_path, monkeypatch, loop):
    """A closed wall may begin and end in the fold itself, as at the Airfield's hairpin."""
    ring = FAR + [list(p) for p in loop] + AFTER + BACK[12.2]; seen = set()
    for k in range(len(ring)):
        got, = checked(tmp_path, monkeypatch, [ring[k:] + ring[:k + 1]]); assert got[0] == got[-1]
        got = round_from(got, AFTER[-1]); leads_round(got, loop); seen.add(json.dumps(got))
    assert len(seen) == 1       # and the same wall comes of it


# the one wall ends 1.1 m past the other, whose own end stands .9 or 1.7 m past the first; and where a hairpin's legs part
@pytest.mark.parametrize('end, start, after', [([13.1, 0], [12, .9], AFTER), ([13.1, .1], [11.8, 1.7], AFTER), ([13.6, 0], [12.4, .7], FLAT)])
def test_two_ends_that_run_over_each_other_make_one_corner(tmp_path, monkeypatch, end, start, after):
    """Where two roads cross, or a hairpin's legs part, a car sliding along the one wall ran into the tip of the other."""
    a, b = FAR + [end], [start] + after; seen = set()
    for walls in ([a, b], [a[::-1], b], [a, b[::-1]], [b[::-1], a[::-1]], [b + BACK[after[-1][0]] + a]):
        got = checked(tmp_path, monkeypatch, [list(w) for w in walls]); assert len(got) == len(walls)
        if len(got) == 2:
            p, q = sorted((w if w[0] == FAR[0] or w[-1] == after[-1] else w[::-1] for w in got), key=lambda w: w[0] != FAR[0])
            assert p[-1] == q[0]; got = [p + q[1:]]         # no way through between the two
        got = round_from(got[0], after[-1]); leads_round(got, [end, start]); seen.add(json.dumps(got))
    assert len(seen) == 1


def test_a_side_that_stops_short_of_the_corner_does_not_leave_the_others_tip_in_the_way(tmp_path, monkeypatch):
    """At the Nurburgring's 1,371 m nothing crosses: the one side stops .8 m before the corner, the other begins 1.9 m past it."""
    ring = FAR + [[11.2, 0], [12, 1.9]] + AFTER + BACK[12.2]; seen = set()
    for w in ([p for p in ring if p not in BACK[12.2]], *(ring[k:] + ring[:k + 1] for k in range(len(ring)))):
        got, = checked(tmp_path, monkeypatch, [w]); got = round_from(got, AFTER[-1]); leads_round(got, [[12, 1.9]]); seen.add(json.dumps(got))
    assert len(seen) == 1
    for bend in ([12, .4], [12.1, .3]):          # a wall that only bends a little before its corner is left alone
        w = FAR + [bend] + AFTER; assert wl.faults([w]) == [] and wl.clean([list(w)]) == [w]


def test_the_tool_changes_the_walls_and_nothing_else(tmp_path, monkeypatch, capsys):
    d = file('monza'); d['walls'][0][5:5] = [[d['walls'][0][4][0] + .3, d['walls'][0][4][1]]]
    path = tmp_path / 'monza.json'; path.write_text(json.dumps(d, separators=(',', ':')) + '\n', encoding='utf-8'); was = path.read_bytes()
    monkeypatch.setattr(wl, 'PUBLIC', str(tmp_path))
    assert wl.main(['--check', 'monza']) == 1 and path.read_bytes() == was and 'a piece under 1 m' in capsys.readouterr().out
    assert wl.main(['monza']) == 0 and wl.main(['--check', 'monza']) == 0
    now = json.loads(path.read_text(encoding='utf-8')); assert now.pop('walls') != d.pop('walls') and now == d


class Same:
    """A thing that stands where its mesh was drawn."""
    def __matmul__(self, p): return p


def test_a_wall_with_a_fold_leaves_the_exporter_without_it(tmp_path, monkeypatch):
    """A scene built before the builder left the folds out still has them; what cannot be cleaned stops the export."""
    line = [(-9, 0), (-6, 0), (-3, 0), (0, 0), (3, 0), (6, 0), (9, 0), (12.9, .2), (13.6, 1.0), (11.9, 1.8), (12.1, -2), (12.2, -5), (12.3, -8), (12.4, -11)]
    mesh = Ob(vertices=[Ob(co=Ob(x=x, y=y, z=0)) for x, y in line], edges=[Ob(vertices=(i, i + 1)) for i in range(len(line) - 1)])
    wall = Thing('cota.wall.L.0', 'MESH', data=mesh, matrix_world=Same()); assert wl.faults([[[x, -y] for x, y in line]])
    got = exported(tmp_path, wall)['walls']; assert wl.faults(got) == [] and got[0][0] == [-9, 0] and got[0][-1] == [12.4, 11]
    monkeypatch.setattr(wl, 'clean', lambda walls: walls)
    with pytest.raises(RuntimeError, match='wall 0: it crosses itself'): exported(tmp_path, wall)
