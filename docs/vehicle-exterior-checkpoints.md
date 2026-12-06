# Vehicle exterior checkpoints

Scope: 375 selectable catalog models and the five rentals that use catalog bodies. The game names stay in the catalog. The Porsche 911 rebuild from PR #49 is the starting example.

| Checkpoint | Result |
| --- | --- |
| Inventory at 8d9aedf | 1 rebuilt 911, 361 existing model files, 13 cars using scaled style bodies, 5 rentals with existing donors. |
| Reference fitting | Saved the 13 former fallback modeling targets, fleet fascia families, rental donors, and the fitter for each source model’s roof, shoulders and axles in `assets/cars/exteriors`. |
| Model production | The generator and all 13 former fallback GLBs are in the second production checkpoint. All 380 selections have been generated locally, including five distinct rental kits. Fleet validation and remaining binary uploads follow. |
| Game integration | The game resolves all 375 catalog selections and five tuned rental variants to distinct model files. The renderer draws tyres at distance and fits the lamp glow to each lens. |
| Quality checks | 380 bodies rendered locally in three garage views. The initial lens audit found occlusion on the Wrangler and FJ Cruiser. After moving the rear clusters, all 380 passed the lens audit at both distances. Full CI and deployment verification are pending. |

Resume from the latest commit on `improve/full-garage-exteriors`. Compare with `8d9aedf` to see which deliverables have been committed.


## Reproducing an asset

Use Python 3 with NumPy, SciPy, and DracoPy 2.2.0. Extract the immutable source models before rebuilding. For example, from the repository root:

```sh
mkdir -p /tmp/micar-source
git archive 8d9aedf apps/sim/public/cars | tar -x -C /tmp/micar-source
python assets/cars/exteriors/build.py --source /tmp/micar-source/apps/sim/public/cars --only ford-mustang
```

Omit `--only` for the full roster, or pass `--make` to rebuild a marque. The builder writes each completed GLB atomically. The design targets for the 13 previous profile bodies represent one fictionalized exterior per model family. For the other catalog bodies the fitter measures longitudinal sections of their original individually named scans.
