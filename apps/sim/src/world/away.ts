/* What becomes of a race of people when a driver's page was hidden for a while: another tab, a call taken, the phone asleep.
   Against the computer the race waits (the scene pauses it as the page is hidden). Against people it cannot, as the race clock is
   everybody's: a glance away costs only its own seconds, a longer absence, as long as R holds the car or more (STILL_S, strip/events.ts), puts it back on the road standing (what R does),
   and past WITHDRAW_S the driver is out, as if they had quit. WITHDRAW_S is the patience the room already has for a page that does
   not load (LOAD_TIMEOUT_MS, race.ts) and is shorter than the 45 s after which the server drops a silent connection, so the rule
   decides and not the network. Only time hidden counts: a page that is busy (a circuit loading) stops for seconds too. */
export const REJOIN_S = 4, WITHDRAW_S = 30;
/** What becomes of a drive as its page is hidden. `people`: a race of people is on, or its circuit is loading: it runs on, and the driver's time away counts. Everything else on the Strip waits
 *  for its driver with the pause card up: a race against the computer, an outrun, a drive in between; not where another card is up already (`results`; `held`: the map, the race menu, the Garage). */
export const onHide = (o: { people: boolean; strip: boolean; results: boolean; held: boolean }): 'count' | 'pause' | null => (o.people ? 'count' : o.strip && !o.results && !o.held ? 'pause' : null);
export const afterAway = (s: number): 'drive' | 'rejoin' | 'withdraw' => (s > WITHDRAW_S ? 'withdraw' : s > REJOIN_S ? 'rejoin' : 'drive');
