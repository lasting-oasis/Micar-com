/* What the 3D view needs from a challenge room's traffic, kept outside React and the store: fifteen poses a second
   from each other racer must re-render nothing. Two things: the clock the racers share (the server's, as this browser
   measured it), and each other racer's car. */
import { ROOM_MAX_LIMIT, type RoomView } from './race';
import { RemoteCar } from './strip/remote';
import { unpackPoses } from './racePoses';

type Emitter = { emit(ev: string, ...args: unknown[]): unknown };

/** the server's clock minus this browser's, in ms, from the fastest round trip of the last measurement */
let offset = 0;
let bestTrip = Infinity;
let measurement = 0;

/** What one timed round trip says the offset is: the server's answer is taken to come from the middle of the trip. */
export function offsetFrom(sentAt: number, serverAt: number, receivedAt: number): number {
  return serverAt - (sentAt + receivedAt) / 2;
}
export const clockOffset = (): number => offset;
/** Now, on the server's clock: the green light is named on it, and every pose is stamped with it. */
export const serverNow = (): number => Date.now() + offset;

/** Measures this browser's clock against the server's: `probes` timed round trips `gapMs` apart, the fastest one kept
 *  (the less time a trip took, the less its two legs can differ). A new measurement replaces the one before. */
export function syncClock(socket: Emitter, probes = 5, gapMs = 300): void {
  const mine = ++measurement;
  bestTrip = Infinity;
  for (let i = 0; i < probes; i++) setTimeout(() => {
    if (mine !== measurement) return;
    const sentAt = Date.now();
    socket.emit('race_time', (serverAt: unknown) => {
      if (mine !== measurement || typeof serverAt !== 'number' || !Number.isFinite(serverAt)) return;
      const receivedAt = Date.now(), trip = receivedAt - sentAt;
      if (trip < bestTrip) { bestTrip = trip; offset = offsetFrom(sentAt, serverAt, receivedAt); }
    });
  }, i * gapMs);
}

/** The other racers of the race this page is in, by player id. */
export const remotes = new Map<string, RemoteCar>();
/** Who may have a car here: the race's other racers (raceRoster); null until a room has said. */
let roster: ReadonlySet<string> | null = null;

/** The racers of the race that is on, without `me`: everyone the room holds but those waiting for the next one. Null in an
 *  open room: the race just over is still on the screen, and its cars keep their places. */
export function raceRoster(room: Pick<RoomView, 'phase' | 'members'>, me: string | null): string[] | null {
  return room.phase === 'open' ? null : room.members.filter(m => m.id !== me && m.state !== 'waiting').map(m => m.id);
}
/** One car for each of `ids` and no other: a racer who has gone takes their car (and its place in the count) with them. */
export function setRoster(ids: readonly string[]): void {
  roster = new Set(ids);
  for (const id of remotes.keys()) if (!roster.has(id)) remotes.delete(id);
}

/** A pose the server relayed: [id, t, x, z, h, v, s, score]. Anything else is ignored. */
export function takePose(msg: unknown, now: number = serverNow()): void {
  if (!Array.isArray(msg) || msg.length !== 8 || typeof msg[0] !== 'string' || !msg[0]) return;
  for (let i = 1; i < 8; i++) if (typeof msg[i] !== 'number' || !Number.isFinite(msg[i])) return;
  const [id, t, x, z, h, v, s, sc] = msg as [string, number, number, number, number, number, number, number];
  let car = remotes.get(id);
  if (!car) {
    if (roster ? !roster.has(id) : remotes.size >= ROOM_MAX_LIMIT - 1) return; // a race's own racers; before a room has named them, as many as the biggest room's
    car = new RemoteCar(); remotes.set(id, car);
  }
  car.push({ t, x, z, h, v, s, sc }, now);
}

/** One tick's poses (race_poses: racePoses.ts), each as takePose takes one: `idOfSlot` names the racer on a grid place. */
export function takePoses(msg: unknown, goAt: number, idOfSlot: (slot: number) => string | undefined, now: number = serverNow()): void {
  for (const pose of unpackPoses(msg, goAt, idOfSlot)) takePose(pose, now);
}

export function dropRemotes(): void { remotes.clear(); roster = null; }
