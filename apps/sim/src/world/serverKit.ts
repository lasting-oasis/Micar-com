// For the tests that need the real server: server.ts in a process of its own, in a folder of its own (data/ and the track
// files a deployed dist carries), on a free port, and guests who talk to it over socket.io. Nothing in the game imports this.
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { io as connect, type Socket } from 'socket.io-client';
import type { RoomView } from './race';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** A folder for one server's files: started again in the same one, it finds what it saved. */
export function serverFolder(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'micar-server-'));
  mkdirSync(path.join(dir, 'data')); cpSync(path.join(APP, 'public', 'strip', 'tracks'), path.join(dir, 'dist', 'strip', 'tracks'), { recursive: true });
  return dir;
}
export type Server = { url: string; dir: string; /** everything it printed */ log(): string; /** ended from one moment to the next: nothing more is saved */ kill(): Promise<void>; /** ended, and its folder removed */ stop(): Promise<void> };
export async function startServer(env: Record<string, string>, dir = serverFolder()): Promise<Server> {
  // one process (not tsx's command, which runs the server in a second one), so that ending it ends the server
  const child: ChildProcess = spawn(process.execPath, ['--import', pathToFileURL(path.join(APP, 'node_modules/tsx/dist/loader.mjs')).href, path.join(APP, 'server.ts')], {
    cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? dir, TMPDIR: tmpdir(), NODE_ENV: 'production', PORT: '0', ...env },
  });
  let out = '', err = ''; child.stderr!.on('data', d => { err += d; });
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start:\n' + out + err)), 60_000);
    child.stdout!.on('data', d => { out += d; const m = /Server running on port (\d+)/.exec(out); if (m) { clearTimeout(timer); resolve(Number(m[1])); } });
    child.on('exit', code => reject(new Error(`server exited ${code}:\n${out}${err}`)));
  });
  const end = async (signal?: NodeJS.Signals) => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise<void>(resolve => { const timer = setTimeout(resolve, 5_000); child.once('exit', () => { clearTimeout(timer); resolve(); }); });
    child.kill(signal); await gone;
  };
  return { url: `http://127.0.0.1:${port}`, dir, log: () => out + err, kill: () => end('SIGKILL'), stop: async () => { await end(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
}

/** The line between a page and a server, which can be cut: what `lag` ms ago went in at one end comes out at the other. `to()`: the server's port, which may change. `hold(word)`: from the moment the page says `word`,
 *  which is when it resolves, nothing comes back to it until `release()`. (A page's first words on a new connection go by plain requests, where they can be read.) */
export async function wire(to: () => number, port = 0, lag = 0): Promise<{ port: number; cut(): void; hold(word: string): Promise<void>; release(): void; close(): void }> {
  const ends = new Set<net.Socket>(), cut = () => { for (const e of [...ends]) e.destroy(); };
  let word = '', heard = () => {}, held: (() => void)[] | null = null;
  const host = net.createServer(a => {
    const b = net.connect(to(), '127.0.0.1'), over = () => { a.destroy(); b.destroy(); ends.delete(a); ends.delete(b); };
    for (const [from, on] of [[a, b], [b, a]]) {
      ends.add(from); from.on('error', over); from.on('close', () => setTimeout(over, lag + 20));
      from.on('data', d => {
        const go = () => { if (!on.destroyed) on.write(d); };
        if (word && from === a && d.includes(word)) { word = ''; held = []; heard(); }
        if (held && from === b) held.push(go); else if (lag) setTimeout(go, lag); else go();
      });
    }
  });
  await new Promise<void>(up => { host.listen(port, '127.0.0.1', up); });
  return {
    port: (host.address() as AddressInfo).port, cut, close: () => { cut(); host.close(); },
    hold: w => new Promise(yes => { word = w; heard = yes; }), release: () => { const all = held ?? []; held = null; for (const go of all) go(); },
  };
}

/** The first `event` that `pred` takes. */
export const next = <T = any>(s: Socket, event: string, pred: (d: T) => boolean = () => true, ms = 20_000) => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => { s.off(event, on); reject(new Error(`no ${event} in ${ms} ms`)); }, ms);
  const on = (d: T) => { if (!pred(d)) return; clearTimeout(timer); s.off(event, on); resolve(d); };
  s.on(event, on);
});
/** The people on one server. */
export function people(url: () => string) {
  const open: Socket[] = [];
  const joinAs = async (join: object) => {
    const s = connect(url(), { transports: ['websocket'], forceNew: true, reconnection: false }); open.push(s);
    const init = next<any>(s, 'init'); s.emit('join', join); const got = await init;
    return { s, id: got.id as string, init: got };
  };
  return {
    joinAs, guest: (name: string) => joinAs({ mode: 'guest', name }),
    roomSeen: (s: Socket, pred: (r: RoomView) => boolean = () => true) => next<RoomView>(s, 'race_room', pred),
    denied: (s: Socket) => next<{ why: string }>(s, 'race_denied'),
    caps: async () => (await fetch(`${url()}/api/caps`)).json() as Promise<Record<string, unknown>>,
    closeAll: () => { for (const s of open) s.close(); },
  };
}
export type Person = Awaited<ReturnType<ReturnType<typeof people>['joinAs']>>;
