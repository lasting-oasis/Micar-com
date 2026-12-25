import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useGameStore, ORDER_TIMEOUT_MS, accountChanged, deniedText, NO_CAPS, raceHandlers, refundText } from './store';
import type { RoomView } from './world/race';
import { remotes } from './world/raceNet';
import type { GameState } from './types';
import { carState, freshStrip } from './world/data';

describe('openGarage', () => {
  const withCars = (cars: { id: string; rental?: boolean }[]) =>
    useGameStore.setState({ playerId: 'p1', garageCarId: null, gameState: { players: { p1: { id: 'p1', inventory: cars } } } as unknown as GameState });
  it('never opens on a rental', () => {
    withCars([{ id: 'r1', rental: true }]);
    useGameStore.getState().openGarage('r1');
    expect(useGameStore.getState().garageCarId).toBeNull();
  });
  it('opens on a car of your own', () => {
    withCars([{ id: 'c1' }]);
    useGameStore.getState().openGarage('c1');
    expect(useGameStore.getState().garageCarId).toBe('c1');
  });
  it('the bay opens on the tab asked for, and on Custom when none is', () => {
    withCars([{ id: 'c1' }]);
    useGameStore.getState().openGarage('c1', 'body');
    expect(useGameStore.getState().bayTab).toBe('body');
    useGameStore.getState().openGarage('c1');
    expect(useGameStore.getState().bayTab).toBe('custom');
  });
});

describe('placeOrder', () => {
  const lines = [{ kind: 'repair' as const, repairId: 'f1' }];
  afterEach(() => { vi.useRealTimers(); useGameStore.setState({ socket: null, orderPending: false, lastOrder: null, bayTab: 'custom' }); });
  it('an order is sent once however often it is tapped', () => {
    const sent: unknown[][] = [];
    useGameStore.setState({ socket: { emit: (...a: unknown[]) => { sent.push(a); } } as never, orderPending: false });
    useGameStore.getState().placeOrder('c1', 'garage', lines, 250);
    useGameStore.getState().placeOrder('c1', 'garage', lines, 250);
    expect(sent).toEqual([['bay_order', { carId: 'c1', door: 'garage', lines, quote: 250 }]]);
    expect(useGameStore.getState().orderPending).toBe(true);
  });
  it('with no socket nothing is sent and nothing is pending', () => {
    useGameStore.setState({ socket: null, orderPending: false });
    useGameStore.getState().placeOrder('c1', 'garage', lines, 250);
    expect(useGameStore.getState().orderPending).toBe(false);
  });
});

describe('the bay leaves with the player', () => {
  const order = { id: 'o1' } as never;
  const dirty = () => useGameStore.setState({ socket: { emit: () => {}, disconnect: () => {} } as never, lastOrder: order, orderPending: true, bayTab: 'body' });
  const clean = () => { const st = useGameStore.getState(); expect([st.lastOrder, st.orderPending, st.bayTab]).toEqual([null, false, 'custom']); };
  afterEach(() => { useGameStore.setState({ socket: null, lastOrder: null, orderPending: false, bayTab: 'custom' }); });
  it('signOut clears the order, the pending flag and the tab', () => { dirty(); useGameStore.getState().signOut(); clean(); });
  it('disconnect clears the order, the pending flag and the tab', () => { dirty(); useGameStore.getState().disconnect(); clean(); });
});

describe('an unanswered order', () => {
  const lines = [{ kind: 'repair' as const, repairId: 'f1' }];
  const fake = () => useGameStore.setState({ socket: { emit: () => {} } as never, orderPending: false });
  afterEach(() => { vi.useRealTimers(); useGameStore.setState({ socket: null, orderPending: false }); });
  it('gives up after ten seconds', () => {
    vi.useFakeTimers(); fake();
    useGameStore.getState().placeOrder('c1', 'garage', lines, 1);
    vi.advanceTimersByTime(ORDER_TIMEOUT_MS - 100);
    expect(useGameStore.getState().orderPending).toBe(true);
    vi.advanceTimersByTime(100);
    expect(useGameStore.getState().orderPending).toBe(false);
  });
  it('the first order\'s timer never clears a later order', () => {
    vi.useFakeTimers(); fake();
    useGameStore.getState().placeOrder('c1', 'garage', lines, 1);
    vi.advanceTimersByTime(3000);
    useGameStore.setState({ orderPending: false }); // answered
    vi.advanceTimersByTime(2000);
    useGameStore.getState().placeOrder('c1', 'garage', lines, 1);
    vi.advanceTimersByTime(5000); // t = 10s: first timer's moment
    expect(useGameStore.getState().orderPending).toBe(true);
    vi.advanceTimersByTime(5000); // t = 15s
    expect(useGameStore.getState().orderPending).toBe(false);
  });
});

// socket.io keeps what is said without a connection and sends all of it on the next one, before the page has joined: hours of it, from a page left open
describe('what is told many times a minute', () => {
  afterEach(() => { useGameStore.setState({ socket: null, strip: null }); });
  it('is told only over a connection: the tank and the dyno have a newer value by the time there is one', () => {
    const sent: unknown[] = [], line = { connected: false, emit: (ev: string) => { sent.push(ev); } }, st = useGameStore.getState(), { tune } = carState(freshStrip(), 'c1');
    useGameStore.setState({ socket: line as never, strip: freshStrip() }); for (let i = 0; i < 100; i++) { st.consumeFuel('c1', 100 - i); st.setStripTune('c1', tune); }
    expect(sent).toEqual([]); expect(useGameStore.getState().strip!.cars.c1.tune).toEqual(tune); // (the page itself goes on)
    line.connected = true; st.consumeFuel('c1', 1); st.setStripTune('c1', tune); expect(sent).toEqual(['consume_fuel', 'strip_tune']);
  });
});

describe('what the server refuses or pays back, in the visitor\'s words', () => {
  it('a refusal is said by its code; one without, or with a code this page does not know, by its sentence, and a sentence it does not know as the server put it', () => {
    const d = { reason: 'That part does not fit an electric car.', code: 'part.notElectric' }; expect(deniedText(d, 'en')).toBe('Does not fit an electric car'); expect(deniedText(d, 'es')).toBe('No es compatible con un auto eléctrico');
    expect(deniedText({ reason: 'Not enough money' }, 'es')).toBe('No le alcanza el dinero'); expect(deniedText({ reason: 'New rule.', code: 'part.notHereYet' }, 'es')).toBe('New rule.');
    for (const junk of [undefined, null, {}, { reason: 5, code: 7 }, { code: 'part.notHereYet' }]) expect(deniedText(junk as never, 'en')).toBe('The Strip refused that.');
  });
  it('parts paid back are named with the amount', () => { expect(refundText(8800, 'en')).toBe('We refunded $8,800 for parts that do not fit an electric car.'); expect(refundText(8800, 'es')).toContain('$8,800'); for (const junk of [undefined, 0, -5, NaN, 'x']) expect(refundText(junk, 'en')).toBeNull(); });
});

describe('accountChanged', () => {
  it('tells a new account from a reconnect', () => {
    expect(accountChanged(null, undefined)).toBe(false);
    expect(accountChanged(null, { id: 'a' })).toBe(true);
    expect(accountChanged({ id: 'a' }, null)).toBe(true);
    expect(accountChanged({ id: 'a' }, { id: 'a' })).toBe(false);
    expect(accountChanged({ id: 'a' }, { id: 'b' })).toBe(true);
  });
});

describe('what the server can do, and how big a grid it allows', () => {
  const answer = (caps: unknown) => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => caps }));
  beforeEach(() => { vi.stubGlobal('window', { location: { port: '', hostname: 'localhost' } }); });
  afterEach(() => { vi.unstubAllGlobals(); useGameStore.setState({ caps: NO_CAPS }); });
  it('is four until the server says more, and four when it says nothing that is a number', async () => {
    expect(NO_CAPS.raceMax).toBe(4);
    for (const [said, kept] of [[16, 16], [8, 8], [undefined, 4], ['16', 4], [null, 4]] as const) { answer({ google: false, magic: false, raceMax: said }); await useGameStore.getState().loadCaps(); expect(useGameStore.getState().caps.raceMax, String(said)).toBe(kept); }
  });
  it('a server from before runs were settled by name, before practice cars, or before it answered a start, has not got the words for them', async () => {
    for (const [said, kept] of [[{ runs: true, practice: true, entries: true }, [true, true, true]], [{ runs: true, practice: true }, [true, true, false]], [{}, [false, false, false]]] as const) { answer({ google: false, magic: false, ...said }); await useGameStore.getState().loadCaps(); const { runs, practice, entries } = useGameStore.getState().caps; expect([runs, practice, entries]).toEqual(kept); }
  });
  it('stays as it was when the server cannot be asked', async () => {
    useGameStore.setState({ caps: { ...NO_CAPS, raceMax: 12 } }); vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    await useGameStore.getState().loadCaps(); expect(useGameStore.getState().caps.raceMax).toBe(12);
  });
});

describe('a challenge room', () => {
  const member = (id: string, state: string) => ({ id, name: id.toUpperCase(), slot: 0, state, time: null, score: 0, why: null });
  const view = (over: Record<string, unknown> = {}) => ({ code: 'K7M2QX', eventId: 'royal_drag', car: 'ronin', hostId: 'h', phase: 'open', raceNo: 0,
    members: [member('h', 'waiting'), member('p1', 'waiting')], goAt: null, closesAt: null, last: null, note: null, ...over }) as unknown as RoomView;
  /** a socket that records what is sent; the clock probes (race_time) are the store's own business */
  const stub = () => { const all: unknown[][] = []; return { emit: (...a: unknown[]) => { all.push(a); return true; }, sent: () => all.filter(a => a[0] !== 'race_time'), probes: () => all.filter(a => a[0] === 'race_time').length }; };
  beforeEach(() => { vi.useFakeTimers(); useGameStore.setState({ socket: null, playerId: 'p1', race: null, raceCode: null, raceDenied: null, raceNote: null, raceLeft: null }); });
  afterEach(() => { vi.useRealTimers(); useGameStore.setState({ socket: null, playerId: null, race: null, raceCode: null, raceDenied: null, raceNote: null, raceLeft: null }); remotes.clear(); });

  it('the room that arrives is kept, and is the room to come back to', () => {
    const s = stub(), h = raceHandlers(s);
    useGameStore.setState({ raceDenied: 'host' });
    h.race_room(view());
    expect(useGameStore.getState()).toMatchObject({ raceCode: 'K7M2QX', raceDenied: null, raceNote: null });
    expect(useGameStore.getState().race!.members).toHaveLength(2);
    for (const junk of [null, undefined, 'x', {}, { code: 7 }, { code: 'K7M2QX' }]) h.race_room(junk as never); // not a room: ignored
    expect(useGameStore.getState().race!.code).toBe('K7M2QX');
  });
  it('joins the room again on every init', () => {
    const s = stub(), h = raceHandlers(s);
    useGameStore.setState({ raceCode: 'K7M2QX', race: view(), raceNote: 'missed' });
    h.onInit(); // a reconnect: the server knows this socket from nothing
    expect(s.sent()).toEqual([['race_join', { code: 'K7M2QX' }]]);
    expect(useGameStore.getState()).toMatchObject({ race: null, raceNote: null, raceCode: 'K7M2QX' });
    const quiet = stub();
    useGameStore.setState({ raceCode: null });
    raceHandlers(quiet).onInit();
    expect(quiet.sent()).toEqual([]);
  });
  it('a sign-in that swaps this run for a saved one joins the room again; one that keeps the run changes nothing', () => {
    // the server takes the old run out of its room when a saved player replaces it (link_account), and sends no init
    const s = stub(), h = raceHandlers(s);
    useGameStore.setState({ raceCode: 'K7M2QX', race: view(), raceNote: 'missed' });
    h.onLinked({ replaced: false }); // a new account made from this run: still the same player, still in the room
    expect(s.sent()).toEqual([]);
    expect(useGameStore.getState().race!.code).toBe('K7M2QX');
    for (const junk of [null, undefined, {}, { replaced: 'yes' }]) h.onLinked(junk as never);
    expect(s.sent()).toEqual([]);
    h.onLinked({ replaced: true });
    expect(s.sent()).toEqual([['race_join', { code: 'K7M2QX' }]]);
    expect(useGameStore.getState()).toMatchObject({ race: null, raceNote: null, raceCode: 'K7M2QX' });
    const quiet = stub();
    useGameStore.setState({ raceCode: null });
    raceHandlers(quiet).onLinked({ replaced: true }); // in no room: nothing to come back to
    expect(quiet.sent()).toEqual([]);
  });
  it('a gone or full room, or a quick room that took this page out, is forgotten; other refusals keep the room', () => {
    const h = raceHandlers(stub());
    for (const why of ['gone', 'full', 'idle'] as const) {
      useGameStore.setState({ race: view(), raceCode: 'K7M2QX', raceNote: 'missed' });
      h.race_denied({ why });
      expect(useGameStore.getState()).toMatchObject({ race: null, raceCode: null, raceDenied: why, raceNote: null });
    }
    useGameStore.setState({ race: view(), raceCode: 'K7M2QX' });
    h.race_denied({ why: 'host' });
    expect(useGameStore.getState()).toMatchObject({ raceCode: 'K7M2QX', raceDenied: 'host' });
    expect(useGameStore.getState().race).not.toBeNull();
    for (const junk of [null, undefined, {}, { why: 7 }]) h.race_denied(junk as never); // a refusal with no reason is still a refusal
    expect(useGameStore.getState().raceDenied).toBe('state');
  });
  it('poses that come a tick at a time reach the same cars single ones would, never this page itself', () => {
    const h = raceHandlers(stub()), slotted = (id: string, slot: number) => ({ ...member(id, 'racing'), slot });
    h.race_room(view({ phase: 'racing', raceNo: 1, goAt: 5000, members: [slotted('h', 0), slotted('p1', 1), slotted('x', 3)] }));
    h.race_poses([[0, 10, 1, 2, 0.5, 30, 100, 0], [3, 12, 5, 6, 0, 0, 0, 0], [1, 9, 7, 7, 0, 0, 0, 0], [9, 9, 7, 7, 0, 0, 0, 0]]);
    expect([...remotes.keys()].sort()).toEqual(['h', 'x']); // place 1 is this page; nobody holds place 9
    for (const junk of [null, 'x', 42, {}]) h.race_poses(junk as never);
    useGameStore.setState({ race: null });
    h.race_poses([[0, 10, 1, 2, 0.5, 30, 100, 0]]); // out of the room: nothing
    expect(remotes.size).toBe(2);
  });
  it('missing a start is said once', () => {
    const h = raceHandlers(stub());
    h.race_room(view({ phase: 'loading', raceNo: 1, members: [member('h', 'loading'), member('p1', 'loading')] }));
    expect(useGameStore.getState().raceNote).toBeNull();
    h.race_room(view({ phase: 'racing', raceNo: 1, goAt: 5000, members: [member('h', 'racing'), member('x', 'racing'), member('p1', 'waiting')] }));
    expect(useGameStore.getState().raceNote).toBe('missed'); // the others went without this page
    h.race_room(view({ phase: 'open', raceNo: 1 }));
    expect(useGameStore.getState().raceNote).toBe('missed'); // still said while the waiting room is up
    h.race_room(view({ phase: 'loading', raceNo: 2, members: [member('h', 'loading'), member('p1', 'loading')] }));
    expect(useGameStore.getState().raceNote).toBeNull();
    // someone who was never in the race missed nothing
    h.race_room(view({ phase: 'racing', raceNo: 2, members: [member('h', 'racing'), member('x', 'racing'), member('p1', 'racing')] }));
    expect(useGameStore.getState().raceNote).toBeNull();
  });
  it('the clock is measured on entering a room and again at each start; the other racers are forgotten between races', () => {
    const s = stub(), h = raceHandlers(s);
    h.race_room(view()); vi.advanceTimersByTime(5000);
    expect(s.probes()).toBe(5);
    h.race_room(view({ members: [member('h', 'waiting'), member('p1', 'waiting'), member('x', 'waiting')] })); vi.advanceTimersByTime(5000);
    expect(s.probes()).toBe(5); // someone joined: nothing to measure
    h.race_pose(['x', 10, 1, 2, .5, 30, 100, 7]);
    expect(remotes.size).toBe(1);
    const racing = (state: 'loading' | 'racing') => ['h', 'p1', 'x'].map(id => member(id, state));
    h.race_room(view({ phase: 'loading', raceNo: 1, members: racing('loading') })); vi.advanceTimersByTime(5000);
    expect(s.probes()).toBe(10);
    expect(remotes.size).toBe(0);
    h.race_pose(['x', 10, 1, 2, .5, 30, 100, 7]);
    h.race_room(view({ phase: 'racing', raceNo: 1, goAt: 9000, members: racing('racing') })); vi.advanceTimersByTime(5000);
    expect(s.probes()).toBe(10);
    expect(remotes.size).toBe(1); // the same race: its poses stay
  });
  it('createRace, joinRace, setRace and startRace send what the server reads', () => {
    const s = stub();
    useGameStore.setState({ socket: s as never, raceDenied: 'pick' });
    const st = useGameStore.getState();
    st.createRace('royal_drag', 'ronin', 4); st.joinRace('K7M2QX'); st.setRace('harbour_gp', 'civet', 16); st.startRace();
    // the size always: without one the server gives its ceiling, and the owner may raise that (race.ts roomSizeFor)
    expect(s.sent()).toEqual([['race_create', { eventId: 'royal_drag', car: 'ronin', size: 4 }], ['race_join', { code: 'K7M2QX' }], ['race_set', { eventId: 'harbour_gp', car: 'civet', size: 16 }], ['race_start']]);
    expect(useGameStore.getState()).toMatchObject({ raceCode: 'K7M2QX', raceDenied: null });
  });
  it('quickRace sends the circuit the server reads, and clears a refusal', () => {
    const s = stub();
    useGameStore.setState({ socket: s as never, raceDenied: 'pick' });
    useGameStore.getState().quickRace('monaco');
    expect(s.sent()).toEqual([['race_quick', { track: 'monaco' }]]);
    expect(useGameStore.getState().raceDenied).toBeNull();
  });
  it('joinRace before the player is in only remembers the room: init joins it', () => {
    const s = stub();
    useGameStore.setState({ socket: s as never, playerId: null });
    useGameStore.getState().joinRace('K7M2QX');
    expect(s.sent()).toEqual([]);
    expect(useGameStore.getState().raceCode).toBe('K7M2QX');
  });
  it('after leaving, a view of that room already on its way does not pull the page back in; asking for it again does', () => {
    const s = stub(), h = raceHandlers(s);
    useGameStore.setState({ socket: s as never, race: view(), raceCode: 'K7M2QX' });
    useGameStore.getState().leaveRace();
    h.race_room(view({ phase: 'loading' })); // the server started the room as the page left it
    expect(useGameStore.getState()).toMatchObject({ race: null, raceCode: null });
    useGameStore.getState().joinRace('K7M2QX');
    h.race_room(view());
    expect(useGameStore.getState().race?.code).toBe('K7M2QX');
  });
  it('a page moved into another room follows it (the server merged its quick room into one whose race had ended)', () => {
    const h = raceHandlers(stub());
    useGameStore.setState({ race: view(), raceCode: 'K7M2QX' });
    h.race_room(view({ code: 'B8N3RY', quick: true }));
    expect(useGameStore.getState().raceCode).toBe('B8N3RY');
    expect(useGameStore.getState().race?.code).toBe('B8N3RY');
  });
  it('leaveRace emits and forgets', () => {
    const s = stub();
    useGameStore.setState({ socket: s as never, race: view(), raceCode: 'K7M2QX', raceDenied: 'host', raceNote: 'missed' });
    raceHandlers(s).race_pose(['x', 10, 1, 2, .5, 30, 100, 7]);
    useGameStore.getState().leaveRace();
    expect(s.sent()).toEqual([['race_leave']]);
    expect(useGameStore.getState()).toMatchObject({ race: null, raceCode: null, raceDenied: null, raceNote: null });
    expect(remotes.size).toBe(0);
  });
});
