// The page's own store (store.ts) against the real server, over a line that can be cut: what the page has, and who it is, when its connection drops and comes back.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ALLOWANCE, signMagic } from './world/accounts';
import { EVENTS } from './world/data';
import { next, people, startServer, wire, type Server } from './world/serverKit';

const SECRET = randomBytes(24).toString('hex'), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let srv: Server, line: Awaited<ReturnType<typeof wire>>, others: ReturnType<typeof people>, store: typeof import('./store');
const kept = new Map<string, string>(); let blocked = false; const open = () => { if (blocked) throw new Error('The operation is insecure.'); return kept; };
beforeAll(async () => {
  srv = await startServer({ MAGIC_SECRET: SECRET, RESEND_API_KEY: 'none', MAGIC_FROM: 'none', RESEND_API_URL: 'http://127.0.0.1:9/' });
  line = await wire(() => Number(new URL(srv.url).port), 0, 40); others = people(() => srv.url);
  // as much of a browser as the store asks for
  const at = `http://127.0.0.1:${line.port}`, localStorage = { getItem: (k: string) => open().get(k) ?? null, setItem: (k: string, v: string) => { open().set(k, v); }, removeItem: (k: string) => { open().delete(k); } };
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage, location: { port: String(line.port), hostname: '127.0.0.1', origin: at, pathname: '/strip', search: '', hash: '', href: at + '/strip' }, history: { replaceState() {} }, addEventListener() {}, removeEventListener() {} });
  store = await import('./store');
}, 60_000);
afterAll(async () => { store?.useGameStore.getState().disconnect(); others?.closeAll(); line?.close(); await srv?.stop(); vi.unstubAllGlobals(); }, 30_000);

const S = () => store.useGameStore.getState(), me = () => S().gameState?.players[S().playerId ?? ''];
const until = async (f: () => boolean, ms = 20_000) => { for (const end = Date.now() + ms; !f();) { if (Date.now() > end) throw new Error('timed out'); await sleep(5); } };
/** another page, with a key of its own: the server gives a page that comes back what the same one left */
const newPage = async () => { vi.resetModules(); store = await import('./store'); };
/** cut, and back on the server as a new connection */
const drop = async () => { const was = S().playerId; line.cut(); await until(() => S().playerId !== was && !!me()); };

describe('the page when its connection drops', () => {
  it('goes on with the car it was in, and is never without its own player, whatever the others do meanwhile', async () => {
    S().connect({ mode: 'guest', name: 'Ana' }); await until(() => !!me()); S().rentCar('ronin'); await until(() => me()!.inventory.length === 1); const car = me()!.inventory[0].id;
    let missing = 0; const stop = store.useGameStore.subscribe(s => { if (s.gameState && s.playerId && !s.gameState.players[s.playerId]) missing++; });
    const bo = await others.guest('Bo'); let k = 0; const stir = setInterval(() => { bo.s.emit(k++ % 2 ? 'practice_return' : 'practice_car', { key: 'ronin' }); }, 30);
    try { for (let i = 0; i < 4; i++) { await drop(); expect(me()).toMatchObject({ name: 'Ana', guest: true }); expect(me()!.inventory.map(c => c.id)).toEqual([car]); } } finally { clearInterval(stir); stop(); }
    expect(missing).toBe(0); S().disconnect();
  }, 60_000);

  /** an account of their own, as a visit on another device leaves it: its session */
  const member = async (name: string) => { const p = await others.guest(name), linked = next<any>(p.s, 'account_linked'); p.s.emit('link_account', { magic: signMagic(name.toLowerCase() + '@example.invalid', Date.now(), SECRET) }); const { session } = await linked; p.s.close(); await sleep(200); return session as string; };

  it('says so when its account is opened on another page, and comes back when its driver asks', async () => {
    const session = await member('Fay'); kept.set('micar.session', session); S().connect({ mode: 'session' }); await until(() => !!S().account); expect(S().superseded).toBe(false);
    const other = await others.joinAs({ mode: 'session', session }), gone = new Promise(r => other.s.on('disconnect', r)); await until(() => S().superseded); await sleep(1500); expect(S().superseded).toBe(true); // (it does not come back by itself)
    S().playHere(); await until(() => !S().superseded && me()?.name === 'Fay' && S().socket!.connected); expect(await gone).toBe('io server disconnect'); expect(S().account).not.toBeNull();
    const id = S().playerId; await drop(); expect(S().superseded).toBe(false); expect(S().playerId).not.toBe(id); S().disconnect(); expect(S().superseded).toBe(false); kept.clear();
  }, 60_000);

  it('asks again for a sign-in that went with the connection, until it has an answer', async () => {
    S().connect({ mode: 'guest', name: 'Gil' }); await until(() => !!me()); const was = S().playerId, asked = vi.spyOn(S().socket!, 'emit'), asks = () => asked.mock.calls.filter(c => c[0] === 'link_account').length;
    line.cut(); S().linkAccount({ magic: signMagic('gil@example.invalid', Date.now(), SECRET) }); await until(() => !!S().account && me()?.guest === false); // (sent into a line that is gone; the answer and the player it changed come one after the other)
    expect(S().playerId).not.toBe(was); expect(me()!.guest).toBe(false); expect(kept.has('micar.session')).toBe(true); expect(asks()).toBe(2);
    await drop(); await sleep(300); expect(asks()).toBe(2); S().disconnect(); kept.clear();
    S().connect({ mode: 'guest', name: 'Hal' }); await until(() => !!me()); const no = vi.spyOn(S().socket!, 'emit'); S().clearDriveNotice(); line.cut(); S().linkAccount({ magic: 'not one' });
    await until(() => !!S().driveNotice); await drop(); await sleep(300); expect(no.mock.calls.filter(c => c[0] === 'link_account')).toHaveLength(2); expect(me()!.guest).toBe(true); S().disconnect(); kept.clear();
  }, 60_000);

  it('of someone who has signed out since stays signed out', async () => {
    const session = await member('Eva');
    kept.set('micar.session', session); S().connect({ mode: 'session' }); await until(() => !!S().account);
    S().signOut(); await until(() => !S().account && !!me()?.guest); await drop();
    expect(S().account).toBeNull(); expect(me()).toMatchObject({ guest: true, name: 'Eva' }); expect(kept.has('micar.session')).toBe(false); S().disconnect();
  }, 60_000);

  // two windows on a computer that people share: the sign-in kept on it is the same for both, and this window remembers the one it was opened with
  it('does not come back into an account that was signed out in another window: not by "Play here", and not by itself', async () => {
    await newPage(); const session = await member('Cy'); kept.set('micar.session', session); S().connect({ mode: 'session' }); await until(() => !!S().account);
    const other = await others.joinAs({ mode: 'session', session }); await until(() => S().superseded); kept.delete('micar.session'); other.s.emit('sign_out', {}); other.s.close(); await sleep(200);
    const was = S().playerId; S().playHere(); await until(() => S().playerId !== was && !!me()); await sleep(100);
    expect(S().account).toBeNull(); expect(me()).toMatchObject({ guest: true, name: 'Cy', money: 500 }); expect(kept.has('micar.session')).toBe(false); S().disconnect();
    await newPage(); kept.set('micar.session', session); S().connect({ mode: 'session' }); await until(() => !!S().account); kept.delete('micar.session'); await drop(); // (this window slept through it)
    expect(S().account).toBeNull(); expect(me()).toMatchObject({ guest: true, name: 'Cy', money: 500 }); expect(S().driveNotice).toMatch(/no longer signed in/); S().disconnect();
    // and one that was signed out between the page's reading the sign-in and its connection
    await newPage(); S().connect({ mode: 'session' }); await until(() => !!me()); expect(S().account).toBeNull(); expect(me()!.guest).toBe(true); S().disconnect();
  }, 60_000);

  it('is the page of whoever has signed in in the other window since, as a whole', async () => {
    await newPage(); const [session, theirs] = [await member('Bo'), await member('Mo')]; kept.set('micar.session', session); S().connect({ mode: 'session' }); await until(() => !!S().account); const bo = S().account!.id;
    S().createRace('royal_drag', 'ronin', 4); await until(() => !!S().race); // (Bo waits in a room of his friends')
    S().openGarage('some-car'); const other = await others.joinAs({ mode: 'session', session: theirs }); other.s.emit('claim_allowance', {}); await sleep(200); kept.set('micar.session', theirs); // (Bo signed out there and Mo signed in)
    await drop(); expect(S().account!.id).not.toBe(bo); expect(S().account!.identity).toMatchObject({ email: 'mo@example.invalid' }); expect(me()).toMatchObject({ name: 'Mo', guest: false, accountId: S().account!.id, money: other.init.state.players[other.id].money + ALLOWANCE });
    expect(S().garageCarId).toBeNull(); expect(kept.get('micar.session')).toBe(theirs); await sleep(300); expect([S().race, S().raceCode]).toEqual([null, null]); // nor is she in the room he was in
    S().createRace('royal_drag', 'ronin', 4); await until(() => !!S().race); const { code } = S().race!; await drop(); await until(() => S().race?.code === code); S().disconnect(); kept.clear(); // (her own she comes back to)
  }, 60_000);

  // one device, two people: the best runs a guest drove on it, and the page of somebody who has been signed in all along
  it("takes a guest's best runs along when that guest signs in, and no other time", async () => {
    await newPage(); const { keepRun, keptRuns } = await import('./world/ghostStore'), ev = EVENTS.find(e => e.id === 'royal_drag')!, best = { r: 'rules of today', t: 9.5, g: 'a trace' }, runs = (who: string | null) => keptRuns(who, ev.id).map(b => b.t);
    keepRun(null, ev, best); kept.set('micar.session', await member('Tam')); S().connect({ mode: 'session' }); await until(() => !!S().account && !!me()); const tam = S().account!.id, had = me()!.money;
    S().claimAllowance(); await until(() => me()!.money === had + ALLOWANCE && S().account!.allowanceToday); expect(runs(tam)).toEqual([]); expect(runs(null)).toEqual([9.5]); S().disconnect(); kept.delete('micar.session');
    S().connect({ mode: 'guest', name: 'Di' }); await until(() => !!me()); S().linkAccount({ magic: signMagic('di@example.invalid', Date.now(), SECRET) }); await until(() => !!S().account); expect(runs(S().account!.id)).toEqual([9.5]); expect(runs(null)).toEqual([]); S().disconnect(); kept.clear();
  }, 60_000);

  // (a page that can keep nothing cannot tell its own dropped connection from a sign-out in another window)
  it('is a guest again when the browser keeps no sign-in for it, and says so', async () => {
    await newPage(); blocked = true; try {
      S().connect({ mode: 'guest', name: 'Nia' }); await until(() => !!me()); S().linkAccount({ magic: signMagic('nia@example.invalid', Date.now(), SECRET) }); await until(() => !!S().account && me()?.guest === false);
      await drop(); await sleep(100); expect(S().account).toBeNull(); expect(me()).toMatchObject({ guest: true, name: 'Nia', money: 500 }); expect(S().driveNotice).toMatch(/no longer signed in/); S().disconnect();
    } finally { blocked = false; }
  }, 60_000);
});
