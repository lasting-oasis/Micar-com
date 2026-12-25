/* Recording a drive in the game itself, for the lab: `__micar.record()` begins, `__micar.recording()` is what was recorded so far, as the text of
   a file `lab replay` reads. Off until asked for; kept in this page's memory and nowhere else (trace.ts says what is in it). While it is on, each
   event begins on a seed of its own, so that the race can be run again from the recording. It holds one drive: an event from its grid to its results, which stay
   until the next one begins (or the next `record()`), or the end of a drive with no event in it. */
import type { Driver } from '../driver';
import type { PerfCfg, Tune } from '../physics';
import { seedWorld } from '../random';
import type { ActiveEvent, EventFx } from '../strip/events';
import { routeVersion } from '../strip/routes';
import { Recorder, headerOf, onCore, physicsHead, type TraceHeader } from './trace';

export type LiveDrive = { perf: PerfCfg; tune: Tune; drift: boolean; manual: boolean; device: TraceHeader['device']; stage: number; build: string };

export class LiveRecording {
  on = false;
  private rec: Recorder | null = null;
  private D: Driver | null = null;
  private P: unknown = null;
  private seconds = 120;
  /** the event that is recorded, and the seed it began on (null: the recording began in the middle of it) */
  private event: ActiveEvent | null = null;
  private seed: number | null = null;

  /** `what`: the car, and the game around it; `now`: the event that is on; `where`: the circuit the car is on (null: in the hub or the town) */
  constructor(private readonly what: () => LiveDrive, private readonly now: () => ActiveEvent | null, private readonly where: () => string | null = () => null) {}

  /** `seconds`: how much of the end of a drive is kept; an event is kept whole up to ten minutes */
  start(seconds = 120): void { this.on = true; this.seconds = seconds; this.rec = null; this.D = null; this.event = null; this.seed = null; }
  stop(): void { this.on = false; if (this.D) this.D.trace = null; this.D = null; this.event = null; seedWorld(null); this.seed = null; }
  /** What there is so far; null before anything was driven. */
  json(): string | null { return this.rec ? JSON.stringify(this.rec.data()) : null; }

  /** Before the frame's steps: a new recording begins with another car, or the same one with other parts; one of an event ends with its results. */
  attach(D: Driver): void {
    if (!this.on) return;
    if (this.event && (this.event.results || this.now() !== this.event)) { if (this.D) this.D.trace = null; return; }
    if (this.D === D && this.P === D.V.P && D.trace === this.rec) { this.rec?.at(this.where()); return; }
    if (this.D && this.D !== D) this.D.trace = null;
    this.event = this.now(); this.seed = null; this.begin(D);
  }
  private begin(D: Driver): void {
    const w = this.what(), a = this.event;
    this.D = D; this.P = D.V.P;
    D.trace = this.rec = new Recorder(headerOf({ ...physicsHead(D), test: a ? a.ev.id : 'drive', car: D.V.P.spec, ...w, event: a?.ev.id ?? null, route: a ? routeVersion(a.route) : null, seed: a ? this.seed : null, ...(a ? { grid: a.slot, round: a.round, ...(a.falseStart ? { falseStart: true } : {}), ...(a.close ? { close: true } : {}) } : {}), people: a?.net?.others.length ?? 0 }), D.V, a ? Math.max(600, this.seconds) : this.seconds, onCore(D));
    this.rec.at(this.where()); this.rec.hold(a?.state === 'count');
  }
  /** An event is about to line up: from here on the race's chance is a seed the recording has. */
  before(): void { if (!this.on) return; this.seed = Math.floor(Math.random() * 2 ** 31); seedWorld(this.seed); }
  /** What the race says of itself (EventFx.mark). */
  readonly mark: NonNullable<EventFx['mark']> = (kind, v, why) => {
    if (!this.on || !this.D) return;
    this.rec?.hold(kind === 'line'); this.rec?.note(kind === 'finish' ? 'me' : 'race', kind, v, why);
  };
  /** The event lined up (its grid is made): it is recorded from its first step. */
  lined(a: ActiveEvent, D: Driver): void { if (!this.on) return; this.event = a; this.begin(D); }
  seen(o: { fov: number; audio: number; sounds: number }): void { if (this.on) this.rec?.seen(o); }
}
