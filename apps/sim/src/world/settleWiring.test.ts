// One result for one run, end to end: what the real server does with a result that is sent twice, that arrives on another
// connection, that belongs to another run, that the disk refuses, or that was driven while the server was down; and how a race
// between people is settled by what was seen of it. The rules by themselves are in settle.test.ts, outbox.test.ts,
// runCheck.test.ts and race.test.ts. Everything here waits out real seconds (a run is paid no sooner than it can be driven),
// so the cases run side by side.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { signMagic } from './accounts';
import { OUTRUN_MIN_MS, eventDistance, raceFloor } from './payout';
import { EVENTS } from './data';
import { APP, next, people, startServer, type Person, type Server } from './serverKit';
import { TRACKS, routeFor } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { routePoint } from './strip/routes';

const SECRET = randomBytes(24).toString('hex'), ENV = { MAGIC_SECRET: SECRET, RESEND_API_KEY: 'none', MAGIC_FROM: 'none', RESEND_API_URL: 'http://127.0.0.1:9/' };
const EVENT = 'royal_drag', ev = EVENTS.find(e => e.id === EVENT)!, TIME = 8.5;
beforeAll(() => { setTrackDir(path.join(APP, 'public', 'strip', 'tracks')); for (const t of TRACKS) readTrackSync(t.id); });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let runs = 0; const newKey = () => 'wiring-run-' + String(++runs).padStart(8, '0');
/** `msg`, and the server's answer to it. */
const ask = (p: Person, event: string, msg: object, ms = 20_000) => new Promise<any>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('no answer to ' + event)), ms); p.s.emit(event, msg, (a: unknown) => { clearTimeout(timer); resolve(a); });
});
const result = (key: string | undefined, over: object = {}) => ({ eventId: EVENT, pos: 1, time: TIME, score: 0, failed: false, ...(key ? { key } : {}), ...over });
const rent = async (p: Person) => { const has = next<any>(p.s, 'update', u => u.players[p.id]?.inventory?.some((c: any) => c.rental)); p.s.emit('rent_car', { key: 'ronin' }); return (await has).players[p.id].inventory.find((c: any) => c.rental).id as string; };
/** Off the line in a rented car; the run may be paid once `drive` has passed (the countdown and the least time it takes). */
const enter = async (p: Person, key?: string) => { const carId = await rent(p); p.s.emit('sync_car_pos', { carId, district: 'strip' }); p.s.emit('enter_event', { eventId: EVENT, ...(key ? { key } : {}) }); };
const drive = () => sleep((3 + raceFloor(ev)) * 1000 + 400);
/** As soon as `f` holds, 15 s at the most: a busy machine takes its time, and what is asked for then says what is wrong. */
const until = async (f: () => boolean, ms = 15_000) => { const holds = () => { try { return f(); } catch { return false; } }; for (const end = Date.now() + ms; !holds() && Date.now() < end;) await sleep(25); }; // (an account that is not on the disk yet has nothing to read)
/** The disk refuses from now on: a folder stands where the new file is written (as soon as the server has none there). */
const block = async (at: string) => { await until(() => { try { mkdirSync(at); return true; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; return false; } }); };
/** What one account has on the server's disk. */
const onDisk = (server: Server, id: string) => { const a = JSON.parse(readFileSync(path.join(server.dir, 'data', 'gameState.json'), 'utf8')).accounts[id]; return { money: a.player.money as number, wins: (a.player.strip?.wins?.[EVENT] ?? 0) as number, runs: (a.runs ?? []).length as number, open: (a.openRun?.key ?? null) as string | null }; };

/** The people of one server, and accounts to sign in with. */
function lot(server: () => Server) {
  const all = people(() => server().url);
  const signIn = async (p: Person, email: string) => { const linked = next<any>(p.s, 'account_linked'); p.s.emit('link_account', { magic: signMagic(email, Date.now(), SECRET) }); const l = await linked; return { account: l.account.id as string, session: l.session as string }; };
  const member = async (name: string) => { const p = await all.guest(name); return { p, ...await signIn(p, name.toLowerCase() + '@example.invalid') }; };
  return { ...all, signIn, member, again: (session: string) => all.joinAs({ mode: 'session', session }) };
}

describe.concurrent('a run is settled once', () => {
  let server: Server; const r = lot(() => server), mailer = createServer((_, answer) => { answer.end('{}'); }); // (takes every mail and sends none)
  beforeAll(async () => { await new Promise<void>(up => { mailer.listen(0, '127.0.0.1', up); }); server = await startServer({ ...ENV, RESEND_API_URL: `http://127.0.0.1:${(mailer.address() as AddressInfo).port}/` }); }, 70_000);
  afterAll(async () => { r.closeAll(); await server?.stop(); mailer.close(); });

  it('three copies of a result pay once, and each copy is told what the run paid', async () => {
    const { p, account } = await r.member('Copies'), key = newKey(); let cards = 0; p.s.on('event_result', () => { cards++; });
    await enter(p, key); await drive(); const before = onDisk(server, account);
    const [a, b, c] = await Promise.all([ask(p, 'finish_event', result(key)), ask(p, 'finish_event', result(key)), ask(p, 'finish_event', result(key, { time: 8.1 }))]);
    expect(a).toMatchObject({ ok: true, saved: true }); expect(a.again).toBeUndefined(); expect(a.reward.cash).toBeGreaterThan(0);
    for (const x of [b, c]) expect(x).toEqual({ ok: true, again: true, saved: true, reward: a.reward });
    expect(cards).toBe(1); expect(onDisk(server, account)).toEqual({ money: before.money + a.reward.cash, wins: 1, runs: 1, open: null });
  }, 60_000);

  it('a connection that drops at the line: the result is paid on the next one, and only once', async () => {
    const { p, account, session } = await r.member('Dropped'), key = newKey();
    await enter(p, key); await drive(); p.s.close(); await sleep(300); const before = onDisk(server, account); expect(before.open).toBe(key);
    const q = await r.again(session), a = await ask(q, 'finish_event', result(key)); expect(a).toMatchObject({ ok: true, saved: true }); expect(a.reward.cash).toBeGreaterThan(0);
    expect(await ask(q, 'finish_event', result(key))).toEqual({ ok: true, again: true, saved: true, reward: a.reward });
    expect(onDisk(server, account)).toEqual({ money: before.money + a.reward.cash, wins: 1, runs: 1, open: null });
  }, 60_000);

  it("another run's result is refused, and the run in hand is still paid", async () => {
    const { p, account } = await r.member('Mixed'), key = newKey();
    await enter(p, key); await drive();
    expect(await ask(p, 'finish_event', result(newKey()))).toEqual({ ok: false, why: 'no live entry' });
    expect(await ask(p, 'finish_event', result(key))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null });
  }, 60_000);

  it('a guest who signs in during the second race keeps both: the first is not paid again, the second is paid though the connection dropped', async () => {
    const p = await r.guest('Signs in'), one = newKey(), two = newKey();
    await enter(p, one); await drive(); const first = await ask(p, 'finish_event', result(one)); expect(first).toMatchObject({ ok: true, saved: true });
    await enter(p, two); await sleep(200); const { account, session } = await r.signIn(p, 'later@example.invalid');
    await drive(); p.s.close(); await sleep(300);
    const q = await r.again(session); expect(await ask(q, 'finish_event', result(one))).toEqual({ ok: true, again: true, saved: true, reward: first.reward });
    expect(await ask(q, 'finish_event', result(two))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 2, runs: 2, open: null });
  }, 90_000);

  it('a guest in another page has nothing of it: a run that went with the first is refused, and says so', async () => {
    const p = await r.joinAs({ mode: 'guest', name: 'Lost', page: newKey() }), key = newKey(); await enter(p, key); await drive(); p.s.close(); await sleep(300);
    for (const q of [await r.guest('Lost'), await r.joinAs({ mode: 'guest', name: 'Lost', page: newKey() })]) { expect(q.init.state.players[q.id]).toMatchObject({ money: 500, inventory: [] }); expect(await ask(q, 'finish_event', result(key))).toEqual({ ok: false, why: 'no live entry' }); }
  }, 60_000);

  it('a connection that drops in the middle of a race: the same page is back in it, a guest as well as an account, and is paid once', async () => {
    const page = newKey(), acct = newKey(), key = newKey(), two = newKey();
    const p = await r.joinAs({ mode: 'guest', name: 'Mid race', page }), m = await r.joinAs({ mode: 'guest', name: 'Member', page: acct }), { account, session } = await r.signIn(m, 'member-mid@example.invalid');
    await Promise.all([enter(p, key), enter(m, two)]); await sleep(400); p.s.close(); m.s.close(); await sleep(400);
    const q = await r.joinAs({ mode: 'guest', name: 'Mid race', page }), n = await r.joinAs({ mode: 'session', session, page: acct });
    for (const [was, now] of [[p, q], [m, n]] as const) {
      const mine = now.init.state.players[now.id]; expect(mine.money).toBe(0); expect(mine.inventory.map((c: any) => [c.rental, c.model, c.ownerId])).toEqual([[true, 'GT', now.id]]); expect(now.id).not.toBe(was.id);
    }
    await drive(); const back = next<any>(q.s, 'update', u => !u.players[q.id].inventory.length);
    const paid = await ask(q, 'finish_event', result(key)); expect(paid).toMatchObject({ ok: true, saved: true }); expect(paid.reward.cash).toBeGreaterThan(0);
    expect((await back).players[q.id].money).toBe(paid.reward.cash); expect(await ask(q, 'finish_event', result(key))).toMatchObject({ ok: true, again: true, reward: paid.reward });
    expect(await ask(n, 'finish_event', result(two))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null });
  }, 90_000);

  it('a phone puts the game to sleep while its driver opens the mail: what they drove is in the account their link makes, and the page that wakes up says where it went', async () => {
    const page = newKey(), key = newKey(), email = 'asleep@example.invalid', p = await r.joinAs({ mode: 'guest', name: 'Asleep', page });
    await enter(p, key); await drive(); const first = await ask(p, 'finish_event', result(key)); expect(first).toMatchObject({ ok: true }); await rent(p);
    const sent = next(p.s, 'link_sent'); p.s.emit('request_link', { email }); await sent; p.s.close(); await sleep(300);
    const mail = await r.joinAs({ mode: 'guest', name: 'Mail', page: newKey() }), { account, session } = await r.signIn(mail, email); await sleep(300);
    expect(onDisk(server, account)).toEqual({ money: first.reward.cash, wins: 1, runs: 1, open: null }); // the rental nobody raced went back for its price
    expect(await ask(mail, 'finish_event', result(key))).toMatchObject({ ok: true, again: true, reward: first.reward });
    const woken = await r.joinAs({ mode: 'guest', name: 'Asleep', page }); expect(woken.init.moved).toBe(true); expect(woken.init.state.players[woken.id]).toMatchObject({ guest: true, money: 500, inventory: [] });
    woken.s.close(); await sleep(200); expect((await r.joinAs({ mode: 'guest', name: 'Asleep', page })).init.moved).toBeUndefined(); // said once
    mail.s.close(); await sleep(200); expect((await r.again(session)).init.account.id).toBe(account);
  }, 90_000);

  it('the page that asked for a link is found again after its connection dropped and came back', async () => {
    const page = newKey(), email = 'back-again@example.invalid', p = await r.joinAs({ mode: 'guest', name: 'Dropped once', page });
    const sent = next(p.s, 'link_sent'); p.s.emit('request_link', { email }); await sent; p.s.close(); await sleep(300);
    const q = await r.joinAs({ mode: 'guest', name: 'Dropped once', page }), mail = await r.joinAs({ mode: 'guest', name: 'Mail', page: newKey() }), magic = signMagic(email, Date.now(), SECRET);
    const choice = next<any>(mail.s, 'link_choice'); mail.s.emit('link_account', { magic }); expect(await choice).toEqual({ email, requester: true });
    const linked = next<any>(q.s, 'account_linked'); mail.s.emit('link_account', { magic, target: 'requester' }); expect(typeof (await linked).session).toBe('string');
  }, 60_000);

  it('a rental nobody raced goes back for its price when its driver comes in as another page, once; one that was entered does not', async () => {
    const page = (session: string) => r.joinAs({ mode: 'session', session, page: newKey() }), mine = (q: Person) => q.init.state.players[q.id];
    const p = await r.joinAs({ mode: 'guest', name: 'Left', page: newKey() }), { account, session } = await r.signIn(p, 'left@example.invalid'); await rent(p); p.s.close(); await sleep(300); expect(onDisk(server, account).money).toBe(0);
    const back = await page(session); expect(mine(back)).toMatchObject({ money: 500, inventory: [] }); back.s.close(); await sleep(300);
    const third = await page(session); expect(mine(third)).toMatchObject({ money: 500, inventory: [] }); await enter(third, newKey()); await sleep(200); third.s.close(); await sleep(300);
    expect(mine(await page(session))).toMatchObject({ money: 0, inventory: [] });
  }, 60_000);

  it('a page whose old connection is not noticed to be gone takes its place, and nothing is there twice', async () => {
    const page = newKey(), key = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Twice', page }); await enter(p, key); await sleep(300);
    const gone = new Promise(res => p.s.once('disconnect', res)), q = await r.joinAs({ mode: 'guest', name: 'Twice', page }); await gone;
    expect(q.init.state.players[q.id].inventory).toHaveLength(1); expect(q.init.state.players[p.id]).toBeUndefined();
    q.s.close(); await sleep(300); const last = await r.joinAs({ mode: 'guest', name: 'Twice', page }); expect(last.init.state.players[last.id].inventory).toHaveLength(1);
    // a quit gives the rental back for good: nothing of it is left to come back to
    const none = next<any>(last.s, 'update', u => !u.players[last.id].inventory.length); last.s.emit('quit_event', { eventId: EVENT }); await none; last.s.close(); await sleep(300);
    const again = await r.joinAs({ mode: 'guest', name: 'Twice', page }); expect(again.init.state.players[again.id]).toMatchObject({ money: 0, inventory: [] });
  }, 60_000);

  it('a line that stood still while the race was driven: its entry and its result come together, which is too early but not refused for good', async () => {
    const { p, account } = await r.member('Stalled'), key = newKey(); let said = ''; p.s.on('strip_denied', (d: any) => { said = d.reason; });
    await enter(p, key); for (let i = 0; i < 2; i++) expect(await ask(p, 'finish_event', result(key))).toEqual({ ok: false, why: 'too early' }); await until(() => onDisk(server, account).open === key); expect(onDisk(server, account)).toMatchObject({ wins: 0, runs: 0, open: key });
    await drive(); expect(await ask(p, 'finish_event', result(key))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null }); expect(said).toBe('');
  }, 60_000);

  it('a page from before the keys is paid as before', async () => {
    const p = await r.guest('Old page'); await enter(p); await drive(); const paid = next<any>(p.s, 'event_result'); p.s.emit('finish_event', result(undefined)); expect((await paid).cash).toBeGreaterThan(0);
  }, 60_000);

  it('the prize is the one of the car that was entered, whatever the page says at the line', async () => {
    // (a rental is stock: no style, no bonus; the entry holds its style, so a page cannot add one afterwards)
    const p = await r.guest('Styled'), key = newKey(); await enter(p, key); await drive();
    expect((await ask(p, 'finish_event', result(key, { style: 100, carId: 'somebody-elses' }))).reward.cash).toBe(ev.prize);
  }, 60_000);
});

describe.concurrent('a server that stops, or whose disk refuses', () => {
  let server: Server; const r = lot(() => server), blocked = () => path.join(server.dir, 'data', 'gameState.json.tmp');
  beforeAll(async () => { server = await startServer(ENV); }, 70_000);
  afterAll(async () => { r.closeAll(); await server?.stop(); });

  it('says when a result is on the disk, and pays after a restart what it had not saved, or never heard of, once', async () => {
    const [refused, unsaved, midRun] = [await r.member('Refused'), await r.member('Unsaved'), await r.member('MidRun')], keys = [newKey(), newKey(), newKey()], g = await r.guest('Unsavable'), gKey = newKey();
    await Promise.all([enter(refused.p, keys[0]), enter(unsaved.p, keys[1]), enter(midRun.p, keys[2]), enter(g, gKey)]); await drive(); expect(await ask(g, 'finish_event', result(gKey))).toMatchObject({ ok: true, saved: true });
    const was = onDisk(server, unsaved.account).money;
    // the disk refuses (a folder where the new file is written): paid, and said to be unsaved; asked again once it works, it is safe
    await block(blocked()); const a = await ask(refused.p, 'finish_event', result(keys[0])); expect(a).toMatchObject({ ok: true, saved: false }); expect(onDisk(server, refused.account)).toMatchObject({ wins: 0, runs: 0, open: keys[0] });
    rmSync(blocked(), { recursive: true }); expect(await ask(refused.p, 'finish_event', result(keys[0]))).toEqual({ ok: true, again: true, saved: true, reward: a.reward }); expect(onDisk(server, refused.account)).toMatchObject({ wins: 1, runs: 1, open: null });
    // it refuses again, and the server stops before it could save: the prize and the record of it are gone together
    await block(blocked()); for (const [who, key] of [[refused.p, keys[0]], [g, gKey]] as const) expect(await ask(who, 'finish_event', result(key))).toMatchObject({ ok: true, again: true, saved: true }); // (a repeat of what is on the disk already, or of a guest's, which is in no save, writes nothing)
    expect(await ask(unsaved.p, 'finish_event', result(keys[1]))).toMatchObject({ ok: true, saved: false }); await server.kill();
    rmSync(blocked(), { recursive: true }); expect(onDisk(server, unsaved.account)).toMatchObject({ money: was, wins: 0, runs: 0, open: keys[1] }); expect(onDisk(server, midRun.account)).toMatchObject({ wins: 0, open: keys[2] });
    server = await startServer(ENV, server.dir);
    for (const [who, key] of [[unsaved, keys[1]], [midRun, keys[2]]] as const) {
      const q = await r.again(who.session), paid = await ask(q, 'finish_event', result(key)); expect(paid).toMatchObject({ ok: true, saved: true }); expect(paid.again).toBeUndefined();
      expect(await ask(q, 'finish_event', result(key))).toEqual({ ok: true, again: true, saved: true, reward: paid.reward }); expect(onDisk(server, who.account)).toMatchObject({ wins: 1, runs: 1, open: null });
    }
    expect(onDisk(server, refused.account)).toMatchObject({ wins: 1, runs: 1 }); // and nobody else's was touched

    // a server that starts anew in the middle of a race (an update): the page that was in it goes on, in the same car
    const page = newKey(), key = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Through it', page }), { account, session } = await r.signIn(p, 'through@example.invalid');
    await enter(p, key); await sleep(600); await server.kill(); server = await startServer(ENV, server.dir);
    const q = await r.joinAs({ mode: 'session', session, page }), mine = q.init.state.players[q.id]; expect(mine.inventory.map((c: any) => [c.rental, c.model, c.ownerId])).toEqual([[true, 'GT', q.id]]);
    await drive(); const back = next<any>(q.s, 'update', u => !u.players[q.id].inventory.length), paid = await ask(q, 'finish_event', result(key)); expect(paid).toMatchObject({ ok: true, saved: true }); await back;
    expect(onDisk(server, account)).toMatchObject({ money: paid.reward.cash, wins: 1, runs: 1, open: null });
  }, 200_000);
});

// What the page says of a race besides its result: that it begins, that it is quit, and that an outrun begins. Any of them can be lost with the line, or come twice.
describe.concurrent('an entry is answered, said again, and set aside for the next', () => {
  let server: Server; const r = lot(() => server);
  beforeAll(async () => { server = await startServer(ENV); }, 70_000);
  afterAll(async () => { r.closeAll(); await server?.stop(); });
  const entry = (key?: string, eventId = EVENT) => ({ eventId, ...(key ? { key } : {}) }), page = (session: string, key: string) => r.joinAs({ mode: 'session', session, page: key });
  const mine = (q: Person) => q.init.state.players[q.id], inCar = async (p: Person) => { const carId = await rent(p); p.s.emit('sync_car_pos', { carId, district: 'strip' }); return carId; };

  it('is one race however often it is said: its clock and its car stay as they were', async () => {
    const { p, account } = await r.member('Says it twice'), key = newKey(), t0 = Date.now(); await inCar(p); expect(await ask(p, 'enter_event', entry(key))).toEqual({ ok: true }); expect(onDisk(server, account).open).toBe(key);
    await sleep(6000); expect(await ask(p, 'enter_event', entry(key))).toEqual({ ok: true }); await sleep(t0 + (3 + raceFloor(ev)) * 1000 + 900 - Date.now());
    expect(await ask(p, 'finish_event', result(key))).toMatchObject({ ok: true, saved: true }); expect(await ask(p, 'enter_event', entry(key))).toEqual({ ok: true }); // (settled already: it is not begun again)
    expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null });
  }, 60_000);

  it('heard for the first time on the next connection is a race all the same, paid when its time has passed on this clock', async () => {
    const at = newKey(), key = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Unheard', page: at }), carId = await rent(p); p.s.close(); await sleep(300); // (which car it is in and the entry went with the line: the page says both again)
    const q = await r.joinAs({ mode: 'guest', name: 'Unheard', page: at }); q.s.emit('sync_car_pos', { carId, district: 'strip' }); expect(await ask(q, 'enter_event', entry(key))).toEqual({ ok: true }); expect(await ask(q, 'finish_event', result(key))).toEqual({ ok: false, why: 'too early' });
    await drive(); expect(await ask(q, 'finish_event', result(key))).toMatchObject({ ok: true, saved: true });
  }, 60_000);

  it('refused in words is answered too', async () => {
    const p = await r.guest('No car'); let said = ''; p.s.on('strip_denied', (d: any) => { said = d.reason; }); expect(await ask(p, 'enter_event', entry(newKey()))).toEqual({ ok: false }); expect(said).toBe('Rent a car to race for a prize.');
    await inCar(p); expect(await ask(p, 'enter_event', entry(newKey(), 'no-such-event'))).toEqual({ ok: false });
  }, 60_000);

  it('a race driven to its end on the PC is paid there though the next was begun on the phone since, and that one is paid too', async () => {
    const [pc, phone, one, two] = [newKey(), newKey(), newKey(), newKey()], p = await r.joinAs({ mode: 'guest', name: 'Two devices', page: pc }), { account, session } = await r.signIn(p, 'two-devices@example.invalid');
    await enter(p, one); await drive(); p.s.close(); await sleep(300); // over the line with the connection gone
    const q = await page(session, phone); q.s.emit('claim_allowance'); await sleep(200); await enter(q, two); await sleep(300); expect(onDisk(server, account).open).toBe(two);
    const back = await page(session, pc), first = await ask(back, 'finish_event', result(one)); expect(first).toMatchObject({ ok: true, saved: true }); expect(first.reward.cash).toBeGreaterThan(0); expect(first.again).toBeUndefined();
    expect(await ask(back, 'finish_event', result(one))).toEqual({ ok: true, again: true, saved: true, reward: first.reward }); expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: two });
    await drive(); const there = await page(session, phone); expect(await ask(there, 'finish_event', result(two))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 2, runs: 2, open: null });
  }, 90_000);

  it('of two results that are owed the second waits for the pause between two prizes, and is paid; a guest keeps both over a lost connection and into an account', async () => {
    const at = newKey(), one = newKey(), two = newKey(), three = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Owed two', page: at }), carId = await inCar(p);
    await ask(p, 'enter_event', entry(one)); await drive(); await ask(p, 'enter_event', entry(two)); await drive(); p.s.close(); await sleep(300);
    const q = await r.joinAs({ mode: 'guest', name: 'Owed two', page: at }); expect(mine(q).inventory.map((c: any) => c.id)).toEqual([carId]);
    expect(await ask(q, 'finish_event', result(two))).toMatchObject({ ok: true, saved: true }); expect(await ask(q, 'finish_event', result(one))).toEqual({ ok: false, why: 'too early' });
    await inCar(q).catch(() => undefined); const { account } = await r.signIn(q, 'owed-two@example.invalid'); expect(await ask(q, 'finish_event', result(one))).toEqual({ ok: false, why: 'too early' });
    await sleep(10_200); expect(await ask(q, 'finish_event', result(one))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, account)).toMatchObject({ wins: 2, runs: 2, open: null });
    expect(await ask(q, 'finish_event', result(three))).toEqual({ ok: false, why: 'no live entry' });
  }, 90_000);

  it('races opened all at once are one prize: each had only the time until the next', async () => {
    const { p, account } = await r.member('Opens five'), keys = [newKey(), newKey(), newKey(), newKey(), newKey()]; await inCar(p); for (const k of keys) await ask(p, 'enter_event', entry(k)); await drive();
    for (const k of keys.slice(0, 4)) expect(await ask(p, 'finish_event', result(k))).toEqual({ ok: false, why: 'no live entry' });
    expect(await ask(p, 'finish_event', result(keys[4]))).toMatchObject({ ok: true, saved: true }); await sleep(10_200); for (const k of keys.slice(0, 4)) expect(await ask(p, 'finish_event', result(k))).toEqual({ ok: false, why: 'no live entry' });
    expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null });
  }, 60_000);

  it('a quit that comes on the next connection closes its own race and no other', async () => {
    const at = newKey(), one = newKey(), two = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Quits', page: at }), { account, session } = await r.signIn(p, 'quits@example.invalid'); await inCar(p); await ask(p, 'enter_event', entry(one)); p.s.close(); await sleep(300);
    const q = await page(session, at); expect(mine(q).inventory).toHaveLength(1); expect(await ask(q, 'quit_event', entry(newKey()))).toEqual({ ok: true }); expect(onDisk(server, account).open).toBe(one); // (a race this server never heard of)
    const none = next<any>(q.s, 'update', u => !u.players[q.id].inventory.length); expect(await ask(q, 'quit_event', entry(one))).toEqual({ ok: true }); await none; expect(onDisk(server, account)).toMatchObject({ money: 0, open: null });
    q.s.emit('claim_allowance'); await sleep(200); await inCar(q); await ask(q, 'enter_event', entry(two)); expect(await ask(q, 'quit_event', entry(one))).toEqual({ ok: true }); await drive(); // the same word again, late: the next race is not touched by it
    expect(await ask(q, 'finish_event', result(two))).toMatchObject({ ok: true, saved: true }); expect(await ask(q, 'finish_event', result(one))).toEqual({ ok: false, why: 'no live entry' }); expect(onDisk(server, account)).toMatchObject({ wins: 1, runs: 1, open: null });
  }, 60_000);

  it("the prize of an outrun that went with the line is paid on the next connection, once however often it is asked for", async () => {
    const at = newKey(), p = await r.joinAs({ mode: 'guest', name: 'Outran', page: at }), { account, session } = await r.signIn(p, 'outran@example.invalid'), key = newKey(); await inCar(p); await sleep(OUTRUN_MIN_MS + 500); p.s.close(); await sleep(300);
    const before = onDisk(server, account).money, q = await page(session, at), card = next<any>(q.s, 'event_result'); expect(await ask(q, 'finish_outrun', { won: true, key })).toEqual({ ok: true }); const { cash } = await card; expect(cash).toBeGreaterThan(0); expect(onDisk(server, account).money).toBe(before + cash);
    let more = 0; q.s.on('event_result', () => { more++; }); expect(await ask(q, 'finish_outrun', { won: true, key })).toEqual({ ok: true }); q.s.close(); await sleep(300); const z = await page(session, at); expect(await ask(z, 'finish_outrun', { won: true, key })).toEqual({ ok: true });
    expect([more, onDisk(server, account).money]).toEqual([0, before + cash]); expect(await ask(z, 'finish_outrun', { won: true, key: newKey() })).toEqual({ ok: false }); // (another one, and the car is back: nothing to ask for)
  }, 60_000);

  it('a rental in which an outrun was begun is raced: loading the page again gives nothing back for it', async () => {
    const p = await r.joinAs({ mode: 'guest', name: 'Outruns', page: newKey() }), { session } = await r.signIn(p, 'outruns@example.invalid'); let said = 0; p.s.on('strip_denied', () => { said++; }); await inCar(p); p.s.emit('enter_event', { eventId: 'outrun' }); await sleep(300); p.s.close(); await sleep(300);
    expect(said).toBe(0); expect(mine(await page(session, newKey()))).toMatchObject({ money: 0, inventory: [] });
    // and one that the same page came back to in between, or that was entered in a race and begun again
    const at = newKey(), q = await r.joinAs({ mode: 'guest', name: 'Outruns too', page: at }), too = await r.signIn(q, 'outruns-too@example.invalid'); await inCar(q); q.s.emit('enter_event', { eventId: 'outrun' }); await sleep(200); q.s.close(); await sleep(300);
    const back = await page(too.session, at); expect(mine(back).inventory).toHaveLength(1); back.s.close(); await sleep(300); expect(mine(await page(too.session, newKey()))).toMatchObject({ money: 0, inventory: [] });
    const at3 = newKey(), s3 = await r.joinAs({ mode: 'guest', name: 'Again', page: at3 }), again = await r.signIn(s3, 'begun-again@example.invalid'), key = newKey(); await inCar(s3); await ask(s3, 'enter_event', entry(key)); await ask(s3, 'quit_event', { ...entry(key), restart: true }); s3.s.close(); await sleep(300);
    expect(mine(await page(again.session, newKey()))).toMatchObject({ money: 0, inventory: [] });
  }, 60_000);
});

describe('what is on the disk when the server starts again', () => {
  let server: Server; const r = lot(() => server); beforeAll(async () => { server = await startServer(ENV); }, 70_000); afterAll(async () => { r.closeAll(); await server?.stop(); });
  const file = () => path.join(server.dir, 'data', 'gameState.json'), doctor = (f: (accounts: any) => void) => { const s = JSON.parse(readFileSync(file(), 'utf8')); f(s.accounts); writeFileSync(file(), JSON.stringify(s)); };
  const page = (session: string, key: string) => r.joinAs({ mode: 'session', session, page: key }), mine = (q: Person) => q.init.state.players[q.id];

  it('a rental that went back stays back, a race set aside is still paid, and what is too old to be asked for is gone', async () => {
    const make = async (name: string) => { const at = newKey(), p = await r.joinAs({ mode: 'guest', name, page: at }), a = await r.signIn(p, name.toLowerCase().replace(/ /g, '-') + '@example.invalid'); return { ...a, p, at }; };
    const [quits, refused, lost, aside, old, practises] = [await make('Quits it'), await make('Refused it'), await make('Lost it'), await make('Set aside'), await make('Old race'), await make('Old practice')], one = newKey(), two = newKey(), key = newKey();
    // a rental goes back by a quit, by a result that is refused, and by an outrun that is lost: each is on the disk at once
    const gone = (x: { p: Person }) => next<any>(x.p.s, 'update', u => !u.players[x.p.id].inventory.length);
    for (const x of [quits, refused, lost]) await enter(x.p, x === lost ? undefined : newKey()); lost.p.s.emit('quit_event', { eventId: EVENT, restart: true }); await sleep(300);
    const all = [quits, refused, lost].map(gone); quits.p.s.emit('quit_event', { eventId: EVENT }); refused.p.s.emit('finish_event', result(undefined, { time: 2 })); lost.p.s.emit('finish_outrun', { won: false }); await Promise.all(all); await sleep(300);
    for (const x of [quits, refused, lost]) { const a = JSON.parse(readFileSync(file(), 'utf8')).accounts[x.account]; expect(a.player.money).toBe(0); expect(a.visit?.car).toBeUndefined(); expect(a.openRun).toBeUndefined(); }
    // a race driven to its end and replaced by the next; and one closed with its page long ago
    await enter(aside.p, one); await enter(old.p, key); await enter(practises.p, newKey()); await drive(); aside.p.s.emit('enter_event', { eventId: EVENT, key: two }); old.p.s.close(); practises.p.s.close(); await sleep(500); await server.kill();
    const LONG = 46 * 60_000; doctor(accounts => { for (const x of [old, practises]) { const a = accounts[x.account]; a.openRun.startedAt -= LONG; a.visit.at -= LONG; a.player.money = 2000; a.runs = [{ key: newKey(), ev: EVENT, at: Date.now() - LONG, outcome: 'finished', pos: 1, time: 9, score: 0, rules: '', cash: 1, octane: 0, rep: 0, stamps: [] }]; } });
    server = await startServer(ENV, server.dir);
    for (const [x, key] of [[quits, quits.at], [refused, newKey()], [lost, newKey()]] as const) expect(mine(await page(x.session, key))).toMatchObject({ money: 0, inventory: [] });
    const q = await page(aside.session, aside.at); expect(await ask(q, 'finish_event', result(one))).toMatchObject({ ok: true, saved: true }); expect(onDisk(server, aside.account)).toMatchObject({ wins: 1, runs: 1, open: two });
    // a rental nobody has raced, or a practice car, and a connection that drops for a moment: an old race in another car takes neither away
    const at = newKey(), p = await page(old.session, at); expect(mine(p)).toMatchObject({ money: 2000, inventory: [] }); expect(onDisk(server, old.account)).toMatchObject({ runs: 0 }); const carId = await rent(p); await sleep(200); p.s.close(); await sleep(300);
    const back = await page(old.session, at); expect(mine(back)).toMatchObject({ money: 1500 }); expect(mine(back).inventory.map((c: any) => c.id)).toEqual([carId]); await sleep(300); expect(onDisk(server, old.account).open).toBeNull();
    const at2 = newKey(), d = await page(practises.session, at2), has = next<any>(d.s, 'update', u => u.players[d.id]?.inventory?.some((c: any) => c.practice)); d.s.emit('practice_car', { key: 'ronin' }); await has; await sleep(200); d.s.close(); await sleep(300);
    const e = await page(practises.session, at2); expect(mine(e).inventory.map((c: any) => c.practice)).toEqual([true]);
    const handed = gone({ p: e }); e.s.emit('practice_return', {}); await handed; await sleep(300); expect(JSON.parse(readFileSync(file(), 'utf8')).accounts[practises.account].visit?.car).toBeUndefined(); // a practice car handed back stays back too
  }, 200_000);
});

describe.concurrent('a race between people is settled by what was seen of it', () => {
  let server: Server; const r = lot(() => server);
  beforeAll(async () => { server = await startServer(ENV); }, 70_000);
  afterAll(async () => { r.closeAll(); await server?.stop(); });

  it('the first at the line wins though their word comes late, one who is cut off there is home, and no race is claimed twice or by a word on another', async () => {
    const [ana, bo, cy] = [await r.guest('Ana'), await r.guest('Bo'), await r.guest('Cy')], T = raceFloor(ev) + 1.1;
    for (const p of [ana, bo, cy]) p.s.on('race_room', (v: any) => { const me = v.members.find((m: any) => m.id === p.id); if (v.phase === 'loading' && me?.state === 'loading') p.s.emit('race_ready', { batch: true }); });
    const made = r.roomSeen(ana.s); ana.s.emit('race_create', { eventId: EVENT, car: 'ronin', size: 4 }); const { code } = await made;
    for (const p of [bo, cy]) { const joined = r.roomSeen(p.s, v => v.members.some(m => m.id === p.id)); p.s.emit('race_join', { code }); await joined; }
    const route = routeFor(EVENT), len = eventDistance(ev);
    /** where a car is `el` seconds into a run that takes `takes` from a standing start, told to the room */
    const pose = (p: Person, goAt: number, el: number, takes: number) => { const s = len * Math.min(1, el / takes) ** 2, at = routePoint(route, s); p.s.emit('race_pose', [goAt + el * 1000, at.x, at.z, 0, 60, s, 0]); };
    const start = async () => { const racing = r.roomSeen(bo.s, v => v.phase === 'racing'); ana.s.emit('race_start'); return (await racing).goAt!; };
    const every = async (goAt: number, until: number, step: (el: number) => void) => { for (;;) { const el = (Date.now() - goAt) / 1000; if (el > until) return; if (el > 0) step(el); await sleep(66); } };

    // Ana crosses at T and says so. Bo crosses 0.05 s before that, silent for the last two seconds, and says so three seconds late. Cy crosses 0.2 s after Ana, and their connection goes there
    const closed = r.roomSeen(ana.s, v => v.phase === 'open' && !!v.last); const goAt = await start(), did = new Set<Person>(); let bosWord: any = null;
    const finish = (p: Person, raceNo: number, time: number) => ask(p, 'race_finish', { raceNo, time, score: 0, failed: false });
    await every(goAt, T + 3.6, el => {
      if (!did.has(ana)) { if (el < T) pose(ana, goAt, el, T); else { did.add(ana); pose(ana, goAt, T, T); void finish(ana, 1, T); } }
      if (!did.has(bo)) { if (el < T - 2) pose(bo, goAt, el, T - .05); else if (el > T + 3) { did.add(bo); pose(bo, goAt, T - .05, T - .05); bosWord = finish(bo, 1, T - .05); } }
      if (!did.has(cy)) { if (el < T + .2) pose(cy, goAt, el, T + .2); else { did.add(cy); pose(cy, goAt, T + .2, T + .2); cy.s.close(); } }
    });
    const rows = (await closed).last!.rows; expect(rows.map(x => [x.name, x.pos])).toEqual([['Bo', 1], ['Ana', 2], ['Cy', 3]]);
    for (const [i, time] of [T - .05, T, T + .2].entries()) expect(Math.abs(rows[i].time! - time)).toBeLessThan(.02); // the server reads the line to half a metre: some 6 ms at this speed
    expect(await bosWord).toMatchObject({ ok: true });
    // Ana claims the same race again, faster: she is told what is on record, and the result stands
    const again = await finish(ana, 1, T - 1); expect(again).toMatchObject({ ok: true, again: true, row: { name: 'Ana', pos: 2 } }); expect(again.row.time).toBeCloseTo(T, 2);
    // Bo's word on race 1 again, in the middle of race 2: it settles nothing there
    const go2 = await start(); let stale: any = null; const seenRacing = r.roomSeen(ana.s, v => v.phase === 'racing' && v.members.some(m => m.id === bo.id && m.state === 'racing'));
    await every(go2, T + .1, el => { pose(ana, go2, el, T); pose(bo, go2, el, T * 1.25); if (el > T - 1 && !stale) stale = finish(bo, 1, T - 1); });
    pose(ana, go2, T, T); const home = r.roomSeen(ana.s, v => v.members.some(m => m.id === ana.id && m.state === 'finished')); await finish(ana, 2, T); expect((await home).members.find(m => m.id === bo.id)!.state).toBe('racing');
    await seenRacing; const old = await stale; expect(old).toMatchObject({ ok: true, again: true, row: { name: 'Bo', pos: 1 } }); expect(old.row.time).toBeCloseTo(T - .05, 2);
  }, 120_000);
});
