# One bay: things to review after Stage 1

Things to review. Note for later. Date: 2026-11-11. Stage 1 was merged to `main` as `7cc137c` (pull request #8). Each item waits for the owner unless it is marked settled. The plan is `docs/superpowers/plans/2026-11-11-one-bay.md`, the design `docs/superpowers/specs/2026-11-11-one-bay-design.md`.

## Things to review

### 1. What a small leftover fault costs

Every fault in the catalogue comes in a fixed size: 5, 10, 15, 35, 40 or 45 points. A car's lost points rarely divide by 5. A trade-in with a body score of 48 has lost 52 points: catalogue faults cover 50, and 2 are left over. The leftover becomes the smallest fault in its trade at a smaller size: a Misfiring Engine (mechanical) or a Cracked Windshield (body). About four trade-ins in five get one in each trade.

| | As merged: per point | Alternative: whole repair |
| --- | --- | --- |
| 2-point Cracked Windshield | $100 | $250 |
| 2-point Misfiring Engine | $60 | $150 |
| Range | $30 to $200 | always $150 or $250 |

- For per point: restoring 1 point never costs $250, and it matches the design's "the libraries' own cost per point".
- For whole repair: a repair always costs its list price. It also avoids an oddity: as merged, the stock part for a windshield ($187 in the Parts Store) can cost more than the small repair it would make free.
- On a trade-in that takes about $3,800 to clear, the difference is roughly $100 to $300 a car.
- The builder's view: keep per point, but it is the owner's economy.
- Where: `explainCondition` in `apps/sim/src/bay/faults.ts`, the remainder's `cost`. One line either way, and one test.

### 2. Two things outside the plan

Both were in the code before Stage 1. The final review found them by reading; neither was run.

- **The trade-in value the server trusts.** **Settled 2026-12-24.** The owner's decision: the server refuses trade-ins until a screen offers them. A sale sent with one does not close. No screen sends one, so nothing changes for players.
  - What it was: when a dealer closed a sale with a trade-in (`finalize_deal` in `apps/sim/server.ts`), the page said what the trade-in was worth and the server believed it. That value became the car's buy price, which title loans, insurance claims and shares pay on. Run on a local server, a $5,000,000 claim paid $330,000 to $910,000 as a title loan, and the full $5,000,000 with no debt when the car was split into shares and liquidated.
  - Why a cap was not enough: a walk-in is created without a trade-in, so the page named the car as well as its value, and in a cash or bank deal that value never came off what the customer paid. Run on local copies, the best claim still made about $30,000 a sale with the value capped at the server's own estimate, and about $11,000 capped at the price of the deal. This year's BMW claimed at $1 sold on for about $35,000, after about $4,000 of papers and repairs.
  - What a screen will need: the server gives a customer their trade-in when it creates them (make, model, year, mileage, condition and value), the page only says yes or no, and the value comes off what the customer pays.
- **Other players' money in the first data a page receives.** On joining, the page gets one full copy of the game state (`publicState`, sent as `init`), and it includes other players' cash. Every later update hides it. The fix is to hide the same fields in that first copy, after checking that no screen relies on them.

Each would be a small pull request of its own.

### 3. Stage 2 waits for a go

Stage 2 is the first stage players will notice. Stage 2 (Tasks 6 to 9 of the plan) adds the tuner's bolt-on parts to today's Garage: 17 new choices in 12 categories, drawn on all seven body styles, each offered only on bodies it fits. It ends with a contact sheet of every body with each kit for the owner to look at before anything merges.

- Placeholder prices stand: lift $900 and $1,900, all-terrain tires $980, spare carrier $380.
- Needed: a yes, and whether to run it as Stage 1 was (a builder per task, a checker, a final review).
- Suggested first: confirm the Stage 1 deploy on the live site (the Parts Store shows "Fixes: ..." under each part).
- Read "Stage 1 as built" at the end of the plan before starting.

### 4. GitHub's checks were queued at merge time

GitHub's CI for the final commit (`15b733f`) had not started 35 minutes after it was requested, and no run had started for the merge. The same steps were run by hand on a clean copy of that commit before merging and passed: 790 value tests, 494 sim tests, both builds, both browser smoke tests. The home page deploys through a GitHub run, so it may lag until the queue moves.
