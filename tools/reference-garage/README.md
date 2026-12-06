# MiCar exterior review checkpoint

Work paused at the owner's request. The live game remains at PR #50. This branch records a visual study and an incomplete source search.

The owner selected a model's in-game year whenever available and a visual match to the real car from all sides, using licensed meshes or hand modeling. Body names alone can span several generations. The tester assigns 2026 to every selection, including discontinued vehicles. Preserve this distinction when resolving a reference.

## Saved work

The standalone MiCar-Replica-Studio.html contains three credited meshes, both decoders, and eighteen images from the garage. It works offline. Its turntable supports free rotation and zoom. Each car has three paired in-game render views, showing the current body and the artist's geometry in the same lighting. The files were tested with Chromium on desktop and at a 390-pixel viewport. The comparison JPEG shows the three front views together.

| Game entry | Preview geometry | Matching status |
| --- | --- | --- |
| Ferrori F458 Italia | Ferrari 458 Italia by vicent091036 | Coupé identified. The source does not specify its model year. |
| Tezla Modell 3 | 2018 Tesla Model 3 by Ameer Studio | The asset explicitly identifies 2018. |
| BMW M4 | BMW M4 Competition M Package by SRT Perfomance™ | Trim-specific reference. The game entry does not identify this package. |

Each source is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Individual source URLs, artist names, and checked file hashes are in models.json. The previews adapt material appearance, body paint, orientation and display scale. The BMW preview hides the optional livery. The original source geometry is embedded in the standalone file. These three references have not been integrated into gameplay.

## Fleet source search

The roster includes 375 catalog entries and five fictional rentals. source-search-checkpoint.json preserves queries completed for 111 catalog entries. Of these, 93 returned one or more candidate listings after the initial license and name filters. Entries in this file are research leads. Year, trim, original authorship, exterior completeness and visual fidelity still require review. An empty result records an empty search, not proof that no source exists. Absent IDs have no saved search result.

To resume, begin with this checkpoint. Retain the raw files and factory references for each accepted model year, compare front, both sides and rear, then verify paint, moving wheels, lamps, tuning, near/far models and load behavior through the garage and the driving scene.

## Reproducing the saved review

With the simulator's dependencies installed, run `node tools/reference-garage/build.cjs INPUT_DIR OUTPUT.html`. INPUT_DIR contains the three keyed GLB files from models.json and the paired JPEGs named `KEY-game-VIEW.jpg` and `KEY-reference-VIEW.jpg`, where VIEW is front, side or rear. The saved HTML includes these originals as base64 data blocks with IDs `mesh-KEY`, `KEY-game-VIEW`, and `KEY-reference-VIEW`. The build rejects a changed source hash.
