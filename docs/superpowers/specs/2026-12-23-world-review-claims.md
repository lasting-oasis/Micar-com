# MiCar World: what the review said, checked

Beside `2026-12-23-world-review-design.md`. The claims of the two studies about how the game worked, and some questions we added ourselves, each with what the code or a measurement said. A claim that does not hold, or only in part, and that the studies never made ends in "(ours)": we asked it ourselves, or made it from one of their checks. "Already so" means that nothing had to change, "open" that it could not be checked here. The studies' own programs, run again on the code they read, give every one of their tables to the last digit; only what needs a browser or hangs on the speed of the machine was not compared. Files and lines are those of commit `6e09395`, the code the studies read, unless a line says otherwise; most of them have changed since. Paths are inside `apps/sim/src`, mostly in `world/` and `world/strip/`; `server.ts` is in `apps/sim`.

## MW-01

| Claim | Found | How |
| --- | --- | --- |
| Isolated upshifts missed: 0/60, 0/120, 24/144, 45/165, 120/240. | true | Reproduced exactly, the same by key, touch and hop; also 0 at 30 and 90 Hz. The edge reaches only the first step (driver.ts:65), and the scene clears it even after a frame with no step (VanillaThreeScene.tsx:1174). |
| A press that arrives during a shift is lost. | true | physics.ts:89-90 need V.shift <= 0 and the flag lives one step, so any second press within 0.42 s (stock gearbox) disappears silently. |
| Keyboard repeat can cause false shifts. (ours) | in part | Only when the keys were let go for the driver, after the page lost the focus or in the Garage: releaseAll forgets the held key, and input.ts:186-188 does not look whether an event is a repeat, so the next one of a key still held counts as a new press. One phantom shift per return. |

## MW-02

| Claim | Found | How |
| --- | --- | --- |
| A player who never moves is stored with place 4, failed null, a time and a best. | true | strip/events.ts:239 calls playerFinish() at the cap. Happens in all 15 lap races, e.g. lagoons_sprint 600.017 s, harbour_gp 883.167 s, ardennes_gp 1802.250 s. The server accepted each one and stored it as a best. |
| The timed-out run pays nothing. | true | It ends fourth, and fourth place pays nothing. But the server took the page at its word: the same message with place 1 and 600.017 s was paid $1,400, 35 Octane and 140 REP, plus a win and a best (payout.ts:53-68 only checks a lower time limit). |
| The time cap ends the solo lap races, sprints and Street X. | true | All 15 of them. Drags and drifts have no cap: events.ts:239 leaves drifts out and updateDrag (263-280) has none. Left idle for 660 s, they never ended. |
| The car is returned exactly once. | in part | finish_event (server.ts:1434-1454), quit_event (1458-1466) and the 45 min sweep (385) return it once. But server.ts:1428 and 1430 delete the live entry when another enter_event is refused. That run then ends without giving the rental back: the driver keeps it until the next event is finished or quit, or until an outrun. |
| Old pages send the old payload, and the server must neither trust it nor crash on it. | true | On the server as it is now, the message of an old page, that of a new one and one that claims first place at the time limit all paid 0/0/0 for a timed-out run, with no win and no best. A page that claims a time under the limit is still believed: a solo result rests on the page's word. 20 malformed results paid and saved nothing; the server stayed up with empty stderr. |

## MW-03

| Claim | Found | How |
| --- | --- | --- |
| Held for 25 s, nitrous is active for 15.775 s. | true | 15.7750 s of push for 9.342 s of charge spent (Ronin with the stage 3 bottle, everything else stock). After empty it fires every second step at full push (physics.ts:107-108). |
| 571 boost onsets in the last ten of those 25 seconds. | true | Reproduced: 571 in the last ten, 907 in all 25. |
| Distances 1016.4 m held, 971.04 m one bottle, 902.98 m none. | true | Measured 1016.424, 971.042 and 902.977 m. |
| A fraction of a charge gives a full pulse. | true | physics.ts:108 multiplies torque by the full 1 + pow for any V.nos > 0. The worst case is stage 1 tuned for power: 4.68 times its bottle. |

## MW-04

| Claim | Found | How |
| --- | --- | --- |
| Races of more than four put cars on only four start places. | true | strip/events.ts:97 clamps the slot to 0..3; :120 has four places. All 18 non-drag events at N = 4/8/12/16 give 4 distinct places, with 1/5/9/13 cars on the fullest one. |
| Only three remote ids are kept. | true | raceNet.ts:49. Kept 3 of 3/7/11/15. In the browser an 8-car race drew 3 of 7 others, a 16-car race 3 of 15. |
| Keep four as the default until client and room capacity agree. | in part | RACE_ROOM_MAX unset gives 4, so it holds, then and now. But store.ts:433 sent no size, so with a higher ceiling every new challenge but a drag would have opened at that ceiling. Now the page always sends one: four, unless the host picks another. |
| Keep drag at four. | already so | It has been so since there are rooms of more than four: roomSizeFor(undefined, 16, true) = 4 and (8, 16, true) is refused. |
| The owner's plan rule (rows of two, 8 m apart, along the circuit) fits every event. | true | 18 events x 16 places with a 4.82 x 2.41 m car: at least 0.62 m inside the asphalt, 4.58 m from walls, 0.51 m between cars. A straight line back leaves the road on 7 events. |

## MW-05

| Claim | Found | How |
| --- | --- | --- |
| Perfect time, shift count and reverse hold survive a reset. | true | physics.ts:175 leaves perfectT, perfectN and revHold, and also nosOn, spinF, spinR, hand, Fdrive, thr, brk, shiftFlash, bov, top and all of hyd. With revHold left at 0.2, reverse engages after 7 steps instead of 31. |
| A leftover perfect shift gives extra torque in the next race. (ours) | not true | perfectT lasts at most 1.2 s and burns off in the count of 3 s or more, so no push is left at the green. The visible leak is a drag that says 'Perfect shift' at the green with no input (strip/events.ts:278); no other race says it. |
| No non-finite state after a reset (review requirement). | not true | A NaN in spinR, perfectT or odo was not repaired by any reset, and one in nos only by the start of the next race (strip/events.ts:108 and 121). |

## MW-06

| Claim | Found | How |
| --- | --- | --- |
| The GPS line ended at least 70 m short on every tested portal route. | true | All 110 of 110 routes end 70.00 to 120.25 m from the portal. roadGraph.ts:50-68 (6e09395) plans between nearest nodes, and the hub's only roads are the loop and the 30 m paddock_in stub. |
| Rental bay to Ardennes: 122.07 m from the start to the graph, 120.25 m from the graph to the portal; first node 100 m from the spawn. | true | Measured exactly 122.07, 120.25 and 100.00 m. |
| Ten of the 90 directed portal pairs have zero graph length. | true | spa/monaco, monza/interlagos, silverstone/cota, suzuka/laguna and nurburgring/bathurst, both ways: each pair shares its nearest node. |
| The existing test compares the route end to the nearest road point, not to the portal. | true | roadGraph.test.ts:14 checks that the last point is within 3 m of nearestRoadPoint(portal). |
| GPS clears at 14 m while Enter works at 11 m. | true | hud.ts:65-66 and scene.ts:486-487 use 14 m; scene.ts:33 has NEAR_M = 11. |
| Map, ribbon and arrow do not share one path; nothing is trimmed or replanned. | true | hud.ts:185-196 points the arrow straight at the target. scene.ts:532-538 lays the way once and never shortens it. |
| Portal labels do not say race type or stage. | true | park.ts:313-320 paints each sign once, in English, with the name only. |
| Prompts in scene.ts are English only. | true | All of them at `6e09395` (strip/scene.ts:395-402). Since then the prompts and banners (world/words.ts), the portal signs, the names on the map and the line for a closed circuit come in the visitor's language. |

## MW-07

| Claim | Found | How |
| --- | --- | --- |
| The finish fires 1 m early while sectors interpolate to the exact line. | true | strip/events.ts:222-223 `if (a.pS >= cpS - 1)`, and 234 for computer cars. A car parked 0.8 m short of the line counts as finished. |
| Crossings depend on the frame, not on the physics tick. | true | The same input at 30 to 240 fps in 18 events: finish -55.6 to +10.3 ms from the true crossing and up to 33.3 ms apart between frame rates; sectors up to 29.1 ms apart. Drags finish 0.4 to 32.6 ms late. |
| Progress is the nearest route sample, without width or direction, so a parallel road can take a checkpoint. | in part | True in the code (events.ts:216): a road 25 m beside the route took a checkpoint. On the shipped tracks another part of the route is only near at Harbour (19 m from a gate). Elsewhere it is at least 39 m away behind walls. |
| A figure-eight junction can take a wrong checkpoint. (ours) | not true | Only Suzuka crosses itself (858 m and 3,239 m, at 121 degrees). The nearest gates are 109 m and 147 m from the crossing. Covered by a synthetic test anyway. |
| Late computer times are estimates shown without an explanation. | true | events.ts:247 and 283. In a photo finish a computer car 0.4 m AHEAD was placed second with an estimate. |
| An earlier reading of ours: cutting Harbour's hairpin gains 5.4 s a lap with the next checkpoint counted. | not true | That program counted a checkpoint that lies before the hairpin. Measured again over 147 to 159 ways across at each of 11, 15 and 20 m/s: cuts that count gain at most 1.8 s, and that with a hit on a wall at 16 m/s; without touching one, half a second. (The 9.6 s in the design is what the deep cut was worth in the new code, where progress follows the car across, before the checkpoint at 2,000 m was added.) The deeper ones, up to 11 s faster, never count and leave progress stuck, so the race cannot be finished until the driver goes back. |

## MW-08

| Claim | Found | How |
| --- | --- | --- |
| A slide that makes no progress along the route scores drift points. | true | strip/events.ts:252-257 (updateDrift) adds speed x slip x 3.4 per second and never looks at the road: 3 s on the spot gives 352.512 points, the review's 352.5. |
| The menu stores and shows the time, not the points. | true | payout.ts:116-119 keeps the lowest time, for drifts too. Runs of 12,000 points (71.2 s), 3,000 (52.4 s) and 15,000 (80.1 s) leave {harbour_drift: 52.4}. The menu shows 52.40, and the Garage prints it as 'best 52.4 pts' (garage.ts:200). |
| Driving in reverse earns points as well. | true | The review's own test was a car going backwards at 12 m/s. Reversing in circles for 60 s gives up to 20,440 points; an honest stage 1 opponent makes about 8,700. |
| Opponents get a random score. | true | strip/events.ts:235 pays (90 + 55 x stage) x (.6 + .8 x random) per second, so a slower opponent earns more. The scores freeze when the player finishes (events.ts:245-251). |
| Solo drift scores rest on the page's word. | true | validateFinish (payout.ts:53-68) is given the score (server.ts:1439) and never reads it: 1e12 is accepted. The payout (1448) does not get it, and nothing stores it. |

## MW-09

| Claim | Found | How |
| --- | --- | --- |
| A gap of 301 m to the side alone wins an outrun. | true | strip/events.ts:345-353 uses the straight-line distance, signed by the rival's heading: exactly 301 m sideways is 'won' on the first step; 1 cm further back is 'lost'. |
| Ordinary chases can end with the wrong winner too. | true | 19 of 1,780 simulated steady chases on the hub's roads went to the wrong side because the road bent. |
| How often this happens in ordinary play. | open | Needs real players. The review does not know it either. |
| New: the rival of that code could not be beaten by driving. | true | It covers 1,500 m in 44 to 51 s, cornering at 2.6 to 3.6 g (strip/ai.ts:38-41, events.ts:340). The .95 g rental needs 53 to 60 s. 0 wins in 20 at every stage and skill. With only the sign fixed, the prize could never be won. |

## MW-10

| Claim | Found | How |
| --- | --- | --- |
| A full-size NOS control shows on a car with no nitrous. | true | world/TouchSticks.tsx:133 and world/DriveLayer.tsx:303 draw it with no condition. All five rental cars have nos.cap 0. The canvas's own nitrous bar already hides without a bottle (raceHud.ts:227). |
| Two empty timing rows show before the first lap is done. | true | raceHud.ts:202-206 draws LAST and BEST whenever the event has laps. Seen on the page: 'LAST --' and 'BEST --'. |
| On a phone held on its side the timer covers the middle of the road near the vanishing point. | true | At 844x390 the timer is x 334..510, y 107..183, the horizon is at y 159 and the road to 10 m ahead ends at y 201. Upright it is clear of the road: at 390x844 the timer is y 107..183 and the horizon is at y 344. |
| The gear panel covers the back of the car. | in part | At 844x390 the dash is y 277..347. The rear bumper is at y 323 at rest, 276 at 12 m/s and 258 at 20 m/s, so it is covered on the grid and up to about 40 km/h, not above. In free roam and drift the round dial begins at y 242 and covers it up to about 115 km/h. |
| Fuel at 100% is always shown. | true | App.tsx:1872-1910. The pill also pushes the timer 33 px down, and a car card left open (App.tsx:1862) pushes it to y 155..231, onto the road. |

## MW-11

| Claim | Found | How |
| --- | --- | --- |
| A guest starts with $500 and the cheapest rental costs $300. | true | src/world/rental.ts:4 GUEST_STAKE = 500; rental.ts:9 civet 300. |
| A first attempt that earns nothing leaves no paid retry, whichever car was rented. | true | Wallet after a 4th place or failed run: Civet $200, Kanjo $100, Ronin $0. On the real server renting again answers 'Not enough money'. A paid 3rd place can strand a guest too: 17 of 60 possible first races leave nothing to rent (all 15 fourth places, plus 3rd in the Ronin at Lagoons Sprint $280 and Dry Lagoon X $260). |
| A restart keeps the rental; ending the run returns it. | true | src/world/stripFlow.ts:14 quitEvent; measured: restart keeps the car, quitting leaves $200 and no car. |
| Free challenges and account options exist. | true | src/world/DriveLayer.tsx:94 ChallengeButton; a challenge needs two people, so it is no solo retry. |
| There was no free practice car. | true | The server answers practice_car with 'Not available in the Strip' (allow-list, server.ts:1147). |

## MW-12

| Claim | Found | How |
| --- | --- | --- |
| The event menu shows the base prize while the payout multiplies by career stage. | true | src/world/raceMenu.ts:74 money(e.prize) against payout.ts:94-106 and data.ts:150 prizeFor. In a rental: 0 of 5 open events wrong at stage 1, then all 10, 14, 17 and 20 at stages 2 to 5. With style, 6,001 of 6,006 cases differ; largest gap Ardennes GP at stage 5, style 9: shows $5,000, pays $14,500. |
| A Stage 1 Royal Park win pays $1,800 and 150 REP, and three wins clear the 400 REP threshold. | true | Three applyPayout wins give 450 REP, stage 2. |
| The expected wallet after a rental is not shown. | true | DriveLayer.tsx:102 shows only '{price} · one event'; the race menu cannot open at the counter (raceMenu.ts:148), so a guest pays before seeing any prize. |
| Other prize lists have the same fault (checked beyond the review). | in part | src/world/garage.ts:183, the Garage's quick races, already applies the stage but leaves out the style bonus. |

## MW-13

| Claim | Found | How |
| --- | --- | --- |
| At 15 fps the game drives 7.5 s in 10 wall seconds. | true | 7.5 s and 127.9 m against 209.5 m; 10 fps gives 5.0 s and 61.6 m; from 20 fps up it is 10.0 s. Frames are cut to 0.05 s and 6 steps (driver.ts:13-14), after a first cut to 0.1 s (VanillaThreeScene.tsx:1310). |
| Below 20 fps the online clock runs faster than the car. | true | strip/events.ts:196 takes online time from the server clock. Airfield sprint online: 205.7 s at 60 fps, 274.5 at 15, 411.8 at 10. |
| There is no rule for a long hidden-tab gap. | true | VanillaThreeScene.tsx:561 only releases the keys and suspends the sound. |

## MW-14

| Claim | Found | How |
| --- | --- | --- |
| Ronin does 0-100 km/h in 6.40 s in the garage and 6.89 s on the road. | true | 6.400 at 30 Hz (physics.ts:178 simStats) against 6.890 at 120 Hz (driver.ts:11). The coarse step passes 100 before the 0.42 s shift that starts at 99.7 km/h. |
| Garage and road disagree on other cars too. | true | 6 of 41 baselines differ by more than 0.05 s: Ronin -0.490, BMW 4 Series -0.458, Sienna, Odyssey, Escape and Civic about +0.054. |
| A bare '0-100' means km/h even in mph mode. | true | garage.ts:291 prints ' s 0-100' whatever the units. |
| The garage lacks a before/after slip with 60 ft, braking and rolling acceleration. | true | GarageModel.stats() returns five bars and one time (garage.ts:295). |
| The 120 Hz solver can serve cached predictions. | true | A prototype equals the real Driver at 60 fps to the last bit on all 41, in 2,177-2,768 steps and 2-3 ms a car here. |

## MW-15

| Claim | Found | How |
| --- | --- | --- |
| 339 of 375 cars share seven fallbacks. | true | 36 table cars; the rest are 129 SUV, 94 sedan, 57 sports, 38 hatchback, 11 coupe, 7 van, 3 truck (data.ts:245-246). |
| The name changes but the parameters come from the body style. | true | data.ts:245-246 returns the archetype under the car's own name. |
| Among the cars that share a fallback, sound can pick an engine by year. | true | drivingSoundFacts.ts:17. Cars of the table ignore the year: 11 of the 23 of them with a year entry name another engine for 2024. |
| Drivetrain, garage and sound each work out the car on their own. | true | specFor (data.ts:233), getCarSpec (carSpecs.ts:80) and drivingSoundFacts (drivingSoundFacts.ts:11). A Golf GTI reads 110 hp in the HUD, drives as a 1,180 kg generic hatchback and sounds like a 2.0 turbo. |
| Verified records can be built from the cars researched earlier in `packages/engine/data/research`. (ours) | in part | The five we chose (Golf GTI, Mustang GT, RAV4, Tacoma, Model 3) fit cars in the game, but all of their 109 fields say 'page not opened', and none gives a wheelbase, ratios, tyre size, weight split, drag or quarter mile. |
| The five researched cars are held back by the air and their tyres as the real ones are. (ours) | in part | Against the coast-downs in the EPA's list of tested cars for the model year 2024, at 70 mph: 11 to 21% too hard as long as a stock car carried half of the aero slider's drag (physics.ts: 1 + .35 of it), from 1% too little to 9% too much since that comes off. (The 21 and the 9 are the Mustang's, against a GT without the record's package; the others were up to 19 and are up to 8.) At 30 mph still 10 to 38% too hard, because the rolling of the tyres is a fixed 1.3% of the weight. |
| The 36 listed cars are held back as the real ones are. (ours) | not true | At 70 mph 16% off on average beside the cars like them in the EPA's lists for 2017 to 2026, from 8% too little (Tundra) to 32% too much (Camry, Prius): each had its body style's drag and half of the slider's. Fitted to the lists at 70 mph since; 5% off on average at 50 mph and 3% at 100, which nothing was fitted to. A second program on another branch read the same lists: within 5.3% on the ten cars where both took the same engine. |

## MW-16

| Claim | Found | How |
| --- | --- | --- |
| 40 rows pick electric audio and have six gears. | true | 18 SUV, 14 sedan, 7 hatchback, 1 coupe at model year 2024. Two of them (Nexo, Mirai) are hydrogen cars, which also have electric drive. |
| Audy e-trom GT and RS are both 1,540 kg, 7,000 rpm AWD sedans. | true | Both are the sedan archetype (data.ts:246). |
| Combustion shift sounds must go. | in part | audio.ts:193-194 already mute shift and blow-off for electric cars. The gearbox still cuts drive for 0.42 s at each shift. |
| Motor sound should follow motor speed. | true | audio.ts:216 takes the pitch from road speed alone. |
| Upgrades should be limited to what fits. | true | No code knows the powertrain: server.ts:1487 sells any part to any car. The strip garage has no exhaust part to refuse. |

## MW-17

| Claim | Found | How |
| --- | --- | --- |
| Computer cars corner far beyond their tyres, 2.1 to 4.6 g over one second. | true | The study's 22 lap times and peaks come out the same to the digit over the 11 loops (harbour 115.233 s and 3.077 g, ardennes at stage 5 158.0 s and 4.595 g). The demand is up to 4.65 times the limit, and 15 to 35% of each lap is above what the car can do. |
| The bends alone set their speed; grip, wings, weight and braking do not. | true | strip/ai.ts stepAI: sqrt(150 / turn) + 1.5, a constant that knows neither the car nor its tyres. |
| Catch-up is hidden and always on. | true | stepAI: 22% faster from 70 m behind the player, 14% slower from 60 m ahead. No option and no word about it. |
| Rivals move once a drawn frame, not once a step. | true | VanillaThreeScene.tsx at 6e09395. They have moved with the physics steps since the driving lab came in. |
| A stage is a difficulty the player can meet. (ours) | not true | The laps of stages 1 to 5 are 8 to 20% under the best lap a stock Ronin has in it at all. A steady driver at 90% of the grip comes last in all 11 loops and all 4 sprints. |

## MW-18

| Claim | Found | How |
| --- | --- | --- |
| Blow-offs are lost at low frame rates. | true | 40 pulls and lifts: 2 heard at 20 to 24 frames a second, 1 at 30, 4 at 40, 23 at 50, 40 from 60 up. |
| Shifts are lost. | true | Neither study counted them. 40 of 59 gear changes were heard, at every rate from 24 frames a second up, because automatic downshifts begin inside the one before. |
| Nitrous repeats with the frame rate. | true | Held for 40 s: 3 to 1,987 bursts, depending on the rate. |
| The engine's sound follows the pedal, not the load. | true | world/audio.ts engineDrive. The two differ by up to 1.29 of 1; in a gear change the pedal says 1 and the wheels get 0. |
| One cut, one blow-off and one shift for each event is not met. | true | The engine model's cut is read once a frame: at the limiter it flips 1.4 times a second at 24 frames a second and 6 to 7 times at 144. |
| Electric cars play gear sounds. | in part | Not the bursts: audio.ts leaves shift and blow-off out for an electric car. The gearbox behind them was still there. |

## MW-19

| Claim | Found | How |
| --- | --- | --- |
| 19 of 36 table cars miss listed power by over 10%. | true | 17 are within 10%; Corvette 603 against 490 hp, Z4 +64%. |
| 23 of 36 meet 0-60 and 21 of 36 meet top speed. | true | Same counts at 120 Hz. Silverado 129.4 against 105 mph, F-150 129.4 against 107. |
| Corvette runs a 12.85 s quarter and needs 155 ft from 70 mph. | true | 12.85 s at 123 mph; 155 ft. |
| Many rear-drive launches hit the axle force cap. | true | Ronin and Brute are on it for all of the first 60 ft, the nine rear-drive cars of the table for 73 to 100% of it. So are the front-drive Civet and Kanjo; the all-wheel-drive Tsubasa never is (physics.ts:149-152). |
| Drift mode forces 30/70 on front-drive cars, cuts rear friction and widens steering. | true | physics.ts:143, :142 (0.68 against 1.03), :132 (x1.25). |
| The turning table (grip yaw 24.4-26.2, drift 34.5-38.9 deg/s, slip 14.9-29.8 deg). | true | Reproduced exactly at 20 m/s on the five rentals. |
| Governors are missing. | true | physics.ts has none. A centred 0.5 m/s band brings 36 of 36 within 4%, no overshoot, 0-60 and quarter mile unchanged. |

## MW-20

| Claim | Found | How |
| --- | --- | --- |
| Flat pose, horizontal coordinates and one friction everywhere. | true | physics.ts:142 has one mu; pose y = 0 in driver.ts. Kerbs, grass and gravel are only painted. |
| Two fixed-radius circles for every car. | true | strip/ai.ts:89-90 and driver.ts:82 make 4.46 x 1.96 m. The 380 models run 2.72-6.09 m long, and the drawn car enters a wall by up to 1.06 m. |
| Fast contacts can be missed. | in part | Not below 117 m/s. Above that, one step is longer than the contact circle (0.98 m, strip/ai.ts:90), and in a head-on hit the nose can jump a thin wall: from 56 of 1,000 starting points at 124.9 m/s, from 147 at 137.8. The car then stands across the wall for good; none came out on the other side. Only a fully built Corvette gets that fast, after 1.7 km of straight road. Two cars were never missed at 190 m/s closing. With the car-sized box there is now, none of the 1,000 is missed at either speed. |
| Impulses ignore mass. | true | 1,000 kg and 2,600 kg cars leave a wall identically (strip/ai.ts:105). |
| Scrape is not separated from impact. | true | 8% of all speed goes on every touching step. A 5% lean ended at 0.4 m/s in that code and ends at 34.1 m/s with the new response (open road 35.5). |
| Reset may face backwards or land on traffic. | true | routes.ts:49 turned all 1,815 trials more than 90 degrees off against the circuit; no clearance check exists. |
| Banking and grade need continuous height data. | true | The track files hold no height data, so banking and grade are left out. |

## MW-21

| Claim | Found | How |
| --- | --- | --- |
| Gains for the exhaust, the intake and the engine bay exist, and no camera uses them. | true | sound/engineSound.ts: 1, .5 and .3; nothing writes them. |
| The output is mono in effect. | true | Left minus right is 0 in all 30 of the review's recordings; nothing in audio.ts pans. |
| Rivals make no sound. | true | There is no source for any other car. |
| One skid noise for both ends of the car. | true | One bed at 1,500 Hz, as loud as the body slips. |
| Rubbing along a wall has no sound of its own. | true | A scrape stopped the car in silence, and repeated hits repeated the burst. |
| One mute, no levels, no mono, no smaller range. | true | For the sound, world/options.ts has mute and nothing else. |
| The engine model fits a phone. | open | 50 to 74 microseconds a block of 128 samples on this machine, 1.9 to 2.8% of the 2.67 ms such a block lasts at 48 kHz. No phone was measured. |

## MW-22

| Claim | Found | How |
| --- | --- | --- |
| Street X uses the lap logic, and Harbour X is Harbour GP with one more lap. | true | Same updateRace; data.ts:112 and 124: the same track and route, 2 laps against 3. |
| Drags allow a throttle held through the count and have fixed lanes, manual gears and no traffic. | true | One detail: the player may change lane during the run (strip/events.ts:177). Holding the throttle or pressing it 0.1 to 0.5 s after green changes the elapsed time by at most 0.022 s. |
| All drag lanes are equal. | true | Identical times in all four lanes, in the old code and in the new. The review's Ronin times come out the same: 14.800 s and 23.100 s, rounded up to a drawn frame. The line itself is crossed at 14.788 s and 23.094 s, which is the time the game gives now. |

## MW-23

| Claim | Found | How |
| --- | --- | --- |
| The hub has a loop, a short approach road, ten portals, fourteen traffic cars and three rivals; tracks load on demand. | true | scene.ts:46 (14 and 3) and hub.json (roads loop and paddock_in, ten portals). |
| All 20 scheduled events disable regular traffic. | true | data.ts has 20 events, all on circuits; scene.ts:466 parks the traffic whenever the zone is not the hub. Kept on purpose. |
| Long stops in traffic. | true | Only when something is in the lane. 50 seeds of 300 s with the player's car parked in a lane: 760 stops over 15 s, longest 89.9 s, 57 of 850 cars stuck for good. With no player's car there: no stop over 5 s. |
| Wall contacts and missed junctions. | true | 12 wall contacts in 50 seeds, but also 2,395 car-to-car contacts and 44,277 pair-seconds of overlap. No car ever uses the gate; at the stub's end they turn round on the spot. 4,991 of 5,000 spawns drive the same way round. |
| Near misses are awarded after contact. | true | 305 of 2,100 awards (14.5 %) had a touch in the same pass. scene.ts:470-475 awards as soon as the cars are within 3.4 m. |
| Rivals have no visible destination. | true | ai.ts:19-22 setWander(A, hubPoint()) is a random walk; over the car there is only a blinking light, and the prompt beside it gives only the rival's name. |
| There is nothing for a new driver to practise in the hub. | true | The map lists only portals and events. |

## MW-24

| Claim | Found | How |
| --- | --- | --- |
| Controls are fixed. | true | Constant tables KM and EDGE_KEYS (world/input.ts:11-20); pad button numbers written into poll and build (input.ts:210-257). |
| Camera shake and the nitrous zoom have no option. | true | cameras.ts:57, 66, 69. A crash at 40 m/s shakes the camera up to .23 m and .7 degrees a frame; nitrous widens the view from 70 to 77.9 degrees; a drift swings it 11.9 degrees. |
| The camera tilts. (ours) | not true | It never rolls. In a slide it swings to the side (the row above). Only the car's body leans, up to 4.6 degrees of roll and 3.4 of pitch (carFeel.ts:12-13, scene/carFeelAdapter.ts:26). |
| prefers-reduced-motion is followed. (ours) | not true | The words appear nowhere in the app's source. |
| Some banners are English only. | true | Every banner in strip/events.ts 136-350, plus prompts, the map's help, five of the eight pause buttons, touch labels, and canvas words that ignore the language they are given (hud.ts:148-210). |
| Sector gains are shown by colour alone. | true | 5 px coloured bars (raceHud.ts:201). On the 11 loops the result of the third sector is never shown: crossing the line clears it in the same step (strip/timing.ts:67). Only the four sprints keep it. |
| Remapping is what stops keyboard and gamepad drivers from completing a session. (ours) | in part | There is a deeper block. A guest with only a keyboard or a pad cannot rent a car: an old key takes Tab (App.tsx:1996-2012), InputMap cancels Enter and Space on focused buttons (input.ts:182-206), and no menu answers a pad. Guests also cannot reach any option, even mute (App.tsx:2168, store.ts:457). |

## MW-25

| Claim | Found | How |
| --- | --- | --- |
| 4.17 MB of script by the counter, 2.43 MB of it in one chunk. | true | That chunk is three-stdlib, loaded for two loaders that three itself has. |
| The session's cache of circuits has no limit. | true | It has none, and does not grow after the first tour. On the graphics card there were 1,005 buffers (26 MB in all), 49 textures (76.7 MB in all) and 34 shaders after ten circuits, and the same after the second tour. |
| Models are cached across visits. | true | No file is asked for twice in a visit. The cached model is cloned, the ribbon and the markers are built anew, and nothing is left behind (strip/park.ts:219-229). |
| Only introduce an eviction policy if measured retention matters. | true | It does not: the second tour of the ten circuits left no more in memory than the first, so none was added. |
| Failures of a track's data, model and pictures are not told apart. | true | No data: a banner. No model: a line in the console. No picture: nothing at all. |
| There is a road to drive on when the model does not come. | true | And the count did not wait for the scenery: on a 1.6 Mbit/s line it began at 4.5 s, the model came at 12.8 s and all of it at 22 s. |
| loadStats.ts records page-load times. (ours) | not true | It is the arithmetic of the server's load test. The page had no marks of its own. |

## MW-26

| Claim | Found | How |
| --- | --- | --- |
| Casual validation relies on reported outcomes. | true | Solo place, time and score are the page's word (payout.ts:53-68). A room client that never moved was recorded at the floor time: 8.05 s on royal_drag, 101.32 s on harbour_gp (race.ts:237). |
| A delayed result can change the recorded finish. | true | True time 240.0: 0.6 s late records 240.6, 3 s late records 243.0, and the real winner loses to 241.0. |
| A repeated result can duplicate a reward. (ours) | not true | Paid once ($1,800). But the second answer wrongly says the run could not be verified and paid nothing. |
| The server refuses only what no car can drive. (ours) | not true | A drag quicker than 50 m/s on average is refused (payout.ts:14), 16.1 s on the half mile. With every part there is a Corvette took 14.8 s there before this work (the realism rubric, F3), and since the cars have their listed power 26 of the 57 that drive differently are under it, the Corvette with 11.5 s. A race won like that pays nothing, and its driver is told that it could not be verified. |
| A dropped result is lost. | true | Room: recorded as 'left' or 'timeout' although home. Solo: sent again on the next connection it is refused and the reward is gone. |
| A crash between payout and save loses the reward. | true | server.ts:1451-1452 answers before the write is done and :67-74 swallows a failed write. The page was told +$1,800; after a restart the money and the win were gone. |

## MW-27

| Claim | Found | How |
| --- | --- | --- |
| Existing sectors and timing support the feedback. | in part | True for 15 of 20 events: strip/timing.ts gives exact lap and sector times for circuits, sprints and street races. The 2 drags and 3 drifts have none (strip/events.ts:99). Nothing on the results card compares a run with the driver's own earlier ones (results.ts:18-27). |
