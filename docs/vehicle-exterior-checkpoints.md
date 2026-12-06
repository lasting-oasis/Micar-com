# Vehicle exterior checkpoints

Scope: 375 selectable catalog models and the five rentals that use catalog bodies. The game names stay in the catalog. The Porsche 911 rebuild from PR #49 is the starting example.

| Checkpoint | Result |
| --- | --- |
| Inventory at 8d9aedf | 1 rebuilt 911, 361 existing model files, 13 cars using scaled style bodies, 5 rentals with existing donors. |
| Reference fitting | Saved the 13 former fallback modeling targets, fleet fascia families, rental donors, and the fitter for each source model’s roof, shoulders and axles in `assets/cars/exteriors`. |
| Model production | The 375 catalog bodies and five rental bodies each have their own GLB. PR #49 supplies the 911. The other 379 assets were rebuilt, including the 13 models that previously used generic bodies. |
| Game integration | The garage and driving scene share the model lookup. Both detail levels carry fitted working lenses and tyres. A revised model URL refreshes the previous cached body. |
| Exterior detail | 35 sports cars have front-wing light clusters. The low front intakes follow the bumper shape. The garage shows rounded tyres, dished stock spokes, brake hardware and reflections across the body. |
| Garage validation | Each of the 380 selections loaded under its own mesh ID for front, side and rear captures. The 414 geometry, routing and parts checks passed, including wheel clearance and lamp placement on both detail levels. |

The commits on `improve/full-garage-exteriors` preserve the production batches. The starting inventory is at `8d9aedf`. See the checks on PR #50 for the complete build and driving smoke tests.

## Reproducing an asset

Use Python 3 with NumPy, SciPy, and DracoPy 2.2.0. Extract the immutable source models before rebuilding. For example, from the repository root:

```sh
mkdir -p /tmp/micar-source
git archive 8d9aedf apps/sim/public/cars | tar -x -C /tmp/micar-source
python assets/cars/exteriors/build.py --source /tmp/micar-source/apps/sim/public/cars --only ford-mustang
```

Omit `--only` for the full roster, or pass `--make` to rebuild a marque. The builder writes each completed GLB atomically. The design targets for the 13 previous profile bodies represent one fictionalized exterior per model family. For the other catalog bodies the fitter measures longitudinal sections of their original individually named scans.
