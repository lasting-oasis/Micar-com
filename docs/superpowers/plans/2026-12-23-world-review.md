# MiCar World: from the review to the build — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement what is still open here, task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 27 findings of the owner's review (MW-01 to MW-27) are cured in the order of the owner's second study, each with the check the review names for it, as far as that can be made without the makers' pages, real phones, ears and players: what MW-15, MW-19, MW-21 and MW-23 still need is in Tasks 8 to 10. And every later change to the driving can be measured before anyone drives it.

**Architecture:** Pure rules in metres and seconds, without a picture or a page, step the car, the rivals, the traffic and the race 120 times a second (`src/world/`, `src/world/strip/`). The page draws what they say, the driving lab runs the same classes without a page, and the server settles the money by rules it shares with both.

**Tech Stack:** TypeScript, Node 22, pnpm 10, Express 4, socket.io 4.8, React 18, zustand 4, three.js 0.160, vitest 2, Playwright 1.63. No new dependency, no changed version.

**Spec:** `docs/superpowers/specs/2026-12-23-world-review-design.md`; the review's claims, checked one by one, are in `docs/superpowers/specs/2026-12-23-world-review-claims.md`.

## Global Constraints

- Paths below are under `apps/sim/`, except those that start with `docs/`, `.github/`, `tools/` or `packages/`: these are at the top of the repository. In a task's list a short name is under `src/world/` (`fit.ts`, `strip/reset.ts`).
- The dealer game is not part of this. What it shares with the World (accounts, the server, the Garage) keeps working as it did for it.
- `physics.ts`, `driver.ts`, `contact.ts` and `surface.ts` decide lap times. When a change there moves one, `physicsPrint.test.ts` fails and names the new `PHYSICS_PRINT` for `rules.ts`. If a release is out with the old one, `PHYSICS_VERSION` in `physics.ts` is raised as well.
- A paid run is settled by its key, once. The server works the prize out itself and never takes the page's. The place and the time of a race on one's own are the page's word, inside bounds: a place from 1 to 4, a time no shorter than the road allows, and that much time gone on the server's own clock (`validateFinish` in `payout.ts`). In a race of people the server follows the run itself (`runCheck.ts`).
- Every line a visitor of The Strip reads stands in English and in Spanish with "usted": in `src/world/strings/` and `src/i18n.tsx`, and in a few places beside what they name (`HUD_TXT` in `raceHud.ts`, the circuits in `data.ts` and `raceMenu.ts`, the keys in `bindings.ts`, the studio page in `src/studio/`). The races and the server speak English; `words.ts` and `strings/server.ts` turn that into the visitor's language. Most of the dealer's own screens speak English only.
- A phone's circuit stays under 100 draw calls and 500,000 triangles.
- Races of people stay at four until the owner raises `RACE_ROOM_MAX`.

## Review Focus

1. **Money.** A result that comes twice, late, from another page, after a restart or before its own entry: `settleWiring.test.ts`, `e2e/settle.smoke.ts`.
2. **The same race on every screen.** 30 to 240 pictures a second and a slow frame: lab `races`, `controls`, `clock`. A gate crossed at 20 to 240: `strip/gate-runner.test.ts`. A hidden page: `away.test.ts`.
3. **Records.** Times of the old physics or of a changed track are never compared with a new one and never replace it: `bests.test.ts`, `rules.test.ts`. A practice run is set against the best and never becomes one: `results.test.ts`, `serverWiring.test.ts`. A run without a finish has no time at all: `payout.test.ts`, lab `endings`.
4. **A phone.** Nothing covers the road, a thumb or another panel, in both languages and both ways up: `hudLayout.test.ts`. `e2e/session.smoke.ts` goes through a whole visit by touch alone, by a gamepad alone and by the keyboard alone; what a lap race looks like on two phones, `e2e/race.smoke.mjs` (`VIEW=phone`, and `VIEW=portrait` in Spanish) puts into pictures for somebody to look at.
5. **Rivals.** No car asks its tyres for more than they have, and each stage is quicker than the one before: lab `rivals --full` after any change to physics, grip or walls.

---

## What is done, in the owner's order

### Task 1: The driving lab

**Files:** `src/world/lab/` (`race.ts`, `pilot.ts`, `trace.ts`, `replay.ts`, `live.ts`, `field.ts`, `meet.ts`, `cars.ts`, `suite.ts`, `cli.ts`, `suites/`), `src/world/random.ts`, `src/world/driver.ts`, `src/world/actions.ts` (the presses that wait), `src/world/away.ts` (a page that was hidden), `src/world/strip/sim.ts`, `e2e/lab.smoke.mjs`

- [x] The race moves in steps of its own, whatever the screen does; no press is lost, one made on a card never reaches the car, and a page that was hidden has a rule (MW-01, MW-13): `afc50ee`, `84d12ac`
- [x] Nitrous is paid for by the second; a start, a restart and R leave nothing under way (MW-03, MW-05): `799cf70`, `afc50ee`
- [x] The game's words, one file for each part of the game: `5ef2995`
- [x] Races without a screen, recordings that the lab drives again step for step (one made in a browser: but for rounding in the last digit), suites and a command (`pnpm --filter @micar/sim lab`): `546b259`, `60720fc`, `be2f670`
- [x] A search for road a car can leave out, on every circuit, and for bends where a wall is quicker than the brakes: `faebe6e`, `078824f`
- [x] The lab tried with thirteen mistakes made on purpose, one line each, and taken out again. Most were caught at once; it got the questions that were missing for the rest: `3ab1f0a`, `442ca3c`
- [x] The long check of the gates drives up to the gate it goes round, and the check of the camera leaves nothing to chance: `8bbbb5a`, `72d9ef9`

### Task 2: One description of a car

**Files:** `src/world/vehicle.ts`, `vehicleRecords.ts`, `vehicleWords.ts`, `fit.ts`, `predict.ts`, `vehicles.json`, `contact.ts`, `hull.ts`, `hulls.json`, `surface.ts`, `strip/reset.ts`, `strip/zone.ts`, `scripts/build-vehicles.ts`, `scripts/build-hulls.ts`, `src/scene/world/gateway.ts`, `tools/tracks/surfaces.py`, `tools/tracks/walls.py`

- [x] The Garage's figures come from driving the car (MW-14), 36 real cars fitted to their listed figures: `cd90ab1`
- [x] Five researched cars, electric cars with a motor, parts that fit; and how the five drive with nothing fitted and with nothing known (MW-15, MW-16, MW-19): `b624164`, `1e7c7bd`, `7088d7f`
- [x] Paint that was bought shows on the road, better brakes always stop shorter, and the Garage and the drag strip count a quarter mile alike: `b59c140`, `5e2c828`, `97ea530`, `cbcd03a`, `1c18cec`, `e078f5d`
- [x] Walls, cars, kerbs, grass and gravel (MW-20), and a place on the road for a car that is put back: `52868c0`
- [x] A wall costs speed along it, no fold or end of one stands in a car's way, R at a crossing puts the car on the leg it came by, and a lot's gate does not shut on a car: `fa65992`, `9fbde74`
- [x] What a tire leaves on the road and in the grass is one line, at any speed and on any device: `0f568c6`

### Task 3: Sound that follows the car

**Files:** `src/world/audio.ts`, `src/sound/`, `src/world/strip/heard.ts` (which cars are heard), `src/world/carFeel.ts` (the captions), `e2e/sound.smoke.mjs`

- [x] Every gear change, blow-off, push of nitrous and hit once, at its moment; the engine hears its load (MW-18): `afc50ee`, `590f080`
- [x] A mix for every camera, tires heard by axle, the nearest rivals from their own side, volumes, a quiet room, one speaker, words on the screen for a hit and for the four things tires do (MW-21): `1f71e47`, `6ba56ac`
- [x] A whole drive searched for holes and clicks, and left as a sound file for ears (MW-21): `d0b5487`
- [x] The browser check of the sound measures a tire's note over the whole spectrum; where the sound comes from is in the README: `ed4bbd4`, `b52181c`

### Task 4: Rivals

**Files:** `src/world/strip/course.ts`, `strip/racer.ts`, `lab/suites/rivals.ts`, `lab/meet.ts`

- [x] Rivals at the wheel of a car like the player's, under the same physics; five stages of skill, passing, recovery, close racing as an option (MW-17): `590f080`, `94ab54b`
- [x] They see a car that stands askew, comes towards them or has only just set off, and the lab puts one in their way: `c603464`, `028446a`
- [x] To the walls a rival is as big as it is drawn: `a3c657d`
- [x] The lab drives all 41 cars that have a specification of their own round the eleven loops as theirs, each held against what that car can do: `ad665e0`, `c0d5a7d`

### Task 5: The first drive and the city

**Files:** `src/world/strip/{nav,traffic,eyes,warmup,drift,outrun,gates,splits,ghost,cleanExits,pace,warm,download}.ts`, `src/world/{rental,prizes,counter,raceResult,bests,rules,words,hudLayout,bindings,options,menuNav,useMenuKeys,shed,loadMarks}.ts`, `src/world/OptionsPanel.tsx`, `src/world/strings/`

- [x] Runs that end as what they were, gates, drift, outruns, sectors and ghosts (MW-02, 07, 08, 09, 22, 27): `7a03aae`, `0c13a17`, `d96d14f`, `701fb5e`, `89751e0`
- [x] Only a slide through a bend pays in a drift (`DRIFT_RULES` 2), and a test fails when a change moves a score or a clean exit and its rule keeps its number: `fa65992`, `9fbde74`, `d0846ff`
- [x] R is no way past the brakes, a car that went straight on at a hairpin is told so, and the place R goes back to never jumps to another piece of road: `1a23f00`, `7291bb0`, `969a9a6`, `5ba716b`
- [x] Free practice and honest prizes (MW-11, MW-12): `d1d99c7`
- [x] The phone's screen, controls and comfort, the visitor's language (MW-10, MW-24): `9c3a46e`, `deb8c1f`, `22fbb7d`, `a0c6512`, `93200a7`
- [x] E and R work from the driver's seat again, a stick lets go of the map, and closing the tab in a race asks first: `358cb7a`
- [x] The way to every portal, traffic with somewhere to go, a warm-up (MW-06, MW-23): `75fd744`, `bfaa9de`, `ae3eace`
- [x] The rival of an outrun has eyes, weaving no longer holds it behind for good, and the traffic knows the size of the player's car: `080b6ea`, `5b22306`, `bf0eb3f`, `6d76ee6`
- [x] Circuits ready before they are seen, and a frame as short after thirty of them as at first (MW-25): `b589ad5`, `9e3802c`, `cf52dd9`
- [x] Whoever waits for a circuit can change their mind, a silent line is given up after 15 seconds, and a lost graphics card is looked at anew: `f2b23cc`, `307bbfd`, `b4a46d0`
- [x] Every menu, card and message for a pad, a wheel, any keyboard or a thumb; one thing said at a time, in its own place; the Garage in Spanish (MW-10, MW-24): `1a783fc`, `afde7e3`, `1e4b3bf`, `74b95a9`
- [x] Cards, lines and the map that can be read on a phone and on a laptop: `6b2363d`, `952d6b8`, `984dd7d`, `397970b`, `95f3f7f`, `3df3ea1`, `c4f98d7`, `0f42dc6`, `54b8a4b`, `626a805`, `36b70e4`, `ad18428`
- [x] A gamepad opens the door, the language is chosen there or in the Options, and a whole visit by each way of driving is a check of its own (MW-24): `d3f8401`, `9f4a5f8`, `dc2c027`
- [x] Every string key in the code has its words, and the studio page says "usted" too: `174d34f`, `09864fd`

### Task 6: Races of people, and results that count

**Files:** `server.ts`, `src/world/{settle,outbox,entries,visits,accounts,runCheck,race,raceNet,raceLabels}.ts`, `src/world/strip/{grid,field,fieldRules}.ts`, `src/store.ts`, `src/strip/Superseded.tsx`, `e2e/settle.smoke.ts`, `e2e/bigrace.smoke.mjs`

- [x] Results settled once and kept until they are on the disk (MW-26): `f25d5aa`, `8a0af1a`, `a9d0481`
- [x] Grids of 4, 8, 12 and 16 (MW-04), switched off until the owner raises the ceiling, and what sixteen cars cost, measured: `d2be1a2`, `30d2c97`
- [x] The server follows a car through a hairpin in every lap, and from the back of a sprint's grid: `3ba4ab9`
- [x] A connection that drops in a race, a sign-in that is lost with it, a page the phone put to sleep: `c39211b`, `0006e59`
- [x] No honest finish is refused as impossible: the least time of a drag comes from the quickest car there is, and the lab drives them all against it: `e6d0d61`
- [x] The start of a paid race is confirmed, a late result finds its race, and whose page it is is what the device says: `8f5646f`, `e09c501`
- [x] An outrun that was won is paid once, also when the line went with it, and a page that comes back by itself leaves the account where its driver went on: `5d2ef82`

### Task 7: Read by somebody else

**Files:** `.github/workflows/ci.yml`, `.github/workflows/lab.yml`

- [x] A first review of everything, in four parts; 66 findings, each proved again by a second reader, and cured. The list is not in the repository; what was wrong is in the messages of the commits: `be2f670`, `8a0af1a`, `a9d0481`, `701fb5e`, `89751e0`, `7291bb0`, `c39211b`, `3ba4ab9`
- [x] A second review of everything that came after the first, in eight parts: 79 findings, each proved again by a second reader, and cured. Then somebody who had not written the cures read them, part by part, and found 33 more, which are cured too: `b59c140`, `5e2c828`, `97ea530`, `307bbfd`, `969a9a6`, `6ba56ac`, `ed4bbd4`, `fa65992`, `9fbde74`, `8f5646f`, `e09c501`, `c603464`, `028446a`, `080b6ea`, `5b22306`, `bf0eb3f`, `6d76ee6`, `40f152c`. Three more read the last of the city's cures and a fourth checked what they found; what they proved is cured in `2d704fb` and `e723e3e`
- [x] On every pull request and every push to a branch other than `main`: unit tests, short lab suites, and in a browser the Strip, the sound, a challenge, the ground, thirty circuits, a recorded race, a race of four, the paid runs, a lap race on two phones and three whole visits (`.github/workflows/ci.yml`): `9fe13b8`, `f30074c`, `9f4a5f8`
- [x] The lab's long form once a week, from the default branch, and by hand (`.github/workflows/lab.yml`): `ba1b39a`
- [x] A machine that is busy with something else fails no test: `cdfcf14`, `066c78d`, `00ecbca`, `b0e3b79`
- [x] Dated notes in the older plans and designs, so that nobody builds from their old numbers: `e2728e4`

The branch also holds repairs of the dealer game that came with `main` (pull requests 52 and 53) and are not part of this plan: `764f494`, `ad6754b`, `263573e`, `ed06625`. `99692e7`, `aa7ba10`, `0db165d` and `d16ef82` are merges, and `b318d18` takes a compiled Python file out of the repository.

---

## What comes next

Each of these is a piece of work of its own. Tasks 8, 9 and 12 wait for the owner: for leave to open the sites, for a go, and for a load test on the paid server.

### Task 8: The five cars' sources

**Files:** `src/world/vehicleRecords.ts` (`read`)

The five records name a source for 143 of their 171 figures. The other 28 are what cars of that class have, or worked out from the rest, and say so. One source has been opened, the EPA's list of tested cars for the model year 2024, and has 24 of them: 15 that were there before, and 9 that come from it. The other 119 were read in the excerpts a web search shows: the session that wrote them could not reach the sites (makers, the agency's filings, a magazine's tests, forums, price lists).

- [x] The EPA's list opened, 24 figures found in it, and the drag of the five put right against its coast-downs: `520319d`
- [ ] Open each other page the record names; correct the figure where the page says something else, and raise that record's `version` with it
- [ ] Put the day into the source's `opened` and the figure's name into `read`: the Garage counts it ("4 of 31 checked at the source so far" for the Mustang now), and `vehicleRecords.test.ts` holds the two together
- [ ] `pnpm --filter @micar/sim vehicles`, then `pnpm --filter @micar/sim lab records`: the quarter mile must stay within 4%

### Task 9: The new physics core

**Files:** `packages/physics/` (its build contract, `DESIGN.md`, and its first files are there: types, arithmetic, units and state; nothing uses them); its design is `docs/superpowers/specs/2026-11-11-physics-core-design.md`

**It has been built.** The branch `claude/pensive-clarke-jvyvac` (last commit `ce70675`, 2026-11-25, not merged; GitHub's checks passed on it) has the core, its bench, real upgrade parts, sixteen researched cars, and the game driving and racing on it behind a switch that is off (`?physics=core`, or "Driving: New (beta)" in the Garage's options). It began from `07f1751`, so everything on this branch is new to it, and both changed `VanillaThreeScene.tsx`, `GarageMenu.tsx`, `garage.ts`, `options.ts`, `payout.ts`, `strip/events.ts`, `payout.test.ts`, `serverWiring.test.ts` and `.github/workflows/ci.yml` (a merge stops at all nine), and `package.json`, which merges by itself. Its own `packages/physics/VALIDATION.md` says that its test against real cars is not passed, mostly for want of figures that somebody has checked.

Where a researched car's test has a stop or a skidpad, today's car meets it, because it was fitted to it. For a car nobody has fitted that takes more than today's physics has: each wheel for itself, tyres that hold less for every kilo the more weight is on them, and a body that rolls. That is what the core is for.

- [ ] The owner says go
- [ ] That branch brought up to date on top of this one, still behind its switch: one step of 1/120 s for both, one answer to which car a car is (`vehicle.ts` here, `world/core/model.ts` there), rivals that see (`strip/racer.ts` here, `world/core/opponents.ts` there), and the lab's suites run on both
- [ ] One set of records for the five cars that both have researched: they agree on most figures, and each says of the rest where it was read
- [ ] Measured braking and skidpad figures for cars that nobody has fitted (MW-19's own check)

### Task 10: Figures of their own for the cars that have none

298 cars with an engine drive as the typical car of their body. The EPA's yearly lists of tested cars (https://www.epa.gov/compliance-and-fuel-economy-data/data-cars-used-testing-fuel-economy, free to use) have about 240 of them under their own names in the years 2010 to 2026, each with its power, engine, gears, axle, weight class and what holds it back as it coasts. Most of the other 58 stand there under another name ("E 350" for an E-Class) or are older.

- [x] The drag of the 36 listed cars from the lists for 2017 to 2026, each held back at 70 mph as the middle one of those like it (`lab/coastDowns.tsv`): `55b41bf`
- [ ] A script that reads the lists into one row for each model and year, with the test vehicle's number beside it. What misleads there: rows of the cold test (procedure 11) carry 10% more than the car's own, so take the highway test's (3); a power of 1 or 999 stands for none; a hybrid has its engine's power alone; some models have the make's name before their own; and a name can find the wrong car ("1 Series" only the electric one), so somebody looks at every match
- [ ] The 36 given their gears, axles and weights from the lists too and held against their listed 0-60 and top speed, before any other car is changed: that is the check that this makes a car more like itself
- [ ] The others built the same way, the panel saying where their figures come from; grip and brakes stay those of their class, which no list has
- [ ] `lab cars`, `lab rivals --full`, and the prizes and stages looked at again: many of these cars will be quicker or slower than today

### Task 11: People, phones and ears

- [ ] A phone of each kind: `__micar.time()`, `__micar.loads()` and `__micar.held()` after two circuits (the phone on a cable, read with the browser's tools on a computer); ten minutes with sound
- [ ] Blind listening on headphones and on a phone's speaker: which side a rival passes on, when the front lets go (MW-21). `PART=mix CAR=tsubasa` of `e2e/sound.smoke.mjs` leaves such a drive in `e2e/out/`
- [ ] Newcomers: do they find the warm-up, the free car and the first race without help (MW-23)
- [ ] How often players win, by stage. What sets it: `skillOf` in `strip/racer.ts`, and `driftAim` in `strip/drift.ts` for the drifts. The save counts wins and not the races that were lost, so these have to be counted first
- [ ] A native speaker reads the Spanish

### Task 12: More people in a race

- [ ] The paid server's load test with rooms of 16, when the owner asks for it: `RACE_ROOM_MAX=16` is set for the test only and taken out straight after (`e2e/load.ts`; the command is in `docs/superpowers/plans/2026-11-13-trial-lane-a-foundation.md`, "Finishing Part 1", step 4)
- [ ] When it has passed, the owner sets `RACE_ROOM_MAX=16` for good (`docs/superpowers/specs/2026-11-14-big-races-design.md`, "Owner steps")
- [ ] Ranked races only after that: `seen` on a driver's row in the result of a race of people (`race.ts`) says that the server followed that run whole. No page shows it yet, and a paid race on one's own has no such mark
