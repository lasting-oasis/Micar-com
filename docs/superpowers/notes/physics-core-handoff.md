# Physics core: handoff

Updated 2026-12-24. Branch `claude/practical-maxwell-b2p6hj`. Plan: `docs/superpowers/plans/2026-12-24-physics-core.md`.
Read this, then only the file your stage needs. `packages/physics/DESIGN.md` is long: use its section numbers.

## State

| Stage | State |
| --- | --- |
| 1 Bring the engine in | Done (from `claude/pensive-clarke-jvyvac` at ce70675, package only) |
| 2 Model fixes: ABS, gearbox losses | Done |
| 3 Figures | Done as far as the sources went |
| 4 Same bits everywhere, CI | Done: one hash in Node, Chromium, Firefox and WebKit, 6 to 9 µs a step (Physics workflow on 8b1eb7b) |
| 5 Validation and write-up | Done. **The real-car gate is not passed**: `packages/physics/VALIDATION.md` |

The live game is on the old physics; nothing in `apps/` imports this package. `packages/engine/src/simulated.ts` came along because a
test here reads it; it is not exported.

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

The research would evolve the old model step by step. This package is already the replacement, so that work goes behind the game's
switch instead of into the old code.

## What the engine still lacks, in order of worth

None of this is built. Items marked *game* are not work in this package.

1. **A real identity for each car** (figures). Confirmed: 339 of 375 catalogue cars get one of seven rows from `apps/sim/src/carSpecs.ts`. A
   better engine given the same row gives the same car. Only 16 cars have researched sheets. Those seven rows are all petrol, so a
   catalogue EV would still get a petrol engine and gears: mark EVs first, it is the cheapest win. Even own rows are thin: from the
   table's six figures the Mustang and the M4 both do 0-60 in 5.0 s.
2. **Being in the game** (*game*). `apps/sim/src/world/core` on `claude/pensive-clarke-jvyvac` drives the car, rivals and the Garage behind
   `?physics=core`. Bring over that folder and its wiring once the fixes on `claude/dreamy-clarke-73ekj7` land; do not merge the branch, it holds an older copy of
   this package. The shift queue and the 15 fps clock are also the game's: this step is always 1/120 s.
3. **Split-grip braking.** Full brakes from 60 mph, one side at 0.4 grip, hands off: two-wheel-drive cars and the Tesla turn 32 to 42
   degrees, cars with a coupling or locked centre 70 to 112 (Outback, RAV4, Wrangler, GT-R, Raptor). With the centre freed they turn 24 to 43. Real
   systems release the coupling under ABS and hold back the high-grip side; neither is here. A simple steering correction
   holds every car within 13 degrees.
4. **Surfaces.** Each wheel takes a grip and a rolling factor, but there is no table for wet, grass, gravel or kerbs; a kerb's height is
   never read, so it cannot jolt a wheel; loose ground does not change how a tyre slides. (Design stage 5; a simple table could come sooner.)
5. **The handling tests as standing tests.** Missing: lane change, split-grip braking, reverse parking turn, the same input at
   30 to 240 Hz (*game*, where frames become steps). Here already: circle, mirrored steering, lift mid-corner. One-off lane changes
   settled to zero yaw on all 16 cars and a reverse turn behaved.
6. **Drift as a named assist** (*game*). Slides come from tyre slip here, with no forced split. The assist exists on the other branch
   (`core/assists.ts`): stability and traction control off, more steering room, and a front-drive car is told it cannot drift.
7. **Test figures**, for the design's gate: 10 cars with 5 or more second-read tests; there is 1. Needs the magazines' own sheets.
8. **Launches.** Automatics like the Camry are about 10% quick to 60. Wants a published converter inertia.
9. **EV braking.** Regeneration works on lift-off (0.16 g in the Tesla) but is not blended into the brake pedal.
10. **Suspension limits and setup.** No travel or bump stops; camber and tyre pressure are accepted and reported as not modelled; no toe.
11. **Contact.** The engine takes an impulse; car-to-car contact by mass is design stage 4. Slipstream too.
12. **Heat and wear** of tyres and brakes (design stage 5). The parts exam's 12 misses (`EXAM.md`).

**The engine comparison** (Rapier, Jolt, PhysX, Pacejka, brush) has not been measured. The design chose a custom core and the
brush model on paper (its decisions 1 and 3): a general library leaves tyres and driveline to us, and Pacejka-style models need fitted
coefficients nobody publishes. PhysX's own vehicle module was not looked at. A short bench of Rapier for contact only (gap 11) is the part that could still change a decision.

Not faults: more power barely helps a two-wheel-drive car off the line (traction holds it; all-wheel drive gains fully).

## Commands, from the repository root

```
pnpm --filter @micar/physics test                                              # about 30 s
pnpm --filter @micar/physics typecheck
node packages/physics/scripts/runtimes.mjs chromium                            # state hash and step cost
pnpm --filter @micar/sim exec tsx ../../packages/physics/scripts/build-sheets.ts   # after editing data/research
pnpm --filter @micar/sim exec tsx ../../packages/physics/scripts/validate.ts
```

A deliberate physics change moves the pinned hashes in `src/golden.ts`: update them in the same commit and say why there.
