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
def test_no_wall_crosses_itself_or_has_a_piece_under_a_metre(tid):
    for w in file(tid)['walls']: assert wl.faults(w) == []


@pytest.mark.parametrize('tid', sf.IDS)
def test_the_walls_of_the_next_build_are_left_as_they_are(tid):
    """The builder's own plan has no folds: a circuit built and exported again gets the walls it is drawn with."""
    pts, width = sf.load(tid)
    for side in (1, -1):
        for run, c in ts.wall_runs(pts, True, side * (width / 2 + ts.WALL_GAP), width):
            w = [[round(x, 1), round(-y, 1)] for x, y in run + run[:c]]
            assert wl.faults(w) == [] and wl.clean(w) == w


# a car comes along y = 0 with the road on its left (+y) round a corner to the right; at the corner the line folds, .7 and 1.8 m out
@pytest.mark.parametrize('loop', [[(12, .3), (12.7, .6), (12.3, .9)], [(12.9, .2), (13.6, 1.0), (11.9, 1.8)]])
def test_a_fold_is_gone_round(loop):
    far = [[-9, 0], [-6, 0], [-3, 0], [0, 0], [3, 0], [6, 0], [9, 0]]; after = [[12.1, -2], [12.2, -5], [12.3, -8], [12.4, -11], [12.5, -14]]
    was = far + [list(p) for p in loop] + after; assert any('crosses' in e for e in wl.faults(was))
    got = wl.clean(was); assert wl.faults(got) == [] and got[:3] == far[:3] and got[-2:] == after[-2:]
    # nothing drawn stands more than about half a metre out of the wall that is felt
    out = lambda p: min(math.dist(p, (a[0] + (b[0] - a[0]) * t / 50, a[1] + (b[1] - a[1]) * t / 50)) for a, b in zip(got, got[1:]) for t in range(51))
    assert max(out(p) for p in loop) < wl.SEEN + .25
    # and the wall never turns towards the road by more than the ramp's own angle: a car's nose slides past
    turn = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(got, got[1:])]
    assert max(v - u for u, v in zip(turn, turn[1:])) <= math.atan(1 / wl.RAMP) + .06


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
    wall = Thing('cota.wall.L.0', 'MESH', data=mesh, matrix_world=Same()); assert wl.faults([[x, -y] for x, y in line])
    w, = exported(tmp_path, wall)['walls']; assert wl.faults(w) == [] and w[0] == [-9, 0] and w[-1] == [12.4, 11]
    monkeypatch.setattr(wl, 'clean', lambda w: w)
    with pytest.raises(RuntimeError, match='crosses itself'): exported(tmp_path, wall)
