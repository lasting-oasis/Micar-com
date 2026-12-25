# Circuit centrelines

`data/<id>.json` holds the centreline of a real circuit, taken from OpenStreetMap, for the ten
strip circuits: spa, monza, silverstone, suzuka, nurburgring, monaco, interlagos, cota, laguna,
bathurst. The game builds full-size race circuits from these files; nothing in the game calls
OpenStreetMap.

Each file: `{ id, name, source, licence, fetchedAt, lapM, lenM, widthM, centre: [lat, lon], pts }`.
`pts` is a closed loop (the last point does not repeat the first) of `[x, z]` metres from `centre`
(x east, z south), sampled every 3 m, from the start/finish line. It runs the opposite way to the
real race: with z to the south, what the script takes for clockwise is anticlockwise seen from
above. The game's races run the way the points do, so turning a circuit round changes every time
driven on it.
`lapM` is the published lap length, `lenM` the length of the traced loop (within 3 %).

## Attribution

Map data (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright

## Re-fetching

    node tools/tracks/fetch_osm_tracks.mjs               # all ten
    node tools/tracks/fetch_osm_tracks.mjs monza spa     # some
    node tools/tracks/fetch_osm_tracks.mjs monza --raw=<dir> [--cached]

One Overpass request per circuit, 2 s apart (fallback mirror: overpass.kumi.systems). `--raw`
keeps the raw responses in a directory outside the repo; `--cached` reuses them offline.
The circuit table (lap length, direction, width, centre, start hint, filters) lives at the top of
the script; fix a circuit by editing the table and re-running it, never the output.

## Checking

    node tools/tracks/fetch_osm_tracks.mjs --check

Offline. Prints `ok <id>` per file; exits 1 with the reason on any failure. The vitest suite
`apps/sim/src/world/strip/centrelines.test.ts` checks the same files.

## The ground beside the road

    python3 tools/tracks/surfaces.py            # all ten; or name some
    python3 tools/tracks/surfaces.py --check    # writes nothing, exits 1 when a file is out of date

The builder (`tools/blender/build_strip.py`) places a circuit's kerbs and gravel by rules
(`tools/blender/trackside.py`). `surfaces.py` runs the same rules and writes the result into the game's files,
`apps/sim/public/strip/tracks/<id>.json`, as `ground: { kerb: [left, right], gravel: [left, right] }`: ranges
`[from, to]` in metres along `centre.pts`, left and right of travel. About 1 kB a circuit. The rest beside the road
is grass. Run it after a change to those rules, to a centreline here or to a circuit's `centre`; `export_strip.py`
does it by itself.

    python3 tools/tracks/ground_samples.py      # after a change to the drawn circuits
    python3 -m pytest tools/tracks -q

`ground_samples.py` reads the ground at 1,200 random points of every circuit from the polygons the builder draws, into
`apps/sim/src/world/surface.samples.json`; `surface.test.ts` beside it holds the game's answer against them.

## The walls

    python3 tools/tracks/walls.py               # all ten; or name some
    python3 tools/tracks/walls.py --check       # writes nothing, exits 1 when a wall crosses itself or another, a corner's tip stands out or a piece is under 1 m

The barriers, and the walls cars run into, stand 4 m off the road's edge. On the inside of a bend tighter than that the
line folds over itself, and where two roads cross, or a hairpin's legs part, the ends of two barriers run over each
other: a car sliding along the wall was stopped there. The builder leaves both out (`unfold` and `wall_runs` in
`tools/blender/trackside.py`); the circuits' models were built before it did, so a few barriers are still drawn with
them. `walls.py` takes them out of `walls` in the game's files and leads the wall round what is drawn there: no car is
seen more than about half a metre inside a barrier, and next to such a corner it slides along up to 1.6 m in front of one
(the most is at Silverstone's hairpin). `export_strip.py` does it by itself, and stops when a wall still crosses itself or
another.
