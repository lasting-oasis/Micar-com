// Which driving model a car gets (packages/physics DESIGN.md section 13): the physics core, for everybody. The old model
// (world/physics.ts) is kept for a while as a way back that no menu shows: `?physics=classic` in the address drives it,
// and so does everybody again when STANDARD says so. `?assists=` names the driving aids, over the Options' choice.
// This file imports nothing from the physics core.
import { getOptions } from '../options';
import { PHYSICS } from '../rules';

/** The two driving models: the old one (world/physics.ts) and the new physics core (@micar/physics). */
export type DrivingMode = 'classic' | 'core';
export type AssistsMode = 'casual' | 'standard' | 'pure';

/** The model of whoever asks for none. */
export const STANDARD: DrivingMode = 'core';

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
/** The driving model to use: the address wins when it names one. */
export const drivingMode = (search: string = currentSearch()): DrivingMode => modeInAddress(search) ?? STANDARD;
/** True when the next car driven goes on the physics core. */
export const coreChosen = (search: string = currentSearch()): boolean => drivingMode(search) === 'core';
/** The driving aids to use on the core, chosen the same way. */
export const assistsChosen = (search: string = currentSearch()): AssistsMode => assistsInAddress(search) ?? getOptions().assists;

/** What a car does on the core, as a code: print.test.ts drives a fixed script and says the new one when it changes (rules.ts PHYSICS_PRINT is the old model's). */
export const CORE_PRINT = '1ici813';
/** The physics a run on the core was driven under, its aids included (2: the rivals are on it as well, and cars tow each other; 3: people and the traffic tow too): a result compares only with others of the same (rules.ts). */
export const corePhysics = (aids: AssistsMode): string => `core-3-${CORE_PRINT}-${aids}`;
/** The same for the next car driven, by the switch: which bests the menus show. */
export const physicsChosen = (): string => coreChosen() ? corePhysics(assistsChosen()) : PHYSICS;
