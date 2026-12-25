/* The Garage: Night Tuner 07-garage.js's menus as a pure model (no DOM, no THREE).
   MENU, rows/renderMenu (as display data), onSel, enter, back, adjust, activate, statRows and
   renderStats (as data) are ported here; drawDyno is exported separately and draws on a canvas.
   Changes from Night Tuner: "Car lot" is `cars`, the player's inventory (no buying: the Dealership
   sells cars), "Reset progress" is gone, "Free roam" is "Drive" (it closes the garage), money, stage,
   buying, equipping and tuning go through the ctx callbacks. The dyno sliders move a preview and the
   tune is saved once on leaving the dyno (Night Tuner saved on every tick). What the car does comes from
   predict.ts, the road's own physics: its power and top speed at once, its times a little a frame (predictor).
   With the new driving model chosen all of it is that model's instead (ctx.works, core/works.ts), and nothing here is worked out on the old one.
   An electric car's rows say which parts do not fit it, and it has no sliders for what it has not got. */
import { CATS, EVENTS, EV_NAME, TRACK_NAMES, PERF, STOCK_CFG, TUNES, getV, isOwned, paintOf, visualRating, withV, type CarCfg, type PartValue, type EventDef } from './data';
import { carParams, clamp, type Params, type PerfCfg, type Tune, type VehicleSpec } from './physics';
import { MPH, dynoFor, figuresOf, peaks, predict, predicted, topSpeed, type Prediction, type Predictor } from './predict';
import { partFits, tuneFits, type Power } from './vehicle';
import type { Works } from './core';
import { t, type Lang } from '../i18n';
import { routeFor, trackLoaded, TRACKS } from './strip/district';
import { OPTION_DEFAULTS, type DriveOptions } from './options';
import { fmtTime } from './fmtTime';
import { at, bottleLine, kitLine, rowsFor, stepped } from './optionRows';
import { partWord } from './strings/parts';
import { eventName } from './words';
import { awardFor } from './prizes';

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
const money = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');

export type CarStateLite = { cfg: CarCfg; tune: Tune; owned: string[] };
export type GarageCtx = {
  money: () => number;
  /** The car on the new physics, when the next drive is on it. */
  works?: () => Works | null;
  stage: () => number;
  /** `driverKg`: how much of the specification's weight is not the car's; `color`: the paint it came with. */
  car: () => { id: string; spec: VehicleSpec; driverKg?: number; state: CarStateLite; color?: string };
  cars: () => { id: string; name: string; drive?: string }[];
  /** Pay `price` for part `key`=`v`, add it to the car's owned parts and fit it. */
  buy: (key: string, v: unknown, price: number) => void;
  /** Fit an owned part. */
  equip: (key: string, v: unknown) => void;
  tune: (t: Tune) => void;
  toast: (t: string, bad?: boolean) => void;
  sfx: (n: string) => void;
  /** Open the garage on another of the player's cars (the `cars` listing). */
  switchCar?: (id: string) => void;
  /** Best times / scores per event id, for the quick race descriptions. */
  best?: () => Record<string, number>;
  /** Options storage; without it the options live in the model. */
  getOpt?: (k: string) => unknown;
  setOpt?: (k: string, v: unknown) => void;
  /** The visitor's language; English without it. */
  lang?: () => Lang;
};

export type MenuKind = 'menu' | 'cat' | 'dyno' | 'cars' | 'options' | 'quick';
type MenuItem = { n?: string; to?: string; act?: 'drive'; cat?: string; d?: string };
type MenuDef = { n: string; items?: MenuItem[]; kind?: Exclude<MenuKind, 'menu' | 'cat'> };
export type MenuState = { stack: { id?: string; cat?: string; sel: number }[]; preview: { cfg: CarCfg; tune: Tune } | null };

/** One row of the menu list, as display data. */
export type RowTone = 'eq' | 'lock' | 'owned' | 'price' | 'poor' | 'muted';
export type Row = {
  id: string; label: string;
  /** right-hand status (EQUIPPED, STAGE 3, a price, a current value) */
  status?: { text: string; tone: RowTone };
  /** a second, muted tag (drive layout in the car listing) */
  tag?: string;
  /** a colour swatch: a CSS background */
  swatch?: string;
  /** a dyno slider position, -1..1 */
  slider?: number;
  chevron?: boolean;
};
/** `v`: how much of its bar is lit, 0..1; null while that is still being worked out. */
export type StatRow = { n: string; v: number | null; txt: string };
/** A line of the slip, its words t(k). A time is '…' while it is being worked out and null when the car never gets there. */
export type SlipRow = { k: string; /** one of the three a phone shows */ main: boolean; now: string | null; /** with the part or the tuning being looked at; undefined when there is none */ next?: string | null; /** 1: the part makes it better; -1: worse */ better: -1 | 0 | 1 };

export const MENU: Record<string, MenuDef> = {
  root: { n: 'Garage', items: [
    { n: 'Drive', act: 'drive', d: 'Back to the street in this car.' },
    { n: 'Quick race', to: 'quick', d: 'Race any unlocked event straight from the garage.' },
    { n: 'Visual', to: 'visual', d: 'Paint, rims, body kits, vinyls, lights and hydraulics. Raises your star rating.' },
    { n: 'Performance', to: 'perf', d: 'Engine, turbo, nitrous and handling parts, plus dyno tuning.' },
    { n: 'Your cars', to: 'cars', d: 'Switch to another car you own. Each keeps its own parts.' },
    { n: 'Options', to: 'options', d: 'Transmission, units, camera, sound, touch controls, car models.' },
  ] },
  visual: { n: 'Visual', items: [{ n: 'Paint', to: 'g_paint' }, { n: 'Rims', to: 'g_rims' }, { n: 'Body kit', to: 'g_body' }, { n: 'Graphics', to: 'g_gfx' }, { n: 'Lights', to: 'g_lights' }, { cat: 'hydraulics' }] },
  g_paint: { n: 'Paint', items: [{ cat: 'color' }, { cat: 'finish' }] },
  g_rims: { n: 'Rims', items: [{ cat: 'rim' }, { cat: 'rimSize' }, { cat: 'rimColor' }] },
  g_body: { n: 'Body kit', items: [{ cat: 'front' }, { cat: 'rear' }, { cat: 'skirts' }, { cat: 'spoiler' }, { cat: 'hood' }, { cat: 'roof' }] },
  g_gfx: { n: 'Graphics', items: [{ cat: 'vinyl' }, { cat: 'vinylColor' }, { cat: 'tint' }] },
  g_lights: { n: 'Lights', items: [{ cat: 'neon' }, { cat: 'lights' }] },
  perf: { n: 'Performance', items: [...Object.keys(PERF).map(k => ({ cat: 'perf.' + k })), { n: 'Dyno tuning', to: 'dyno', d: 'Fine-tune the setup with sliders and read the dyno chart.' }] },
  dyno: { n: 'Dyno tuning', kind: 'dyno' }, cars: { n: 'Your cars', kind: 'cars' }, options: { n: 'Options', kind: 'options' }, quick: { n: 'Quick race', kind: 'quick' },
};
const OPT_DEF: Record<string, unknown> = { ...OPTION_DEFAULTS };

const routeLen = new Map<string, number>();
/** One route length of an event, in metres: the loaded route's, else the index's per-event length (the lap length as a last resort). Exported for tests. */
export const lenOf = (ev: EventDef): number => {
  let l = routeLen.get(ev.id);
  if (l == null) {
    if (!trackLoaded(ev.track)) { const t = TRACKS.find(k => k.id === ev.track)!; return t.routeLenM?.[ev.id] ?? t.lenM; }
    l = routeFor(ev.id).len; routeLen.set(ev.id, l);
  }
  return l;
};

/** The braking bar, by the stop from 60 mph (ft): empty at the first and full at the second. The longest of a car on sale is 137, the shortest with every part 91. */
const STOPS = [145, 88];
/** The same on the new physics, where a stock truck takes 153; what its bend is measured on (g: a stock truck 0.73, a sports car with every part 1.24); and the most a shot of nitrous gives (hp). */
const CORE_STOPS = [165, 88], CORE_GRIP = [.6, 1.3], CORE_SHOT = 200;
/** What a set-up is worth without driving it: its most power, its top speed and its grip. Cached per Params object. */
const statCache = new WeakMap<Params, { hp: number; hpRpm: number; top: number; bars: { top: number; handling: number; nitrous: number } }>();
function statsOf(P: Params) {
  let c = statCache.get(P);
  if (!c) {
    const { hp, hpRpm } = peaks(P), top = topSpeed(P) * 3.6, cl = (v: number) => clamp(v, 0, 1);
    c = { hp: Math.round(hp), hpRpm: Math.round(hpRpm / 100) * 100, top, bars: { top: cl((top - 140) / (340 - 140)), /* km/h: the slowest car on sale does 169 */ handling: cl((P.mu * P.B / 16 - 1.0) / (1.5 - 1.0)), nitrous: cl(P.nos.cap * P.nos.pow / 5) } };
    statCache.set(P, c);
  }
  return c;
}
/** The lines of a slip in the chosen units: which figure it is, how it is written, and whether less of it is better. */
type Line = { k: string; main?: boolean; of: (p: Prediction) => number | null; txt: (v: number) => string; more?: boolean };
const secs = (v: number): string => v.toFixed(2) + ' s';
const SLIP_STRIP: Line[] = [
  { k: 'slip.sixty', of: p => p.slip && p.slip.card.sixty, txt: secs }, { k: 'slip.eighth', of: p => p.slip && p.slip.card.eighth, txt: secs }, { k: 'slip.quarter', main: true, of: p => p.slip && p.slip.card.quarter, txt: secs },
];
const SLIP: Record<'mph' | 'kmh', Line[]> = {
  mph: [{ k: 'slip.z60', main: true, of: p => p.t60, txt: secs }, ...SLIP_STRIP, { k: 'slip.trap', of: p => p.slip && p.slip.trapMph, txt: v => Math.round(v) + ' mph', more: true }, { k: 'slip.roll5070', of: p => p.roll5070, txt: secs }, { k: 'slip.stop60', main: true, of: p => p.stop60Ft, txt: v => Math.round(v) + ' ft' }],
  kmh: [{ k: 'slip.z100', main: true, of: p => p.t100, txt: secs }, ...SLIP_STRIP, { k: 'slip.trap', of: p => p.slip && p.slip.trapMph * MPH * 3.6, txt: v => Math.round(v) + ' km/h', more: true }, { k: 'slip.roll80120', of: p => p.roll80120, txt: secs }, { k: 'slip.stop100', main: true, of: p => p.stop100M, txt: v => Math.round(v) + ' m' }],
};

export class GarageModel {
  state: MenuState = { stack: [{ id: 'root', sel: 0 }], preview: null };
  private camName = 'orbit';
  private opts: Record<string, unknown> = { ...OPT_DEF };
  private pCache: { key: string; spec: VehicleSpec; P: Params }[] = [];
  /** With one, the times are worked out by whoever pumps it, a little each frame, and are '…' until they are there; without one, at once. */
  predictor: Predictor | null = null;

  constructor(private ctx: GarageCtx) {}

  private top() { return this.state.stack[this.state.stack.length - 1]; }
  private cur() { return this.ctx.car().state; }
  private optNow(): DriveOptions { return Object.fromEntries(Object.keys(OPTION_DEFAULTS).map(k => [k, this.opt(k)])) as DriveOptions; }
  private power(): Power { return this.ctx.car().spec.motor ? 'electric' : 'combustion'; }
  /** The sliders that turn something on this car. */
  private tunes() { const power = this.power(); return TUNES.filter(r => tuneFits(power, r.k)); }
  private lang(): Lang { return this.ctx.lang?.() ?? 'en'; }
  /** One of the interface's lines, by its key, with its blanks filled in. */
  private say(k: string, fill: Readonly<Record<string, string>> = {}): string { return t(this.lang(), k).replace(/\{(\w+)\}/g, (_, n: string) => fill[n] ?? ''); }
  /** One of the lists' own words (data.ts, MENU), which are kept in English. */
  private word(en: string, part?: string): string { return partWord(this.lang(), en, part); }
  private catName(k: string): string { return this.power() === 'electric' && k === 'perf.engine' ? this.say('part.motor') : this.power() === 'electric' && k === 'perf.ecu' ? this.say('part.software') : this.word(CATS[k].n); }
  private opt(k: string): unknown { const v = this.ctx.getOpt?.(k); return v === undefined ? this.opts[k] : v; }

  kind(): MenuKind { const t = this.top(); return t.cat ? 'cat' : (MENU[t.id!].kind || 'menu'); }
  /** The selected row. */
  sel(): number { return this.top().sel; }
  /** The camera the turntable should frame (a key of the scene's CAMS). */
  cam(): string { return this.camName; }
  /** What the turntable shows: the preview, or the car as it is. */
  shown(): { cfg: CarCfg; tune: Tune } { const p = this.state.preview, c = this.cur(); return p ? p : { cfg: c.cfg, tune: c.tune }; }
  previewTune(): Tune { return this.shown().tune; }
  /** The stat panel is the dyno (chart shown) in the dyno and the performance parts. */
  dynoPanel(): boolean { const t = this.top(), k = this.kind(); return k === 'dyno' || (k === 'cat' && t.cat!.startsWith('perf.')); }

  title(): string { const t = this.top(); return t.cat ? this.catName(t.cat) : this.word(MENU[t.id!].n); }
  /** A bottle is being looked at: the slip, which counts none, has to say so. */
  onBottle(): boolean { const t = this.top(); return t.cat === 'perf.nos' || this.kind() === 'dyno' && this.tunes()[t.sel]?.k === 'nitrous'; }
  crumb(): string { return [this.word('Garage'), ...this.state.stack.slice(1, -1).map(s => s.cat ? this.catName(s.cat) : this.word(MENU[s.id!].n))].join('  ›  '); }

  private catLabel(k: string): string { const v = getV(this.cur().cfg, k); const it = CATS[k].items.find(i => i.v === v); return it ? this.word(it.n, k) : ''; }
  private rawCount(): number {
    const t = this.top(), k = this.kind();
    if (k === 'cat') return CATS[t.cat!].items.length;
    if (k === 'dyno') return this.tunes().length;
    if (k === 'cars') return this.ctx.cars().length;
    if (k === 'options') return rowsFor(true).length;
    if (k === 'quick') return EVENTS.length;
    return MENU[t.id!].items!.length;
  }
  /** Ids of the rows (a menu row's `to`, `cat` or `act`; a part's value; a car's or event's id). */
  rowIds(): string[] { return this.rows().map(r => r.id); }

  rows(): Row[] {
    const t = this.top(), k = this.kind(), c = this.cur(), stage = this.ctx.stage(), cash = this.ctx.money(), power = this.power();
    if (k === 'cat') {
      const key = t.cat!, came = this.ctx.car().color ?? STOCK_CFG.color;
      return CATS[key].items.map(r => {
        const eq = getV(c.cfg, key) === r.v, own = isOwned(c.cfg, c.owned, key, r.v), locked = !!r.stage && r.stage > stage;
        let swatch: string | undefined;
        const sv = String(r.v);
        if (key === 'color' || key === 'vinylColor' || (key === 'neon' && r.v !== 'none') || (key === 'rimColor' && sv.startsWith('#'))) swatch = key === 'color' && r.v === STOCK_CFG.color ? came : sv;
        if (key === 'rimColor' && r.v === 'body') swatch = paintOf(c.cfg, came);
        if (key === 'rimColor' && r.v === 'chrome') swatch = 'linear-gradient(135deg,#fff,#7d8796,#fff)';
        const status: Row['status'] = !partFits(power, key, r.v) ? { text: this.say('part.notElectric'), tone: 'lock' } : eq ? { text: this.say('garage.equipped'), tone: 'eq' } : locked ? { text: this.say('races.stage', { n: String(r.stage) }), tone: 'lock' } : own ? { text: this.say('garage.owned'), tone: 'owned' } : { text: money(r.p), tone: cash < r.p ? 'poor' : 'price' };
        return { id: sv, label: this.word(r.n, key), status, swatch };
      });
    }
    if (k === 'dyno') {
      const tune = this.shown().tune;
      return this.tunes().map(r => { const v = tune[r.k]; return { id: r.k, label: this.word(r.n), slider: v, status: { text: (v > 0 ? '+' : '') + Math.round(v * 10), tone: 'muted' } }; });
    }
    if (k === 'cars') {
      const me = this.ctx.car().id;
      return this.ctx.cars().map(r => ({ id: r.id, label: r.name, tag: r.drive, status: r.id === me ? { text: this.say('garage.current'), tone: 'eq' } : { text: this.say('garage.yours'), tone: 'owned' } }));
    }
    if (k === 'options') {
      const o = this.optNow(); return rowsFor(true).map(r => ({ id: r.id, label: this.say('opt.' + r.id), status: { text: this.say(r.lab[at(r, o)]), tone: 'muted' }, chevron: true }));
    }
    if (k === 'quick') {
      return EVENTS.map(r => ({ id: r.id, label: TRACK_NAMES[r.track][this.lang()] + ' · ' + eventName(this.lang(), EV_NAME[r.type]) + ': ' + r.name, status: r.stage > stage ? { text: this.say('races.stage', { n: String(r.stage) }), tone: 'lock' } : { text: money(awardFor(r, 1, stage, visualRating(this.cur().cfg)).cash), tone: 'price' } }));
    }
    return MENU[t.id!].items!.map(r => ({
      id: r.to ?? r.cat ?? r.act ?? '', label: r.cat ? this.catName(r.cat) : this.word(r.n!),
      status: r.cat ? { text: partFits(power, r.cat, 1) ? this.catLabel(r.cat) : this.say('part.notElectric'), tone: 'muted' } : undefined,
      chevron: !!(r.to || r.cat),
    }));
  }

  desc(): string {
    const t = this.top(), k = this.kind(), i = t.sel;
    if (k === 'cat') {
      if (t.cat === 'perf.ecu' && i && this.power() === 'electric') return this.say('part.softwareNote');
      const d = this.word(CATS[t.cat!].items[i]?.d || ''), o = this.optNow(); // (the driver chooses the keys of the kit and of the bottle)
      return t.cat === 'hydraulics' && i ? kitLine(this.lang(), o) : t.cat === 'perf.nos' && i ? [d, bottleLine(this.lang(), o)].filter(Boolean).join(' ') : d;
    }
    if (k === 'dyno') return this.word(this.tunes()[i].d);
    if (k === 'cars') return '';
    if (k === 'options') { const r = rowsFor(true)[i]; return r.note ? this.say('opt.' + r.id + '.d') : ''; }
    if (k === 'quick') {
      const r = EVENTS[i], best = this.ctx.best?.()[r.id];
      return [r.loop ? r.laps + ' ' + this.say('races.laps') : '', Math.round(lenOf(r) * (r.laps || 1)) + ' m', best != null ? this.say('garage.best', { v: r.type === 'drift' ? this.say('garage.points', { n: best.toLocaleString('en-US') }) : fmtTime(best) }) : ''].filter(Boolean).join(' · ');
    }
    const r = MENU[t.id!].items![i]; return r?.to === 'perf' && this.power() === 'electric' ? this.say('garage.perfMotor') : this.word(r?.d || '');
  }

  /** Night Tuner's onSel: move the selection and preview the part under it (one that does not fit changes nothing). */
  select(i: number): void {
    const n = this.rawCount(); if (!n) return;
    const t = this.top(); t.sel = ((i % n) + n) % n;
    if (this.kind() === 'cat') { const it = CATS[t.cat!].items[t.sel], c = this.cur(); this.state.preview = partFits(this.power(), t.cat!, it.v) ? { cfg: withV(c.cfg, t.cat!, it.v), tune: c.tune } : null; }
    this.ctx.sfx('tick');
  }
  move(dir: -1 | 1): void { this.select(this.top().sel + dir); }

  private enterNext(next: { id?: string; cat?: string; sel: number }): void {
    this.state.stack.push(next); const k = this.kind(), c = this.cur();
    if (k === 'cat') { const cat = CATS[next.cat!]; this.camName = cat.cam; this.select(Math.max(0, cat.items.findIndex(i => i.v === getV(c.cfg, next.cat!)))); return; }
    if (k === 'cars') { this.camName = 'front34'; next.sel = Math.max(0, this.ctx.cars().findIndex(x => x.id === this.ctx.car().id)); }
    if (k === 'dyno') { this.state.preview = { cfg: c.cfg, tune: clone(c.tune) }; this.camName = 'side34'; }
    this.ctx.sfx('tick');
  }
  /** Enter the selected row (Night Tuner's enter, reached through activate). */
  enter(): void {
    if (this.kind() !== 'menu') { this.activate(); return; }
    const r = MENU[this.top().id!].items![this.top().sel];
    if (r.to) this.enterNext({ id: r.to, sel: 0 }); else if (r.cat) this.enterNext({ cat: r.cat, sel: 0 });
  }

  back(): void {
    if (this.state.stack.length <= 1) return;
    if (this.kind() === 'dyno' && this.state.preview) {
      const t = this.state.preview.tune;
      if (JSON.stringify(t) !== JSON.stringify(this.cur().tune)) this.ctx.tune(clone(t));
    }
    this.state.stack.pop(); this.state.preview = null;
    if (!this.top().cat) this.camName = this.state.stack.length > 1 ? 'front34' : 'orbit';
    this.ctx.sfx('tick');
  }
  /** Back out to the root (saves a dyno tune on the way), for closing the garage. */
  exit(): void { while (this.state.stack.length > 1) this.back(); }

  adjust(dir: -1 | 1): void {
    const t = this.top(); if (this.kind() !== 'dyno' || !this.state.preview) return;
    const r = this.tunes()[t.sel], tune = this.state.preview.tune;
    tune[r.k] = clamp(Math.round((tune[r.k] + dir * .1) * 10) / 10, -1, 1);
    this.ctx.sfx('tick');
  }

  activate(): 'drive' | `quick:${string}` | void {
    const t = this.top(), k = this.kind(), ctx = this.ctx;
    if (k === 'cat') {
      const key = t.cat!, it = CATS[key].items[t.sel], c = this.cur();
      if (!partFits(this.power(), key, it.v)) { ctx.toast(this.say('part.notElectric'), true); ctx.sfx('no'); return; }
      if (getV(c.cfg, key) === it.v) { ctx.toast(this.say('garage.already')); return; }
      if (it.stage && it.stage > ctx.stage()) { ctx.toast(this.say('garage.locked', { n: String(it.stage) }), true); ctx.sfx('no'); return; }
      if (isOwned(c.cfg, c.owned, key, it.v)) { ctx.equip(key, it.v); ctx.toast(this.say('garage.fitted', { part: this.word(it.n, key) })); ctx.sfx('ok'); return; }
      const cash = ctx.money();
      if (cash < it.p) { ctx.toast(this.say('garage.short', { money: money(it.p - cash) }), true); ctx.sfx('no'); return; }
      ctx.buy(key, it.v as PartValue, it.p); ctx.toast(this.say('garage.bought', { part: this.word(it.n, key) })); ctx.sfx('buy'); return;
    }
    if (k === 'dyno') { this.adjust(1); return; }
    if (k === 'cars') {
      const car = ctx.cars()[t.sel]; if (!car) return;
      if (car.id === ctx.car().id) { ctx.toast(this.say('garage.sameCar')); return; }
      this.exit(); ctx.switchCar?.(car.id); ctx.toast(this.say('garage.switched', { car: car.name })); ctx.sfx('ok'); return;
    }
    if (k === 'options') {
      const r = rowsFor(true)[t.sel], v = stepped(r, this.optNow());
      this.opts[r.k] = v; ctx.setOpt?.(r.k, v); ctx.sfx('tick'); return;
    }
    if (k === 'quick') {
      const ev = EVENTS[t.sel];
      if (ev.stage > ctx.stage()) { ctx.toast(this.say('garage.lockedRace', { n: String(ev.stage) }), true); ctx.sfx('no'); return; }
      this.exit(); return `quick:${ev.id}`;
    }
    const r = MENU[t.id!].items![t.sel];
    if (r.act === 'drive') { this.exit(); return 'drive'; }
    this.enter();
  }

  // ------------------------------------------------------------------------- stats
  private params(cfg: CarCfg, tune: Tune): Params {
    const spec = this.ctx.car().spec, works = this.ctx.works?.() ?? null, key = (works ? works.key + '|' : '') + this.ctx.car().id + '|' + spec.id + '|' + spec.name + '|' + JSON.stringify(cfg.perf) + JSON.stringify(tune);
    // (the one used last stays longest: the car as it is, asked for at every draw, outlasts any number of settings tried on it)
    const i = this.pCache.findIndex(p => p.key === key && p.spec === spec), e = i < 0 ? { key, spec, P: works ? works.params(cfg.perf as PerfCfg, tune) : carParams(spec, cfg.perf as PerfCfg, tune) } : this.pCache.splice(i, 1)[0];
    this.pCache.unshift(e); this.pCache.length = Math.min(this.pCache.length, 8); return e.P;
  }
  currentParams(): Params { const c = this.cur(); return this.params(c.cfg, c.tune); }
  previewParams(): Params { const s = this.shown(); return this.params(s.cfg, s.tune); }
  private units(): 'mph' | 'kmh' { return this.opt('units') === 'mph' ? 'mph' : 'kmh'; }
  /** The times of a set-up; null while they are being worked out. */
  private times(P: Params): Prediction | null { return this.predictor ? this.predictor.ask(P) : predict(P); }
  /** Whether something on the screen is still being worked out: pump the predictor and draw again. */
  busy(): boolean { return !!this.predictor && [this.currentParams(), this.previewParams()].some(P => !predicted(P)); }
  /** The rows on the new physics: the top speed and the handling are driven as well, so they come with the times. */
  private coreRows(P: Params, power: number): StatRow[] {
    const T = this.times(P), mph = this.units() === 'mph', bar = (v: number, [from, to]: readonly number[]): number => clamp((v - from) / (to - from), 0, 1), time = T && (mph ? T.t60 : T.t100), shot = P.nos.pow * power;
    return [
      { n: this.say('stat.top'), v: T && bar(T.topMs * 3.6, [140, 340]), txt: (T ? Math.round(mph ? T.topMs / MPH : T.topMs * 3.6) : '…') + (mph ? ' mph' : ' km/h') },
      { n: this.say('stat.acceleration'), v: T && bar(T.t100 ?? 12, [9.5, 2.5]), txt: (T ? time?.toFixed(1) ?? '--' : '…') + (mph ? ' s 0–60 mph' : ' s 0–100 km/h') },
      { n: this.say('stat.handling'), v: T && bar(T.grip ?? 0, CORE_GRIP), txt: (T ? (T.grip ?? 0).toFixed(2) : '…') + ' g' },
      { n: this.say('stat.braking'), v: T && bar(T.stop60Ft, CORE_STOPS), txt: (T ? mph ? Math.round(T.stop60Ft) + ' ft' : Math.round(T.stop100M) + ' m' : '…') + (mph ? ' 60–0 mph' : ' 100–0 km/h') },
      { n: this.say('stat.nitrous'), v: clamp(shot / CORE_SHOT, 0, 1), txt: P.nos.cap ? '+' + Math.round(shot) + ' hp' : this.say('stat.none') },
    ];
  }
  statRows(P: Params): StatRow[] {
    const f = figuresOf(P); if (f) return this.coreRows(P, f.power.hp);
    const { top, bars } = statsOf(P), T = this.times(P), mph = this.units() === 'mph', time = T && (mph ? T.t60 : T.t100);
    return [
      { n: this.say('stat.top'), v: bars.top, txt: mph ? Math.round(top / 3.6 / MPH) + ' mph' : Math.round(top) + ' km/h' },
      { n: this.say('stat.acceleration'), v: T && clamp((9.5 - (T.t100 ?? 12)) / (9.5 - 2.5), 0, 1), txt: (T ? time?.toFixed(1) ?? '--' : '…') + (mph ? ' s 0–60 mph' : ' s 0–100 km/h') },
      { n: this.say('stat.handling'), v: bars.handling, txt: '' },
      { n: this.say('stat.braking'), v: T && clamp((STOPS[0] - T.stop60Ft) / (STOPS[0] - STOPS[1]), 0, 1), txt: (T ? mph ? Math.round(T.stop60Ft) + ' ft' : Math.round(T.stop100M) + ' m' : '…') + (mph ? ' 60–0 mph' : ' 100–0 km/h') },
      { n: this.say('stat.nitrous'), v: bars.nitrous, txt: P.nos.cap ? P.nos.cap.toFixed(1) + ' s' : this.say('stat.none') },
    ];
  }
  /** The times of the car as it is, and with the part or the tuning being looked at (`changed`). One that is still being worked out is null: never the last one's. */
  slip(): { now: Prediction | null; next: Prediction | null; changed: boolean } {
    const Pn = this.currentParams(), Pp = this.previewParams(), changed = Pn !== Pp, now = this.times(Pn); return { now, next: changed ? this.times(Pp) : null, changed };
  }
  /** The slip line by line, in the chosen units. */
  slipRows(): SlipRow[] {
    const { now, next, changed } = this.slip(), cell = (l: Line, p: Prediction | null): string | null => { if (!p) return '…'; const v = l.of(p); return v === null ? null : l.txt(v); };
    return SLIP[this.units()].map(l => {
      const row: SlipRow = { k: l.k, main: !!l.main, now: cell(l, now), better: 0 }; if (!changed) return row; row.next = cell(l, next);
      if (now && next && row.now !== row.next) { const worst = l.more ? -Infinity : Infinity, a = l.of(now) ?? worst, b = l.of(next) ?? worst; row.better = (b < a) === !l.more ? 1 : -1; } return row;
    });
  }
  /** Night Tuner's renderStats as data: header, hp line, and per bar the 12 segments of now vs preview. */
  stats(): { title: string; changed: boolean; hp: number; hpRpm: number; mass: number; drive: string; bars: { n: string; txt: string; segs: ('on' | 'up' | 'down' | '')[] }[]; Pn: Params; Pp: Params } {
    const Pn = this.currentParams(), Pp = this.previewParams(), now = this.statRows(Pn), pv = this.statRows(Pp), f = figuresOf(Pp), s = f ? { hp: Math.round(f.power.hp), hpRpm: Math.round(f.power.hpRpm / 100) * 100 } : statsOf(Pp);
    return {
      title: this.say(this.dynoPanel() ? 'stat.dyno' : 'stat.title'), changed: Pn !== Pp, hp: s.hp, hpRpm: s.hpRpm, mass: Math.round(Pp.mass - (f ? f.driverKg : this.ctx.car().driverKg ?? 0)), drive: Pp.drive, Pn, Pp,
      bars: now.map((b, i) => {
        const n = b.v ?? pv[i].v ?? 0, a = Math.round(n * 12), c = Math.round((pv[i].v ?? n) * 12), segs: ('on' | 'up' | 'down' | '')[] = []; // (no gain and no loss before both are known)
        for (let q = 0; q < 12; q++) segs.push(q < Math.min(a, c) ? 'on' : q < c ? 'up' : q < a ? 'down' : '');
        return { n: b.n, txt: pv[i].txt, segs };
      }),
    };
  }
}

/** Night Tuner's dyno chart: now (faint) and preview curves, hp and Nm, redline mark. MiCar colours. */
export function drawDyno(c: HTMLCanvasElement, Pn: Params, Pp: Params): void {
  const d = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1), W = c.clientWidth || 264, H = c.clientHeight || 150;
  c.width = W * d; c.height = H * d;
  const g = c.getContext('2d'); if (!g) return;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
  const cn = dynoFor(Pn), cp = dynoFor(Pp);
  const maxR = Math.max(Pn.redline, Pp.redline) + 300, maxH = Math.max(...cn.map(p => p[2]), ...cp.map(p => p[2])) * 1.1, maxT = Math.max(...cn.map(p => p[1]), ...cp.map(p => p[1])) * 1.1;
  const X = (r: number) => 24 + (r - 800) / (maxR - 800) * (W - 30), YH = (h: number) => H - 18 - h / maxH * (H - 30), YT = (t: number) => H - 18 - t / maxT * (H - 30);
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1;
  for (let r = 1000; r < maxR; r += 1000) { g.beginPath(); g.moveTo(X(r), 8); g.lineTo(X(r), H - 18); g.stroke(); }
  g.fillStyle = '#8e9bb0'; g.font = '600 10px "Barlow Condensed",sans-serif'; g.textAlign = 'center';
  for (let r = 2000; r < maxR; r += 2000) g.fillText((r / 1000) + 'k', X(r), H - 6);
  const line = (cv: [number, number, number][], fn: (p: [number, number, number]) => number, col: string, w: number) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); cv.forEach((p, i) => { const y = fn(p); if (i) g.lineTo(X(p[0]), y); else g.moveTo(X(p[0]), y); }); g.stroke(); };
  const HP = '#ffd23f', NM = '#f3f6fb';
  line(cn, p => YH(p[2]), 'rgba(255,210,63,.4)', 1.5); line(cn, p => YT(p[1]), 'rgba(243,246,251,.3)', 1.5);
  line(cp, p => YH(p[2]), HP, 2.2); line(cp, p => YT(p[1]), NM, 2.2);
  g.textAlign = 'left'; g.fillStyle = HP; g.fillText('hp', 6, 14); g.fillStyle = NM; g.fillText('Nm', 6, 26);
  g.fillStyle = '#ff4d5e'; g.fillRect(X(Pp.redline), 8, 1.5, H - 26);
}
