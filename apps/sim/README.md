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

The Strip can be driven, timed, recorded and driven again without a browser: `src/world/lab/`. It answers questions about the driving with numbers, so that a change to the cars, the controls, the races or their sound is measured before anyone has to drive it. Only its recorder (`live.ts` and `trace.ts`) is in the page a player opens. It is off until somebody asks for it in the console, and keeps what it records in that page's memory. Nothing else in the lab reaches a player, and none of it sends anything anywhere.

```
pnpm --filter @micar/sim lab                    # every suite, its short form (about a minute)
pnpm --filter @micar/sim lab controls races     # some of them
pnpm --filter @micar/sim lab --full             # longer: more cars, more seeds (about an hour, most of it in traffic)
pnpm --filter @micar/sim lab replay drive.json  # a drive recorded in the game, driven again by this build
pnpm --filter @micar/sim lab sound drive.json out.wav "2.0L I4" sedan   # the same drive as that engine sounds in it
pnpm --filter @micar/sim lab csv drive.json out.csv     # the same drive as a table, one row a step
```

Files are looked for in `apps/sim`. A recording does not say which engine the car had: name it and the body for the sound (without them it is a 2.0L four in a sedan). Gear changes and blow-offs are not in it.

- **Suites.** One file in `lab/suites/` is one question with its checks; the lab finds it there. The short form of every suite runs with the normal tests, so CI stops a change that breaks one. The numbers go to `lab-out/` (not committed) as one CSV a suite, `summary.md` and `summary.json`. Both summaries are headed by the build and the physics version; `summary.json` also has the version of every route. Exit 1 when a check fails.
- **Recording a drive.** In the game's console, `__micar.record()`, drive, then `copy(__micar.recording())` into a file. An event is recorded from its grid to its results, ten minutes at most (`__micar.record(true, 1800)` before it keeps thirty; a race whose beginning is lost cannot be raced again), and stays there until the next one or the next `__micar.record()`; free driving keeps the last two minutes (`__micar.record(true, 300)` for five). The recording holds the car and its parts, the controls and the car's state in every step, what happened once (a gear change, a crash, the finish), and each picture's time and lost time. It holds no name and no chat, and nothing of the account but the stage its driver has reached; it stays in the page until you copy it.
- **What a replay tells you.** `lab replay` puts the recorded controls through this build's physics, and runs the whole race again from its seed, with every R, change of lane, drift switch and dry tank in it. The same build gives the same race on every step. After a change to the physics it says from which step the two differ and by how much. A race against people, or one recorded from its middle, can only be driven again, not raced again.
- **Versions.** `PHYSICS_VERSION` (`src/world/physics.ts`) changes when the same controls would give another time and a release is out with the old one; `PHYSICS_PRINT` (`src/world/rules.ts`) with every change to how the five rentals and the seven body styles' own cars drive, which a test makes sure of. Another figure for a single car (a new row in `vehicles.json`, another record) is no change of the rules: the bests set with it before stay. A recording is headed by both. Every best time is kept under both and under a code of its road (`rulesStamp` in `src/world/rules.ts`): after a change to one of them each driver starts without a best and without a ghost in the events it touches, and the old best is shown beside as "Earlier rules". What a drift and a Street X count has a number of its own (`DRIFT_RULES`, `STREETX_RULES`), and a test fails until it goes up with a change to the scoring. `routeVersion` (`src/world/strip/routes.ts`) follows a route's own points.
- **A new suite.** Export `suite` (`lab/suite.ts`) from a file in `lab/suites/`: `about` is the question, `run(full)` returns rows and checks. `LabWorld` (`lab/race.ts`) is a race without a screen, `Pilot` (`lab/pilot.ts`) a driver who follows the route at a set share of the car's grip.
- **Tests.** `lab/*.test.ts`, and `e2e/lab.smoke.mjs`: a race recorded in Chromium must be the same race when the lab runs it.

## A car's figures

A car is one car wherever it is asked for: on the road, on a panel, in the Garage and to the ear. `resolveVehicle` (`src/world/vehicle.ts`) gives the one answer, from the best that is known of it:

1. a rental or a tester's fleet car: `FLEET_SPECS` (`src/world/data.ts`);
2. a researched car, in its own model years: `src/world/vehicleRecords.ts`;
3. one of the 36 models with a row of listed figures: `src/carSpecs.ts`;
4. a researched car of another year, with every figure marked an estimate;
5. its body style, with a motor when that model was electric that year. Its panel has the model's name at its head, but under it says "Typical sedan" and "about 264 hp", where another car's has its engine and its power.

- **Fitted, not typed.** A listing gives a 0-60, not what the tyres did for it. `src/world/fit.ts` finds that, and `pnpm --filter @micar/sim vehicles` writes it to `src/world/vehicles.json`. Run it after changing a figure. `--check` says whether a figure has changed since; it does not notice a change to the physics. After one, run it with `--all`, which makes every row again. A test fails until that has been done.
- **What holds a listed car back** comes from real ones like it: the pounds at 70 mph of the middle one in the EPA's lists of tested cars (`heldAt70` in `src/carSpecs.ts`). The coast-downs behind it are in `src/world/lab/coastDowns.tsv`, with the rule that chose them at its head; a test holds the figure to them, and `lab records` compares all 36 with them at three more speeds. A model without that figure has the drag of its body style.
- **A researched car.** Every figure stands beside the source it was seen in. What a figure may be called (measured, manufacturer, derived, estimated) follows from the kind of its source and cannot be typed in. `read` names the figures whose source somebody has opened and found them in, and the source says when (`opened`). So far that is the EPA's list of tested cars for the model year 2024; the other figures were read in the excerpts a web search shows. After checking a page, put the day beside it and add its figures to `read`: a test holds the two together.
- **Two sets of numbers.** The Garage's panel says what the car does here, with whatever is fitted to it. The published figures stand under that in a line of their own (`src/world/vehicleWords.ts`), because a word such as "measured" is only true of them.
- **The proof.** The 0-60, the stop and the skidpad of a researched car's test are fitted; its quarter mile is not, so it shows whether the rest is right. `pnpm --filter @micar/sim lab records` checks it, and writes them side by side to `lab-out/records.csv`. It also drives each of these cars as the record alone has it, before anything is fitted, and as the car of its body that a model nobody has looked up gets: what the fit adds, and what a record adds. Two more figures come from the EPA's list, and nothing is fitted to them either: what holds a car back as it coasts, and how fast its engine turns in top gear.
- **Two clocks for a quarter mile** (`Slip` in `src/world/predict.ts`). The game's drag strip counts from the car's first move over the marks from the line, and the Garage counts the same way (`slip.card`), with the automatic and without nitrous. A published test starts its clock at the first move or a foot later and seldom says which, so a record's quarter mile has to hold both ways: `slip.quarter`, and `slip.rollout + slip.quarter`. `pnpm --filter @micar/sim lab cars` compares the Garage with the road and the strip, and checks that every tier of brakes shortens the stop.

## What a car touches

- **Walls and other cars** (`src/world/contact.ts`). A car is a box of its own size and weight. The sizes are in `src/world/hulls.json`, measured from the drawn models: after adding a model, run `pnpm --filter @micar/sim hulls` (a test fails until you do). A contact pushes the car out, by weight when the other one can move, and rubs with at most a share of that push. A knock of more than 2 m/s into something that does not give way also digs in and takes what it is over that off the car's speed: no more than 4 m/s, or 0.7 of the speed the car is pushed off with where that is more (a tail that slaps the wall hits it hard, but little of the car is behind it). Nothing adds speed, so leaning on a wall costs a little and driving into it costs a lot: a bend taken along its outside wall is slower than one braked for. `FrameResult.impact` is the hit, heard as a crash; `FrameResult.scrape` is the slide along something, heard as a scrape. A circuit's wall is made of straight pieces, and a car leaning on it comes off it at every joint: for 0.3 s after the last touch it still counts as on it, so the scrape does not break off, and once it has been on it for 0.3 s a knock of up to 6 m/s is a joint and no crash. The computer's cars meet walls and the player's car by the same rules. The rival of an outrun (`src/world/strip/ai.ts`) that cannot get on backs off, goes round what stands in its way, and leaves more room each time it has to try again. The city's other cars plan their own way round (`traffic.ts`), and a rival in a race that has stood for two and a half seconds is put back on the road once nobody is coming (`racer.ts`).
- **The ground** (`src/world/surface.ts`). One table says what asphalt, a kerb, grass and gravel do: grip, drag, sound, tyre marks, dust and how much the body shakes. Each step writes what the four wheels stand on into `Vehicle.on`, and everything reads that. Where a circuit's kerbs and gravel are comes with its file (`tools/tracks/README.md`); a file without them has a road and grass. In the hub the roads and the paddock are asphalt and the rest is grass, as it is drawn. The lobby, the town and the drag strips are asphalt.
- **Being put back** (`src/world/strip/reset.ts`). R, leaving a race and coming back after too long away put the car on the road, facing the way the race or the circuit runs, clear of the walls and never further on than it had come. With no race on it also gets room to the other cars; in a race those pass through it until it is under way again. In a race R puts it where it left the road and holds it there for four seconds (`STILL_S`). Another piece of the road, over the grass to the other leg of a hairpin, counts only once the car has been on it for as long: R is never a way past the brakes. Where a circuit crosses itself, or two of its legs run side by side, it is the leg the car came by and not the nearest, whichever way it has spun. On the paddock's apron, which has no road, it stays where it stands, or goes to the nearest place with room.
- **A drift's points** (`src/world/strip/drift.ts`). Only a slide through a bend counts, with the tail to its outside: every metre by its angle and its speed, times a multiplier that goes up with each 30 degrees the road turns under one chain. A slide on a straight, or with the tail to the inside, pays nothing and keeps the next one waiting for as long as it lasted (3 s at most), so a lent car that is only swung from side to side by a clock ends behind the last of the computer's drivers at stage 5, even on a road that happens to suit the clock. Ground driven once already and the quarter second after touching anything pay nothing either. The computer's drivers are scored by the same function.
- **Measured.** `pnpm --filter @micar/sim lab ground --full` gives the stop, top speed and speed round a circle of 41 cars (the rentals and the 36 models with listed figures; seven of them without `--full`) on each surface, what is heard, marked and shaken there, and what is left of a car's speed after leaning on a wall. `lab walls --full` rides along the wall at every bend of the ten circuits: none may be a quicker way round than the brakes.
- **Tests.** `contact.test.ts`, `surface.test.ts` and `hull.test.ts` in `src/world/`, `reset.test.ts` in `src/world/strip/`, and `e2e/ground.smoke.mjs`: a car on the road, a kerb, grass and gravel and along a wall in Chromium is heard, marked and slowed as it should be, and the lab drives the recording of it step for step.

## Rivals

The computer's cars in a race on a road are cars like the player's: the same physics, driven through the same pedals and wheel. `src/world/strip/course.ts` works out how fast each piece of road can be driven, `src/world/strip/racer.ts` is who drives.

- **What they are given.** A rival cannot corner, brake or pull harder than its car. That car is the player's own as they built it, but on the tires and brakes it came with, without nitrous, and with 3 to 9% less power at stage 1, rising by 5% a stage to 11 to 17% more at stage 5 (`rivalParams`). The rest is how much of it a rival uses (`skillOf`). These two, both in `racer.ts`, are where a stage is made easier or harder.
- **Close racing** (Options): a rival far ahead of the player eases off and one far behind tries harder, within the same limits. It is off in the lab, where a race is the same whoever plays, unless the recording says it was on, and in the meetings with the player's car (`lab/meet.ts`), where it is on.
- **Tests.** `strip/course.test.ts`, `strip/racer.test.ts`, and the lab's `rivals`: every race on a road, each stage, three seeds, and all 41 cars with a specification of their own as theirs, round every loop, each held against what that car can do (`lab rivals --full`, five to seven minutes). It also puts the player's car in their way (`lab/meet.ts`): standing at any angle, or where the road comes by a second time, coming towards them, changing sides in front of them, after a missed gate, still on the grid; and beside the road in a bend, where it must cost them next to nothing.

## Sound

`src/world/audio.ts` plays what the car does, `src/sound/` works out what that sounds like.

- **At its moment, once.** A gear change, a blow-off, a push of nitrous and a hit are events of the physics step they happened on (`DriveEvent` in `src/world/driver.ts`), so none is missed or heard twice, whatever the screen does. The engine is a model fed with the torque that reaches the wheels (`src/sound/engineSound.ts`; `?sound=classic` has the older one), a motor is three notes (`src/sound/motor.ts`).
- **Tires say what they are doing** (`tyreLevels` in `src/sound/mix.ts`): a front that runs wide, a rear that steps out, wheels that lock and wheels that spin each have a note, and words when the captions are on (`TireWords` in `src/world/carFeel.ts`).
- **Other cars.** `src/world/strip/heard.ts` says whom the sound is told of: never the traffic. The two that matter most are played from their own side, as short loops of their own engine (`src/sound/rivalLoop.ts`), made at most 2 ms a frame.
- **Levels.** Each camera has its mix (`CAMERA_MIX`); four volumes stand before the main one. `__micar.audioLevels()` and `__micar.audioVoices()` say what is playing.
- **Tests.** `src/world/audio.test.ts`, the tests in `src/sound/`, and `e2e/sound.smoke.mjs` (`PART=mix`: levels and pitches of rendered sound, and a whole drive searched for holes and clicks; `PART=race`: a real race in Chromium). They measure. Whether it is good is for ears: that drive is left in `e2e/out/drive-ronin.wav` (`CAR=tsubasa`: in another of the lent cars).

## Loading

- **In stages.** The way to the counter is about 2.5 MB. A circuit is two files, asked for the first time it is needed: its road (it can be driven at once, on a plain ground) and its scenery. Choosing a race or coming near a circuit's gate starts both ahead of time.
- **Once.** What a circuit needs from the graphics card is made ready a few milliseconds a frame before it is shown (`src/world/strip/warm.ts`), and all of it is kept for the visit. The number of lights in the scene must not change on the way: every shader is built anew when it does.
- **While it comes.** One thing is on its way at a time, the newest (`coming` in `src/world/strip/scene.ts`), and "Loading the circuit" is said for as long as it is, at a race and at a gate; on a phone in a ring, whose button has the messages' place, in the row of the GPS arrow (`waitBox` in `src/world/hudLayout.ts`). The driver may leave, take another race or pause meanwhile: what comes later moves nobody, and a race they chose begins when they are back at the wheel (the pause card has other buttons in a race, and must not change under a finger). A race of people starts for everybody.
- **When something is missing.** Without its road a circuit is not entered, and the driver stays where they are; without its scenery it is raced on the plain road, after a wait of up to 8 seconds (in a room less, if the road came late: the room does not wait for scenery); either way they are told. Either file is given up when its line has been silent for 15 seconds, and asked for anew the next time (`src/world/strip/download.ts`); for a driver whom a room waits for, at once and until the server takes the car back.
- **A device that cannot keep up** draws fewer pixels while driving (`src/world/shed.ts`), never fewer steps.
- **Tests.** `__micar.loads()` has how long each circuit took. `e2e/load.smoke.mjs`: all ten circuits three times, after which nothing may have grown, not the memory and not the time a frame takes; then with files taken away, and with files kept back.

## The city

`src/world/strip/traffic.ts` drives the cars of the hub, `src/world/strip/nav.ts` finds the way there for them and for the driver.

- **Everybody goes somewhere.** Fourteen cars and three rivals are each on their way from one circuit's portal, round the loop, to another's. They queue, give way where lines cross, and go round what is left standing in their way.
- **One way for the map, the arrow and the line on the ground** (`Nav`). It keeps clear of what stands on the apron: whatever is moved or added there has to be in `SOLIDS` in `nav.ts` too.
- **The rival of an outrun** has eyes of its own (`src/world/strip/eyes.ts`): it goes round the player and the traffic where there is room, and waits behind them where there is none. The road it is run on is agreed at the start (`src/world/strip/outrun.ts`).
- **Tests.** The lab's `traffic`: the player's car is left where it is most in the way, and in the way of an outrun's rival. The normal tests run worlds of one minute; `lab traffic --full` runs worlds of five minutes, up to fifty of each, and is by far the longest of the suites: three quarters of an hour or more. `traffic.test.ts`, `eyes.test.ts`, `nav.test.ts` and `warmup.test.ts` in `src/world/strip/`.

## Paid races

- **Each run has a name.** The page makes a key for each paid run, and for each outrun that was won. Whatever it has to say of that run carries the key, and is said again on every new connection until the server has answered (`src/world/entries.ts`; `src/world/outbox.ts` keeps a result through a reload as well).
- **It is settled once.** The server answers when its save is on the disk, and a key that is on record is answered with what it paid the first time (`src/world/settle.ts`). A result that comes sooner than the race can be driven is not thrown away: the page asks again later.
- **Each page has a name too** (`src/world/visits.ts`). What a dropped connection takes with it, a rental or a race that was on, is kept 45 minutes for the page it belonged to. An account plays on one page at a time.
- **Between people** the server follows every racer through the gates from their poses, and takes the time from there when the page's own does not fit it (`src/world/runCheck.ts`).
- **What is paid** comes from `src/world/prizes.ts`, for the race menu, the results card and the server alike.
- **Tests.** `src/world/settleWiring.test.ts` cuts the line and stops the server at the worst moments; `e2e/settle.smoke.ts` does it to a real page.

## The screen

- **Places.** On a phone everything on the driving screen gets its box from `src/world/hudLayout.ts`. `hudLayout.test.ts` tries nineteen sizes of phone, both hands and every event: nothing covers the road ahead, a thumb or another box. It lets one thing through: on an upright phone less than 760 px high, with the gear buttons on or narrower than 352 px, a message lies over the dash for its moment. Something new gets its box there first.
- **Cards.** A card that wants the driver's attention is a `<Card name=…>` (`src/world/Card.tsx`): that marks it `data-menu` and tells a screen reader its name. Mark its main button `data-first` (Enter, or A on a pad) and the way back `data-back` (Escape, or B). That is all it needs to work with a keyboard, a pad, a wheel or a finger (`src/world/useMenuKeys.ts`). A card shown before the World runs, as the door is, has nobody to read a pad for it: it calls `usePadKeys()`.
- **Keys and buttons.** `src/world/bindings.ts` says what does what and what it is called; drivers change both, so no line names a key by itself.
- **Words.** Every sentence stands in English and in Spanish: the newer ones in `src/world/strings/`, one file for each part of the game; the older ones (the race menu, the counter, the challenge, the pause and the results) in `src/i18n.tsx`, which serves them all; the race display's few words in `src/world/raceHud.ts`. The races, the server and the 3D view speak English only, and `src/world/words.ts` and `src/world/strings/server.ts` turn what they say into the visitor's language. Tests fail on a sentence without its Spanish. A driver chooses the language at the door or in the first row of the Options; until then `/strip` follows the browser's (`followBrowser` in `src/i18n.tsx`), as the main site does.
- **Tests.** `e2e/session.smoke.ts` goes from the door to the car handed back with a keyboard, a pad or a finger alone, without sound or shaking, in both languages, and looks up every line it is shown (`ONLY=pad-es` for one of the six visits; CI runs three). `e2e/race.smoke.mjs` looks at a lap race's screen (`VIEW=phone`, `portrait`, `results` or the desktop's; CI runs the two phones).

## Challenge a friend

A race between people, started from a link. The design, and what was built differently, is in `docs/superpowers/specs/2026-11-12-challenge-a-friend-design.md`.

- **The link.** At the Strip's rental counter, "Challenge a friend" picks a race (any the host's stage has opened) and one car of the rental fleet, and makes a room with a six-character code. The link is `/strip?race=CODE`. `GET /api/race/CODE` answers who hosts it, which race and which car (the entry card shows this before anyone joins), or 404 once the room is gone.
- **The room's life.** Up to four people, or as many as `RACE_ROOM_MAX` on the server says (16 at most; a drag stays at four). The host starts with two or more. Every racer is lent the same car, free: it is a rental marked as lent, so it blocks a paid event and goes back when the race closes. Each browser drives its own car and sends where it is about 15 times a second; the server passes that on, names one green light on its own clock, and checks every reported time against that clock. The race closes when everyone is home or out, or 60 seconds after the first finish; the room is then open for the next race. A room with nobody in it keeps its link for two minutes after its last member left it, and for fifteen when the last connection dropped (a reload comes back to it, and so does a host whose phone went to a messenger to send the link); then it is removed.
- **Quick race.** The same rooms without a link: at the counter, "Quick race" lists the ten circuits and how many wait on each (`GET /api/race/quick`), and a tap goes into that circuit's room. Its race and its car, the Ronin GT, are fixed, it is open at every stage and pays nothing, and it starts by itself 30 seconds after a second person is in it, or at once when it is full.
- **In memory.** Rooms are not saved. A deploy or a restart ends every open challenge, and the link then reads "That challenge has ended." The server holds at most 100 rooms, and at most 20 made from one address.
- **Tests.** `src/world/race.test.ts` (the rules), `src/world/serverWiring.test.ts` (three sockets through a whole race), `e2e/challenge.smoke.mjs` (two browsers and one link; CI runs it after the Strip smoke).
