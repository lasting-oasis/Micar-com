// The page's own store (store.ts) against the real server, over a line that can be cut: what the page has, and who it is, when its connection drops and comes back.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signMagic } from './world/accounts';
import { next, people, startServer, wire, type Server } from './world/serverKit';

const SECRET = randomBytes(24).toString('hex'), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let srv: Server, line: Awaited<ReturnType<typeof wire>>, others: ReturnType<typeof people>, store: typeof import('./store');
const kept = new Map<string, string>();
beforeAll(async () => {
  srv = await startServer({ MAGIC_SECRET: SECRET, RESEND_API_KEY: 'none', MAGIC_FROM: 'none', RESEND_API_URL: 'http://127.0.0.1:9/' });
  line = await wire(() => Number(new URL(srv.url).port), 0, 40); others = people(() => srv.url);
  // as much of a browser as the store asks for
  const at = `http://127.0.0.1:${line.port}`, localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage, location: { port: String(line.port), hostname: '127.0.0.1', origin: at, pathname: '/strip', search: '', hash: '', href: at + '/strip' }, history: { replaceState() {} }, addEventListener() {}, removeEventListener() {} });
  store = await import('./store');
}, 60_000);
afterAll(async () => { store?.useGameStore.getState().disconnect(); others?.closeAll(); line?.close(); await srv?.stop(); vi.unstubAllGlobals(); }, 30_000);

const S = () => store.useGameStore.getState(), me = () => S().gameState?.players[S().playerId ?? ''];
const until = async (f: () => boolean, ms = 20_000) => { for (const end = Date.now() + ms; !f();) { if (Date.now() > end) throw new Error('timed out'); await sleep(5); } };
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
    const session = await member('Fay'); kept.set('micar.session', session); S().connect({ mode: 'session', session }); await until(() => !!S().account); expect(S().superseded).toBe(false);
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
    kept.set('micar.session', session); S().connect({ mode: 'session', session }); await until(() => !!S().account);
    S().signOut(); await until(() => !S().account && !!me()?.guest); await drop();
    expect(S().account).toBeNull(); expect(me()).toMatchObject({ guest: true, name: 'Eva' }); expect(kept.has('micar.session')).toBe(false); S().disconnect();
  }, 60_000);
});
