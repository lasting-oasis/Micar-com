# Physics core: handoff

Updated 2026-12-25. Branch `claude/practical-maxwell-b2p6hj`. Plan: `docs/superpowers/plans/2026-12-24-physics-core.md`.
Read this, then only the file your stage needs. `packages/physics/DESIGN.md` is long: use its section numbers.

## State

| Stage | State |
| --- | --- |
| 1 Bring the engine in | Done (from `claude/pensive-clarke-jvyvac` at ce70675, package only) |
| 2 Model fixes: ABS, gearbox losses | Done |
| 3 Figures | Done as far as the sources went |
| 4 Same bits everywhere, CI | Done: one hash in Node, Chromium, Firefox and WebKit, 6 to 9 µs a step (Physics workflow on 8b1eb7b) |
| 5 Validation and write-up | Done. **The real-car gate is not passed**: `packages/physics/VALIDATION.md` |
| 6 The gaps, engine side | Done: split grip, surfaces, ride, heat and wear, contact, standing handling tests |
| 7 In the game | Done: the player's car, the rivals and the drag opponents |
| 9 The standard for everybody | Done, 2026-12-25; joined with the world review's branch for one merge into `main` |
| 8 A real identity for each car | Done: engine, drive, gearbox, and what the EPA measured on 1,569 of 1,690 records (power, weight, gearing, road load) |

The live game is on the old physics until this branch is merged. On the branch everybody drives on the core; `?physics=classic` builds the old `Driver` exactly as before. `packages/engine/src/simulated.ts`
came along because a test here reads it; it is not exported.

## In the game (`apps/sim/src/world/core/`)

- **It is the standard** (`switch.ts` `STANDARD`). The way back for a session is `?physics=classic`, offered nowhere in the game; to put everybody back, set `STANDARD` to `'classic'`. `?assists=casual|standard|pure`,
  or Options, Driving aids.
- `CoreDriver` extends the game's `Driver` and replaces only `advance`, one step of the car. Frame timing, queued shifts, fuel, crash and
  shift events and recording are the game's own code. The same presses end on the same digit at 30, 60, 120 and 240 fps.
- The core is a download of its own (157 kB), fetched once the page stands: the way in to the game must stay under 3 MB (2.49 now). A car waits for it
  (`corePending`); only if the fetch fails does a car drive the old model, and it is asked for again.
- `GameGround` gives each wheel the material the game found under it (`Vehicle.on`). Kerbs, grass and gravel also have a roughness that works the suspension.
- `identity.ts` builds a sheet per catalogue car: engine by year, drive, gearbox and gears off fueleconomy.gov records, each model year its own
  (`catalogYears.json` and `identity.json`, from `scripts/build-identity.ts`; until 2026-12-25 a car kept the gearbox of the year its engine last changed). The 28 best-known models use the car
  table (one trim for all years) only when the car has no year, and **power, weight, axle, top gearing and road load off the EPA's test-car list** (`testcars.json`, from
  `scripts/build_testcars.py`, which says where to download it): 1,569 of 1,690 records matched, by make, model, size, driven wheels and gearbox.
  Curb weight is the test weight less 300 lb, to the EPA's 125 or 250 lb steps. Estimates, and marked so: a car only its twin or its two-wheel-drive
  version was tested as; a hybrid's power (the list rates its engine alone, so it is that times 1.23); Toyota's, Lexus's and Subaru's battery cars' power
  (listed as what they hold for half an hour); and a car with no test at all, whose weight is its model's nearest tested year. Where the engine sits is a list by hand.
- Checked against the game's own car table, which none of this read: 18 cars with the same engine and power. 0 to 60 misses by 9.8% (middle), with no lean
  either way (+1.5% on average): slow cars come out too quick, with any gearbox, turbocharged BMWs too slow. The table's figures are rounded and partly other years.
- Heat, fade and wear act with every preset and in the rivals' cars, and the HUD shows them (`world/tyreView.ts`): four tyres, blue cold to red hot,
  as full as their life left, each with its brake lit once it fades; with degrees on a desk, in colour in a phone's dash. A drag shows none (its rev strip has the
  place). A race starts on new warm tyres and cold brakes. Over three laps rivals on stock tyres lose 1 to 5% of grip on average and under 1 s in most races (one field of three
  up to 8 s); better tyres stay the better ones when cool. A tyre slid for minutes used to pass 500 C: past 120 C rubber now smokes and takes the heat with it
  (`wear.ts` SMOKE_FROM). Not judged by anyone yet: a drift event on hot rear tyres, which can lose up to 30% of their grip.
- **The listed cars by year**: `scripts/listed-cars.ts` (which trim of the register each of the thirteen is, by hand), `listedDrag.json` (the middle coast-down of `lab/coastDowns.tsv`), `NAMED` in `scripts/build_testcars.py`
  (rows the EPA files under another name). To rebuild: `build-listed-voices.ts`, `build-identity.ts`, `build_testcars.py <folder>`, `build-listed-drag.ts`.
- **The handbrake at speed is a drift asked for** (`slideAsked` in `driver.ts`, from 6 m/s): stability and traction control and the steering limit step back while the lever is up, and after it
  for as long as the gas keeps the rear sliding. Before 2026-12-25 they held a handbrake turn to 7 to 15 degrees and players could not drift; `handbrake.test.ts` keeps it.
- Results are stamped with the model and the aids they were driven under (`CORE_PRINT` in `switch.ts`, guarded by `print.test.ts`), so a run on
  the new model never replaces a classic best. The server pays it as before and keeps it out of its bests; the device keeps it.
- `LabWorld({ core: car })` drives any event on it; `core/race.test.ts` does.

- **Rivals** (`rivals.ts`): each has a `CoreDriver` of its own on the player's car, with the Standard aids. The driver is the old one (`strip/racer.ts`: line, passing,
  mistakes); a `Ride` tells it how this car steers, how much it holds and what the pedal can do. Same rules as before: the player's car on its first tyres and brakes,
  power by stage; a drag opponent has the whole build. Sixty laps at stage 5 (six cars, ten circuits): 2 wall touches, no resets, 5 s of 9 hours off the road.
  The driver allows for the angle a car takes in a fast bend from the bend, not from the car: steering by the measured angle swung them off the road.
- **Slipstream:** you and the rivals tow each other, and traffic, the outrun's rival and people in a challenge tow you (`CoreRides.wake`).
- Results carry `core-3`: bests set on the new model against the old rivals are kept apart.

**Known limits.** Contact is still the game's own. The outrun's rival and the traffic drive as they always did. With the
lab's test driver (80% of the grip) stage 1 rivals finish 20 to 40 s behind over a sprint or two laps, stage 3 rivals 2 to 8 s. Nobody has yet played it to say if that is hard enough. **The Garage** (`core/works.ts`) shows what the car does on the new
physics when that is chosen: a `CoreDriver` with the chosen aids is driven flat out, braked, steered into a bend and staged on a strip, a few
milliseconds a frame, and the dyno is read off its engine. It is within 0.01 s and 2 ft of the road, and within 1 mph and 0.05 g of the test track (`works.test.ts`).
The classic Garage is unchanged. Engine, software and turbo parts did nothing on a car with a drawn engine (the fleet's five and a car nobody
knows): there they are now worth what they are on the old model (`model.ts` `drawnGain`), which is why the stamp changed. The small car
panel while driving and the dealer's lists show the car's own power, 0-60 and top speed on this model (`figures.ts`).
**Recordings** (`world/lab/`) say which car, aids and physics they are of, start each block from the core's whole state (`CoreDriver.kept`), and replay to the last digit. Server prize rules are untouched. The other branch's Garage bench and core rivals were written for the old race code and were left there.

## Against Pool's research (`physics-research.md`)

Checked in the code and by one-off runs on 2026-12-24, all on this package.

**Already here:** four-wheel grip and slip; lateral load transfer, roll, springs, dampers, bars; differentials; wheel and engine inertia; clutch,
shifts and losses; aero by axle and speed; grip and rolling drag asked at each wheel; one-gear EVs with regeneration on a lifted throttle.

| Finding on the old physics | This engine |
| --- | --- |
| Corvette 5.15 s, quarter 12.85 s | 3.53 s from rest, 3.24 s with rollout; quarter 11.4 s. Real 2.8 with rollout and 11.2 |
| Mustang: power 5.60 to 5.51 s, tires 4.87 s | Stock 4.95 s, turbo kit 5.00 s, track tires 4.14 s. Same lesson, and right: traction holds it |
| Yaw 24.4 to 26.2 deg/s at 20 m/s | 18.5 (Wrangler) to 30.8 (Miata) over 16 cars. Not the same steering test, so compare the spread only |
| Rivals reach 4.60 g | A 0.98-skill pilot peaks at 0.68 to 1.01 g over one second, within 0.03 g of its car's skidpad figure or below it |
| All 40 EVs had six gears | One gear, if the car's row says it is electric. See gap 1 |

The research would evolve the old model step by step. This package is already the replacement, so that work goes here
instead of into the old code.

## What was missing, and where it stands

| Gap | Now |
| --- | --- |
| 1 Identity per car | Done, on measured figures for 9 engines in 10. Tyres, brakes, torque curves and gear steps are still by class |
| 2 In the game | Done, and the standard |
| 3 Split-grip braking | Full stop from 60 mph, hands off: 4 to 12 degrees on all 16 cars (was 32 to 112); with a steering correction 5.3 at most |
| 4 Surfaces | 14 named ones (`surfaces.ts`), with wet, loose and snow grip per tyre. The game uses four; it has no rain |
| 5 Standing handling tests | Done, all 16 cars (`handling.test.ts`); frame rates in the game's tests |
| 6 Drift assist | Done: the drift button or event turns stability and traction control off; a front-drive car is told it cannot |
| 7 Test figures | **Open.** 1 car with 5 or more tests; the gate wants 10. Needs the magazines' own sheets |
| 8 Launches | Done for the converter: grip, stall and inertia as the US EPA measured (`VALIDATION.md`, 2026-12-25). Turbo torque, family fours, shifts and the test driver corrected the same day: 5 of 8 cars pass every check, middle 0-60 miss 3.9%. Left, against the game's own table: small turbos 8 to 14% quick; BMW turbos, Camaro SS, F-150 and Tundra 11 to 17% slow |
| 9 EV braking | Done: the pedal regenerates first |
| 10 Suspension limits, setup | Done: travel, bump stops, camber, pressure. **Toe is still not modelled** |
| 11 Contact and slipstream | Slipstream is in the game. The game keeps its own contact, which works on the new car |
| 12 Heat and wear | Done (`wear.ts`), every preset, on the HUD. The parts exam's 12 misses stand (`EXAM.md`) |

**Next, in order of worth:** somebody to play it (rivals' difficulty, drifting on hot tyres);
small turbos quick, BMW turbos and big pickups slow (row 8);
toe; taking the old model out once nobody needs the way back.

**The engine comparison** (Rapier, Jolt, PhysX, Pacejka, brush) has not been measured. The design chose a custom core and the
brush model on paper (its decisions 1 and 3): a general library leaves tyres and driveline to us, and Pacejka-style models need fitted
coefficients nobody publishes. PhysX's own vehicle module was not looked at. A short bench of Rapier for contact only (gap 11) is the part that could still change a decision.

Not faults: more power barely helps a two-wheel-drive car off the line (traction holds it; all-wheel drive gains fully).

## Commands, from the repository root

```
pnpm --filter @micar/physics test                                              # about 30 s
pnpm --filter @micar/physics typecheck
pnpm --filter @micar/sim exec vitest run src/world/core                         # the wiring
pnpm --filter @micar/sim exec tsx scripts/build-identity.ts                    # after a new catalogVoices.json, then scripts/build_testcars.py
node packages/physics/scripts/runtimes.mjs chromium                            # state hash and step cost
pnpm --filter @micar/sim exec tsx ../../packages/physics/scripts/build-sheets.ts   # after editing data/research
pnpm --filter @micar/sim exec tsx ../../packages/physics/scripts/validate.ts
```

A deliberate physics change moves the pinned hashes in `src/golden.ts`: update them in the same commit and say why there.
