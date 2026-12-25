// What a car does on the new physics, wherever a panel or a dealer's list prints it: the same drives the Garage makes
// (core/works.ts), one car after the other, a few milliseconds at a time, each once. Null while the old model is the
// one chosen, the core is not here yet, or the car's turn has not come: the caller then prints what it always has.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { CarSpec } from '../../carSpecs';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { onOptions } from '../options';
import { MPH, figuresOf, type Prediction } from '../predict';
import { coreHere, engineWordsOf, loadCore, sourceIn, worksOf } from './index';
import type { CoreCar, CoreSource } from './model';
import { assistsChosen, coreChosen } from './switch';

/** A car's figures on the road, as a line of a list prints them; `source`: what they rest on. */
export type RoadFigures = Pick<CarSpec, 'engine' | 'hp' | 'weightLb' | 'zeroToSixty' | 'topSpeedMph'> & { source: CoreSource };

/** ms of work at a time, and between two of them: a list being scrolled or a car being driven never waits for it. */
const SLICE = 3, REST = 16, CHUNK = 120;
/** How many cars are kept: a car's name may be anything (vehicle.ts KEEP). */
const KEPT = 1000;
const known = new Map<string, RoadFigures>(), wanted = new Map<string, { car: CoreCar; by: number }>(), told = new Set<() => void>();
let job: { key: string; run: Generator<void, Prediction>; rest: Omit<RoadFigures, 'zeroToSixty' | 'topSpeedMph'> } | null = null, timer: ReturnType<typeof setTimeout> | null = null;

const keyOf = (car: CoreCar): string => [car.make, car.model, car.year ?? '', car.bodyStyle ?? '', car.rental ? 1 : 0, car.testCar ? 1 : 0, assistsChosen()].join('|');
const tell = (): void => told.forEach(f => f());

/** Works for about `ms`; true while there is more to do. */
export function pumpFigures(ms = SLICE, now: () => number = () => performance.now()): boolean {
  const until = now() + ms;
  do {
    if (job && !wanted.has(job.key)) job = null; // nobody looks at it any more
    if (!job) {
      const next = [...wanted].find(([key]) => !known.has(key)); if (!next) return false;
      const [key, { car }] = next, w = worksOf(car, driveSpecFor(car)); if (!w) return false;
      const P = w.params(STOCK_CFG.perf, TUNE_DEF), f = figuresOf(P)!; job = { key, run: f.run(CHUNK), rest: { engine: engineWordsOf(car), hp: Math.round(f.power.hp), weightLb: Math.round((P.mass - f.driverKg) / 0.45359237), source: sourceIn(car) } };
    }
    const x = job.run.next();
    if (x.done) {
      if (known.size >= KEPT) known.delete(known.keys().next().value!);
      known.set(job.key, { ...job.rest, zeroToSixty: x.value.t60 ?? 99, topSpeedMph: Math.round(x.value.topMs / MPH) }); job = null; tell();
    }
  } while (now() < until);
  return true;
}
const work = (): void => { timer ??= setTimeout(() => { timer = null; if (pumpFigures()) work(); }, REST); };

/** Asks for a car's figures until the returned call. */
export function wantFigures(car: CoreCar): () => void {
  const key = keyOf(car), w = wanted.get(key) ?? { car, by: 0 }; w.by++; wanted.set(key, w);
  if (coreHere()) work(); else void loadCore().then(here => { if (here) { tell(); work(); } });
  return () => { if (--w.by === 0) wanted.delete(key); };
}
/** The figures, when they are known. */
export const figuresFor = (car: CoreCar): RoadFigures | null => coreChosen() ? known.get(keyOf(car)) ?? null : null;

const watch = (f: () => void): (() => void) => { told.add(f); const off = onOptions(f); return () => { told.delete(f); off(); }; };
/** The figures of a car on the page (null: none to show). */
export function useRoadFigures(car: CoreCar | null): RoadFigures | null {
  const id = car ? keyOf(car) : '', on = useSyncExternalStore(watch, coreChosen, () => false);
  const mine = useMemo(() => car, [id]);
  useEffect(() => mine && on ? wantFigures(mine) : undefined, [mine, on]);
  return useSyncExternalStore(watch, () => mine ? figuresFor(mine) : null, () => null);
}
