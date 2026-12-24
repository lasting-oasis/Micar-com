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

## Next, in order of worth

1. **Test figures.** The gate needs 10 cars with 5 or more second-read tests of their own configuration; there is 1. This is research,
   not code. Web search is close to dry: the magazines' own test sheets, opened, are what is needed.
2. **Camry-type launches.** Automatics are 5 to 10% quick to 60 and right after it. Wants a published converter inertia.
3. **The game's side.** `apps/sim/src/world/core` on `claude/pensive-clarke-jvyvac` drives the game behind `?physics=core`. That branch is
   behind `main`; bring over its folder and wiring once the driving fixes on `claude/dreamy-clarke-73ekj7` have landed, not the branch.
   Merging that whole branch would bring back its older copy of this package: keep this one.
4. The parts exam still records 12 misses (`EXAM.md`).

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
