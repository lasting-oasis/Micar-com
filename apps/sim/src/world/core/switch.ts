// The switch between the two driving models (packages/physics DESIGN.md section 13). The old model (world/physics.ts)
// stays the default. `?physics=core` in the address, or "Driving: New (beta)" in the Options, puts the next car the
// player gets into on the new physics core; `?physics=classic` keeps the old one whatever is stored. `?assists=` does
// the same for the driving aids, which only the new model has. This file imports nothing from the physics core.
import { getOptions } from '../options';
import { PHYSICS } from '../rules';

/** The two driving models: the old one (world/physics.ts) and the new physics core (@micar/physics). */
export type DrivingMode = 'classic' | 'core';
export type AssistsMode = 'casual' | 'standard' | 'pure';

const currentSearch = (): string => { try { return (globalThis as { location?: { search?: string } }).location?.search ?? ''; } catch { return ''; } };

/** What the address asks for: null when it says nothing. */
export function modeInAddress(search: string): DrivingMode | null {
  const m = /[?&]physics=(core|classic)(&|$)/.exec(search || '');
  return m ? (m[1] as DrivingMode) : null;
}
export function assistsInAddress(search: string = currentSearch()): AssistsMode | null {
  const m = /[?&]assists=(casual|standard|pure)(&|$)/.exec(search || '');
  return m ? (m[1] as AssistsMode) : null;
}
/** The driving model to use: the address wins when it names one, else the Options' choice. */
export const drivingMode = (search: string = currentSearch()): DrivingMode => modeInAddress(search) ?? getOptions().physics;
/** True when the next car driven goes on the physics core. */
export const coreChosen = (search: string = currentSearch()): boolean => drivingMode(search) === 'core';
/** The driving aids to use on the core, chosen the same way. */
export const assistsChosen = (search: string = currentSearch()): AssistsMode => assistsInAddress(search) ?? getOptions().assists;

/** What a car does on the core, as a code: print.test.ts drives a fixed script and says the new one when it changes (rules.ts PHYSICS_PRINT is the old model's). */
export const CORE_PRINT = '1enf4hk';
/** The physics a run on the core was driven under, its aids included (2: the rivals are on it as well, and cars tow each other): a result compares only with others of the same (rules.ts). */
export const corePhysics = (aids: AssistsMode): string => `core-2-${CORE_PRINT}-${aids}`;
/** The same for the next car driven, by the switch: which bests the menus show. */
export const physicsChosen = (): string => coreChosen() ? corePhysics(assistsChosen()) : PHYSICS;
