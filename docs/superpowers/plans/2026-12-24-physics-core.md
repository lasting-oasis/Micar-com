# Physics core: finish the engine and prove it

**Goal:** `packages/physics` complete as a package (design stages 0 and 1, engine side) and measured honestly against the design's section 7.
**Spec:** `docs/superpowers/specs/2026-11-11-physics-core-design.md`. **Build contract:** `packages/physics/DESIGN.md`.
**Branch:** `claude/practical-maxwell-b2p6hj`, from `claude/dreamy-clarke-73ekj7` at 8f5646f.

## What checking the design against the code found

1. The branch we started from holds only the contract and helper files. The engine itself was **already built** on
   `claude/pensive-clarke-jvyvac` (ce70675, 25 Nov, never merged). It passes its 697 tests here. It is brought in as it stood
   and finished, not rebuilt.
2. That branch also wires the game to the engine (`apps/sim/src/world/core`). That wiring is **not** brought here.
3. The real-car gate fails: 1 of 7 checkable cars passes everything. Causes, measured:
   - *Blank inputs*: Tesla power, 911 engine position, curb weights (Corvette, Raptor, Tacoma, Miata), tyre categories.
   - *Automatics and CVTs pull away too well*: Camry 0.9 s quick to 60, but its 60-to-quarter-mile time matches (8.4 against 8.3 s).
   - *Stops too short for the grip*: braking g over skidpad g is 1.18 to 1.26 on every car; nine tested cars average 1.13.
4. "Extra power barely shortens the quarter mile" is not a fault. Two-wheel-drive cars on road tyres are held by traction
   (Mustang about 0.6 g); the all-wheel-drive GT-R gains as it should (10.9 s to 8.9 s at 2.5 times the power).
5. Nothing proves the four-runtime state hash (Chromium, Firefox, WebKit, Node), and CI does not run this package's tests.

## Constraints

- No change under `apps/` or to the live game. No merge, no pull request, no dependency.
- No power, weight or gearing is bent to a test. Class tables move only for every car at once, with a published reason.
- No tolerance is moved. A check that fails is reported as failing.

## Stages

| # | Stage | Files | Test that closes it |
| --- | --- | --- | --- |
| 1 | Bring the engine in | `packages/physics` | All its tests pass on this branch; `scripts/check.sh` clean on both compilers |
| 2 | Model: ABS gives back what real units do; automatics and CVTs lose what real ones lose, through the whole driveline | `brakes.ts`, `classes.ts`, `resolve.ts` | New tests: a full stop keeps 88 to 95% of the tyres' ideal; automatic and CVT driveline efficiency inside the published range. Then invariants, behaviour and step-halving tests |
| 3 | Figures: blanks filled, unread tests second-read, sheets rebuilt | `data/research`, `src/data/sheets.ts` | `sheet.test.ts`; `validate.ts` table before and after |
| 4 | Same bits everywhere, and CI | `scripts/runtimes.mjs`, `.github/workflows/physics.yml` | One hash in Node, Chromium, Firefox and WebKit; the step-cost test on the CI machine |
| 5 | Close out | `VALIDATION.md`, `DESIGN.md`, `docs/superpowers/notes/physics-core-handoff.md` | Full test run, both compilers, the gate's verdict pasted as printed |

Each stage: tests, commit, push, handoff note updated.

## Not in this plan

The game switch and facade, the old model's baseline run, assists, feedback and parts in the Garage (all on
`claude/pensive-clarke-jvyvac` in some form), and design stages 2 to 6.
