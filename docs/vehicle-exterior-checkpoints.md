# Vehicle exterior checkpoints

Scope: 375 selectable catalog models and the five rentals that use catalog bodies. The game names stay in the catalog. The Porsche 911 rebuild from PR #49 is the starting example.

| Checkpoint | Result |
| --- | --- |
| Inventory at 8d9aedf | 1 rebuilt 911, 361 existing model files, 13 cars using scaled style bodies, 5 rentals with existing donors. |
| Reference fitting | Saved the 13 former fallback modeling targets, fleet fascia families, rental donors, and the fitter for each source model’s roof, shoulders and axles in `assets/cars/exteriors`. |
| Model production | Pending. Reconstruct the individual bodies using their source shapes or purpose-built profiles. Include open wheel arches, glazing, working lamps, and a distant model. |
| Game integration | Pending. Verify all catalog selections and the five rental selections resolve to their rebuilt bodies. |
| Quality checks | Pending. Check model geometry, render the garage catalog, run the simulator build and tests, and record exceptions. |

Resume from the latest commit on `improve/full-garage-exteriors`. Compare with `8d9aedf` to see which deliverables have been committed.
