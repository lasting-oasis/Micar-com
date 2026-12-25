/* The tested cars behind the drag of the 36 listed ones: coastDowns.tsv, whose head says where they come from and how they were chosen.
   Read from disk, so for the lab and the tests only: the game has the one number it needs in carSpecs.ts (`heldAt70`). */
import { readFileSync } from 'node:fs';

export type CoastDown = { years: string; name: string; id: string; /** its target coefficients: lbf, lbf/mph, lbf/mph2 */ abc: readonly [number, number, number]; /** what holds it back at this speed (lbf) */ at(mph: number): number };
let all: Map<string, CoastDown[]> | null = null;
/** By the name the car has in carSpecs.ts. */
export function coastDowns(): Map<string, CoastDown[]> {
  if (all) return all; const out = new Map<string, CoastDown[]>();
  for (const line of readFileSync(new URL('./coastDowns.tsv', import.meta.url), 'utf8').split('\n').filter(l => l && !l.startsWith('#')).slice(1)) {
    const [car, years, name, id, , , , a, b, c] = line.split('\t'), one: CoastDown = { years, name, id, abc: [+a, +b, +c], at: mph => +a + +b * mph + +c * mph * mph }, had = out.get(car); if (had) had.push(one); else out.set(car, [one]);
  }
  return all = out;
}
/** What holds the middle one of the tested cars like this one back at this speed (lbf). */
export function heldBack(car: string, mph: number): number { const f = coastDowns().get(car)!.map(c => c.at(mph)).sort((a, b) => a - b), h = f.length >> 1; return f.length % 2 ? f[h] : (f[h - 1] + f[h]) / 2; }
/** The middle one's own coefficients, by car (the lower of two where they are even): what scripts/build-listed-drag.ts writes for the physics core. */
export function middleCoastDown(): Record<string, readonly [number, number, number]> {
  return Object.fromEntries([...coastDowns()].map(([car, all]) => [car, [...all].sort((a, b) => a.at(70) - b.at(70))[(all.length - 1) >> 1].abc]));
}
