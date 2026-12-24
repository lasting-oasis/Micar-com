# MiCar Dealer Simulator

The MiCar car dealer simulator and training tool: a multiplayer 3D used-car dealership where you buy at auction, recondition, finance and sell cars, race them, and learn how a real lot makes money. Short name: MiCar Dealer Sim.

Formerly "Used Car Empire" (site title "Used Car Sim", package `car-dealer-sim`); the GitHub repository and the Render service still use the `car-dealer-sim` name.

## Run it

```
npm install
npm run server   # game server with the Vite dev server built in: http://localhost:3000
```

Production: `npm run build`, then `npm start` with `NODE_ENV=production`, which serves the built files from `dist/` (see `render.yaml`).

## Deploy (Render) and accounts

`render.yaml` deploys the server on Render's smallest paid instance (`0.5c-512mb`: 512 MB; $7 a month, and the disk $0.25 a month, on Render's pricing page as read on 2026-11-13) with a 1 GB persistent disk mounted at `apps/sim/data`, the folder the save file `data/gameState.json` is written to. The save holds the World's state and the Strip's accounts. Render snapshots the disk once a day and keeps each snapshot for seven days. Because of the disk, a deploy takes the World offline for a few seconds: Render stops the old instance before it starts the new one.

**Gate: set `GOOGLE_CLIENT_ID`, `MAGIC_SECRET`, `RESEND_API_KEY` and `MAGIC_FROM` only after a deploy has given `/healthz` a new `bootId` with `saveAtBoot` reading `loaded`.** `bootId` changes on every boot, and `saveAtBoot` is what that boot found on the disk (`src/world/health.ts`): `loaded`, `missing` on an empty disk, or `quarantined` when the file did not parse. `loaded` after a deploy means the save outlived it, and accounts will too. Until then, with the four unset, the Strip offers guest play only and no sign-in buttons.

- `MAGIC_SECRET` signs the emailed sign-in links **and** the session tokens that keep a player signed in. Without it Google sign-ins don't survive a reload (no session token is issued).
- `GOOGLE_CLIENT_ID` turns on Google sign-in; `RESEND_API_KEY` and `MAGIC_FROM` (with `MAGIC_SECRET`) turn on "Email me a link". Secrets come only from the environment.
- If the save file is lost while a browser still holds a valid session token, that player joins as a guest and is told "Your saved account was not found on this server".
- The save is written to `gameState.json.tmp` and renamed over `gameState.json`. A save that fails to parse on boot is set aside as `gameState.json.corrupt-<timestamp>` and the server starts fresh; it is never overwritten.

## The driving lab

The Strip can be driven, timed, recorded and driven again without a browser: `src/world/lab/`. It answers questions about the driving with numbers, so that a change to the cars, the controls, the races or their sound is measured before anyone has to drive it. Nothing in it reaches a player, and it sends nothing anywhere.

```
pnpm --filter @micar/sim lab                    # every suite, its short form (about half a minute)
pnpm --filter @micar/sim lab controls races     # some of them
pnpm --filter @micar/sim lab --full             # longer: more cars, more seeds
pnpm --filter @micar/sim lab replay drive.json  # a drive recorded in the game, driven again by this build
pnpm --filter @micar/sim lab sound drive.json out.wav   # the same drive as the engine sounds in it
pnpm --filter @micar/sim lab csv drive.json out.csv     # the same drive as a table, one row a step
```

- **Suites.** One file in `lab/suites/` is one question with its checks; the lab finds it there. The short form of every suite runs with the normal tests, so CI stops a change that breaks one. The numbers go to `lab-out/` (not committed) as one CSV a suite, `summary.json` and `summary.md`, headed by the build, the physics version and the version of every route. Exit 1 when a check fails.
- **Recording a drive.** In the game's console, `__micar.record()`, drive, then `copy(__micar.recording())` into a file. An event is recorded whole, from its grid to its results, and stays there until the next one or the next `__micar.record()`; free driving keeps the last two minutes (`__micar.record(true, 300)` for five). The recording holds the car and its parts, the controls and the car's state in every step, what happened once (a gear change, a crash, the finish), and each picture's time and lost time. It holds no name, no chat and nothing of the account, and it stays in the page until you copy it.
- **What a replay tells you.** `lab replay` puts the recorded controls through this build's physics, and runs the whole race again from its seed, with every R, change of lane, drift switch and dry tank in it. The same build gives the same race on every step. After a change to the physics it says from which step the two differ and by how much. A race against people, or one recorded from its middle, can only be driven again, not raced again.
- **Versions.** `PHYSICS_VERSION` (`src/world/physics.ts`) changes when the same controls would give another time and a release is out with the old one; `PHYSICS_PRINT` (`src/world/rules.ts`) with every change to what a car does, which a test makes sure of. A recording is headed by both. `routeVersion` (`src/world/strip/routes.ts`) follows a route's own points.
- **A new suite.** Export `suite` (`lab/suite.ts`) from a file in `lab/suites/`: `about` is the question, `run(full)` returns rows and checks. `LabWorld` (`lab/race.ts`) is a race without a screen, `Pilot` (`lab/pilot.ts`) a driver who follows the route at a set share of the car's grip.
- **Tests.** `lab/*.test.ts`, and `e2e/lab.smoke.mjs`: a race recorded in Chromium must be the same race when the lab runs it.

## A car's figures

A car is one car wherever it is asked for: on the road, on a panel, in the Garage and to the ear. `resolveVehicle` (`src/world/vehicle.ts`) gives the one answer, from the best that is known of it:

1. a rental or a tester's fleet car: `FLEET_SPECS` (`src/world/data.ts`);
2. a researched car, in its own model years: `src/world/vehicleRecords.ts`;
3. one of the 36 models with a row of listed figures: `src/carSpecs.ts`;
4. a researched car of another year, with every figure marked an estimate;
5. its body style, with a motor when that model was electric that year. Its panel says "Typical sedan", not the model's name.

- **Fitted, not typed.** A listing gives a 0-60, not what the tyres did for it. `src/world/fit.ts` finds that, and `pnpm --filter @micar/sim vehicles` writes it to `src/world/vehicles.json`. Run it after changing a figure (`--check` only says whether it is needed; `--all` makes every row again, after a change to the physics). A test fails until it has been run.
- **A researched car.** Every figure stands beside the source it was seen in. What a figure may be called (measured, manufacturer, derived, estimated) follows from the kind of its source and cannot be typed in. `read` names the figures whose page somebody has opened and found them on. It is empty for all five cars: their figures were read in the excerpts a web search shows. After checking a page, add its figures to `read`.
- **Two sets of numbers.** The Garage's panel says what the car does here, with whatever is fitted to it. The published figures stand under that in a line of their own (`src/world/vehicleWords.ts`), because a word such as "measured" is only true of them.
- **The proof.** The 0-60, the stop and the skidpad of a researched car's test are fitted; its quarter mile is not, so it shows whether the rest is right. `pnpm --filter @micar/sim lab records` prints them side by side.
- **Two clocks for a quarter mile** (`Slip` in `src/world/predict.ts`). The game's drag strip counts from the car's first move over the marks from the line, and the Garage counts the same way (`slip.card`), with the automatic and without nitrous. A published test leaves the first foot out, so a record's figures are held against `slip.quarter` and its neighbours. `pnpm --filter @micar/sim lab cars` compares the Garage with the road and the strip, and checks that every tier of brakes shortens the stop.

## What a car touches

- **Walls and other cars** (`src/world/contact.ts`). A car is a box of its own size and weight. The sizes are in `src/world/hulls.json`, measured from the drawn models: after adding a model, run `pnpm --filter @micar/sim hulls` (a test fails until you do). A contact pushes the car out, by weight when the other one can move, and rubs with at most a share of that push. A knock of more than 2 m/s into something that does not give way also digs in and takes what it is over that off the car's speed: no more than 4 m/s, or 0.7 of the speed the car is pushed off with where that is more (a tail that slaps the wall hits it hard, but little of the car is behind it). Nothing adds speed, so leaning on a wall costs a little and driving into it costs a lot: a bend taken along its outside wall is slower than one braked for. `FrameResult.impact` is the hit, heard as a crash; `FrameResult.scrape` is the slide along something, heard as a scrape. A circuit's wall is made of straight pieces, and a car leaning on it comes off it at every joint: for 0.3 s after the last touch it still counts as on it, so the scrape does not break off, and once it has been on it for 0.3 s a knock of up to 6 m/s is a joint and no crash. The computer's cars (`src/world/strip/ai.ts`) meet walls and the player's car by the same rules. One that cannot get on backs off, goes round what stands in its way, and leaves more room each time it has to try again.
- **The ground** (`src/world/surface.ts`). One table says what asphalt, a kerb, grass and gravel do: grip, drag, sound, tyre marks, dust and how much the body shakes. Each step writes what the four wheels stand on into `Vehicle.on`, and everything reads that. Where a circuit's kerbs and gravel are comes with its file (`tools/tracks/README.md`); a file without them has a road and grass. In the hub the roads and the paddock are asphalt and the rest is grass, as it is drawn. The lobby, the town and the drag strips are asphalt.
- **Being put back** (`src/world/strip/reset.ts`). R, leaving a race and coming back after too long away put the car on the road, facing the way the race or the circuit runs, with room to the walls and the other cars, and never further on than it had come. In a race that is the place where it left the road: another piece of it, over the grass to the other leg of a hairpin, counts once the car has been on that for four seconds, as long as it then stands (`STILL_S`): R is never a way past the brakes. Where a circuit crosses itself, or two of its legs run side by side, it is the leg the car came by and not the nearest, whichever way it has spun. On the paddock's apron, which has no road, it stays where it stands, or goes to the nearest place with room.
- **A drift's points** (`src/world/strip/drift.ts`). Only a slide through a bend counts, with the tail to its outside: every metre by its angle and its speed, times a multiplier that goes up with each 30 degrees the road turns under one chain. A slide on a straight, or with the tail to the inside, pays nothing and keeps the next one waiting for as long as it lasted (3 s at most), so a lent car that is only swung from side to side by a clock ends behind the last of the computer's drivers at stage 5, even on a road that happens to suit the clock. Ground slid once already and the quarter second after touching anything pay nothing either. The computer's drivers are scored by the same function.
- **Measured.** `pnpm --filter @micar/sim lab ground --full` gives every car's stop, top speed and speed round a circle on each surface, what is heard, marked and shaken there, and what is left of its speed after leaning on a wall.
- **Tests.** `contact.test.ts`, `surface.test.ts` and `hull.test.ts` in `src/world/`, `reset.test.ts` in `src/world/strip/`, and `e2e/ground.smoke.mjs`: a car on the road, a kerb, grass and gravel and along a wall in Chromium is heard, marked and slowed as it should be, and the lab drives the recording of it step for step.

## Rivals

The computer's cars in a race on a road are cars like the player's: the same physics, driven through the same pedals and wheel. `src/world/strip/course.ts` works out how fast each piece of road can be driven, `src/world/strip/racer.ts` is who drives.

- **Nothing is given to them.** A rival cannot corner, brake or pull harder than its car. How good it is is how much of that it uses: `skillOf(stage)` is the one place to make a stage harder or easier.
- **Close racing** (Options): a rival far ahead of the player eases off and one far behind tries harder, within the same limits. It is off in the lab, where a race is the same whoever plays, unless the recording says it was on.
- **Tests.** `strip/course.test.ts`, `strip/racer.test.ts`, and the lab's `rivals`: every race on a road, each stage, three seeds (`lab rivals --full`, about four minutes). It also puts the player's car in their way (`lab/meet.ts`): standing at any angle, or where the road comes by a second time, coming towards them, after a missed gate, still on the grid; and beside the road in a bend, where it must cost them next to nothing.

## Sound

`src/world/audio.ts` plays what the car does, `src/sound/` works out what that sounds like.

- **At its moment, once.** A gear change, a blow-off, a push of nitrous and a hit are events of the physics step they happened on (`DriveEvent` in `src/world/driver.ts`), so none is missed or heard twice, whatever the screen does. The engine is a model fed with the torque that reaches the wheels (`src/sound/engineSound.ts`; `?sound=classic` has the older one), a motor is three notes (`src/sound/motor.ts`).
- **Tires say what they are doing** (`tyreLevels` in `src/sound/mix.ts`): a front that runs wide, a rear that steps out, wheels that lock and wheels that spin each have a note, and words when the captions are on (`TireWords` in `src/world/carFeel.ts`).
- **Other cars.** `src/world/strip/heard.ts` says whom the sound is told of: never the traffic. The two that matter most are played from their own side, as short loops of their own engine (`src/sound/rivalLoop.ts`), made at most 2 ms a frame.
- **Levels.** Each camera has its mix (`CAMERA_MIX`); four volumes stand before the main one. `__micar.audioLevels()` and `__micar.audioVoices()` say what is playing.
- **Tests.** `src/world/audio.test.ts`, the tests in `src/sound/`, and `e2e/sound.smoke.mjs` (`PART=mix`: levels and pitches of rendered sound; `PART=race`: a real race in Chromium). They measure. Whether it is good is for ears.

## Loading

- **In stages.** The way to the counter is about 2.4 MB. A circuit is two files, asked for the first time it is needed: its road (it can be driven at once, on a plain ground) and its scenery. Choosing a race or coming near a circuit's gate starts both ahead of time.
- **Once.** What a circuit needs from the graphics card is made ready a few milliseconds a frame before it is shown (`src/world/strip/warm.ts`), and all of it is kept for the visit. The number of lights in the scene must not change on the way: every shader is built anew when it does.
- **While it comes.** One thing is on its way at a time, the newest (`coming` in `src/world/strip/scene.ts`), and "Loading the circuit" is said for as long as it is, at a race and at a gate; on a phone in a ring, whose button has the messages' place, in the row of the GPS arrow (`waitBox` in `src/world/hudLayout.ts`). The driver may leave, take another race or pause meanwhile: what comes later moves nobody, and a race they chose begins when they are back at the wheel (the pause card has other buttons in a race, and must not change under a finger). A race of people starts for everybody.
- **When something is missing.** Without its road a circuit is not entered, and the driver stays where they are; without its scenery it is raced on the plain road, after a wait of up to 8 seconds (in a room less, if the road came late: the room does not wait for scenery); either way they are told. Either file is given up when its line has been silent for 15 seconds, and asked for anew the next time (`src/world/strip/download.ts`); for a driver whom a room waits for, at once and until the server takes the car back.
- **A device that cannot keep up** draws fewer pixels while driving (`src/world/shed.ts`), never fewer steps.
- **Tests.** `__micar.loads()` has how long each circuit took. `e2e/load.smoke.mjs`: all ten circuits three times, with files taken away, and with files kept back.

## Challenge a friend

A race between people, started from a link. The design, and what was built differently, is in `docs/superpowers/specs/2026-11-12-challenge-a-friend-design.md`.

- **The link.** At the Strip's rental counter, "Challenge a friend" picks a race (any the host's stage has opened) and one car of the rental fleet, and makes a room with a six-character code. The link is `/strip?race=CODE`. `GET /api/race/CODE` answers who hosts it, which race and which car (the entry card shows this before anyone joins), or 404 once the room is gone.
- **The room's life.** Up to four people. The host starts with two or more. Every racer is lent the same car, free: it is a rental marked as lent, so it blocks a paid event and goes back when the race closes. Each browser drives its own car and sends where it is about 15 times a second; the server passes that on, names one green light on its own clock, and checks every reported time against that clock. The race closes when everyone is home or out, or 60 seconds after the first finish; the room is then open for the next race. A room with nobody in it keeps its link for two minutes after its last member left it, and for fifteen when the last connection dropped (a reload comes back to it, and so does a host whose phone went to a messenger to send the link); then it is removed.
- **In memory.** Rooms are not saved. A deploy or a restart ends every open challenge, and the link then reads "That challenge has ended." The server holds at most 100 rooms, and at most 20 made from one address.
- **Tests.** `src/world/race.test.ts` (the rules), `src/world/serverWiring.test.ts` (three sockets through a whole race), `e2e/challenge.smoke.mjs` (two browsers and one link; CI runs it after the Strip smoke).
