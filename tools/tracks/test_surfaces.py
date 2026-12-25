"""The kerbs and the gravel the game's circuit files hold are the ones the builder draws (run: pytest tools/tracks -q)."""
import json
import os
import sys
import types
from types import SimpleNamespace as Ob

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import surfaces as sf  # noqa: E402

ts = sf.ts


def file(tid):
    with open(os.path.join(sf.PUBLIC, tid + '.json'), encoding='utf-8') as f: return json.load(f)


@pytest.mark.parametrize('tid', sf.IDS)
def test_the_files_hold_what_the_builder_draws(tid):
    d = file(tid)
    assert d.get('ground') == sf.ground_of(*sf.load(tid), d['centre']['pts'])


@pytest.mark.parametrize('tid', sf.IDS)
def test_every_block_is_in_a_range_and_nothing_else(tid):
    """As much kerb on each side as there are blocks, and the ranges apart, in order and on the line."""
    pts, width = sf.load(tid); g = sf.drawn(pts, width); _, total = ts.cumulative(pts, True)
    for side, ranges in zip((1, -1), g['kerb']):
        assert sum(b - a for a, b in ranges) == pytest.approx(sum(s1 - s0 for s0, s1, sd, _ in ts.kerb_blocks(pts, width) if sd == side), abs=1e-6)
    for ranges in g['kerb'] + g['gravel']:
        assert all(0 <= a < b <= total for a, b in ranges)
        assert all(q[0] >= p[1] - 1e-9 for p, q in zip(sorted(ranges), sorted(ranges)[1:]))


@pytest.mark.parametrize('tid', sf.IDS)
def test_moving_the_ends_to_the_games_centreline_keeps_the_ranges(tid):
    """The game's line cuts a kink here and there, so it is up to 2 m shorter than the builder's: no end moves further."""
    pts, width = sf.load(tid); a = sf.drawn(pts, width); b = sf.ground_of(pts, width, file(tid)['centre']['pts'])
    for kind in a:
        for p, q in zip(a[kind], b[kind]):
            assert len(p) == len(q)
            for (s0, s1), (t0, t1) in zip(p, q): assert -2 < t0 - s0 < .1 and -2 < t1 - s1 < .1 and t1 > t0


def test_a_run_over_the_line_ends_before_it_starts():
    assert sf.runs([True, True, False, False, True], [0, 3, 6, 9, 12], 15) == [[12, 6]]
    assert sf.runs([False, True, True, False], [0, 3, 6, 9], 12) == [[3, 9]]
    assert sf.runs([True] * 3, [0, 3, 6], 9) == [[0.0, 9]] and sf.runs([False] * 3, [0, 3, 6], 9) == []


class Named(dict):
    """A collection as Blender gives it: asked by name, gone through by object."""
    def __iter__(self): return iter(self.values())


class Thing(dict):
    """An object with properties of its own."""
    def __init__(self, name, kind, **o): super().__init__(o.pop('props', {})); self.name = name; self.type = kind; self.__dict__.update(o)


def exported(out, *more):
    """What export_strip.py writes for a circuit made of its own centreline (and `more` things), Blender itself stood in for."""
    for name in ('bpy', 'mathutils', 'mathutils.geometry'): sys.modules.setdefault(name, types.ModuleType(name))
    sys.modules['mathutils'].Vector = lambda v: v
    sys.modules['mathutils.geometry'].interpolate_bezier = lambda *a: []
    pts, width = sf.load('cota')
    line = Ob(splines=[Ob(type='POLY', use_cyclic_u=True, points=[Ob(co=Ob(x=x, y=y)) for x, y in pts])])
    at = [[0, 0, 0, pts[0][0]], [0, 0, 0, pts[0][1]], [0, 0, 0, 0]]
    things = [Thing('cota.centre', 'CURVE', data=line, props={'width': width}), Thing('route.lonestar_gp', 'CURVE', data=line),
              Thing('cota.lobby', 'EMPTY', matrix_world=at, props={'h': 0}), Thing('cota.return', 'EMPTY', matrix_world=at), *more]
    sys.modules['bpy'].data = Ob(collections={'Track.cota': None, 'Track.cota.Data': Ob(objects=Named((t.name, t) for t in things))})
    path = os.path.join(HERE, '..', 'blender', 'export_strip.py'); ns = {'__file__': path}
    with open(path, encoding='utf-8') as f: exec(compile(f.read(), path, 'exec'), ns)
    ns['export_track_glb'] = lambda tid, out_dir=None: 0
    ns['export_track']('cota', str(out))
    with open(out / 'cota.json', encoding='utf-8') as f: return json.load(f)


def test_a_circuit_exported_again_keeps_its_ground(tmp_path):
    d = exported(tmp_path); g = sf.ground_of(*sf.load('cota'), d['centre']['pts'])
    assert d['ground'] == g and len(g['kerb'][0]) > 5 and list(d).index('ground') == list(d).index('centre') + 1
